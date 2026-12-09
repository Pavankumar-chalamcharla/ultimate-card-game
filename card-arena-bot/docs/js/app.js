(function () {
'use strict';
const $app = document.getElementById('app');
const $toast = document.getElementById('toast');
const THEMES = Themes.THEMES;
const getTheme = Themes.getTheme;
const LABEL = { strength: 'Strength', speed: 'Speed', endurance: 'Endurance', durability: 'Durability', iq: 'IQ', battleIq: 'Battle IQ', powers: 'Powers', combat: 'Combat', stamina: 'Stamina', agility: 'Agility' };
const GRACE_MS = 60000, AWAY_MS = 5000, MAX_ROUNDS = 400;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let role = null; // 'host' | 'guest'
let peer = null, conn = null;
let room = null; // host only: authoritative state
let timer = null;
let ui = { screen: 'home' };
const form = { name: '', code: '' };
try { form.name = localStorage.getItem('uca-name') || ''; } catch (e) {}
const qp = new URLSearchParams(location.search).get('join');
if (qp) form.code = qp.toUpperCase();

function toast(msg) {
  $toast.textContent = msg; $toast.style.display = 'block';
  clearTimeout(toast.t); toast.t = setTimeout(() => ($toast.style.display = 'none'), 3500);
}

// ---------------- messaging ----------------
function sendTo(p, msg) {
  if (p.id === 'host') setTimeout(() => onMsg(msg), 0);
  else { try { p.conn.send(msg); } catch (e) {} }
}
function toHost(msg) { if (role === 'host') hostHandle('host', msg, null); else if (conn) conn.send(msg); }

// ---------------- client side (everyone, including the host) ----------------
function onMsg(m) {
  if (m.t === 'lobby') { ui.screen = 'lobby'; ui.lobby = m; ui.last = null; }
  else if (m.t === 'round') { ui.screen = 'game'; ui.round = m; ui.recv = Date.now(); }
  else if (m.t === 'result') { ui.last = m; }
  else if (m.t === 'end') { ui.screen = 'end'; ui.end = m; }
  else if (m.t === 'error') { toast(m.msg); return; }
  else if (m.t === 'closed') { toast(m.msg || 'Room closed'); reset(); return; }
  render();
}

function reset() {
  clearTimeout(timer);
  try { if (peer) peer.destroy(); } catch (e) {}
  peer = null; conn = null; room = null; role = null;
  ui = { screen: 'home' };
  render();
}

// ---------------- host side (authoritative game engine) ----------------
const nameOf = (id) => { const p = room.players.find((x) => x.id === id); return p ? p.name : 'Player'; };
const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
const canStart = () => room.players.length >= 2 && room.players.every((p) => p.id === 'host' || p.ready);

function pushLobby() {
  room.players.forEach((p) => sendTo(p, {
    t: 'lobby', you: p.id, code: room.code, themeId: room.themeId, canStart: canStart(),
    players: room.players.map((q) => ({ id: q.id, name: q.name, ready: q.ready })),
  }));
}

function hostCreate(name, attempt) {
  attempt = attempt || 0;
  const code = Engine.makeCode();
  peer = new Peer('uca-' + code.toLowerCase());
  role = 'host';
  peer.on('open', () => {
    room = { code, themeId: THEMES[0].id, status: 'lobby', players: [{ id: 'host', name, ready: true, conn: null, away: false }], game: null };
    pushLobby();
  });
  peer.on('connection', (c) => {
    c.on('data', (d) => hostHandle(c.peer, d, c));
    c.on('close', () => onGuestGone(c.peer));
  });
  peer.on('error', (e) => {
    if (e.type === 'unavailable-id' && attempt < 5) { try { peer.destroy(); } catch (x) {} hostCreate(name, attempt + 1); }
    else { toast('Connection error: ' + (e.type || e)); reset(); }
  });
}

function onGuestGone(id) {
  if (!room) return;
  const p = room.players.find((x) => x.id === id);
  if (!p) return;
  if (room.status === 'playing') { p.away = true; }
  else {
    room.players = room.players.filter((x) => x.id !== id);
    if (room.status === 'lobby') pushLobby();
  }
}

function hostHandle(from, m, c) {
  if (!room) return;
  const me = room.players.find((p) => p.id === from);
  switch (m.t) {
    case 'join':
      if (me) return;
      if (room.status !== 'lobby') return c.send({ t: 'error', msg: 'That match already started.' });
      if (room.players.length >= 4) return c.send({ t: 'error', msg: 'Room is full.' });
      room.players.push({ id: from, name: cleanName(m.name), ready: false, conn: c, away: false });
      pushLobby();
      break;
    case 'ready': if (me && room.status === 'lobby' && from !== 'host') { me.ready = !me.ready; pushLobby(); } break;
    case 'theme': if (from === 'host' && room.status === 'lobby' && THEMES.some((t) => t.id === m.id)) { room.themeId = m.id; pushLobby(); } break;
    case 'start': if (from === 'host' && room.status === 'lobby') { if (canStart()) startMatch(); else sendTo(me, { t: 'error', msg: 'Need 2-4 players, everyone ready.' }); } break;
    case 'choose': if (me) { const r = applyChoice(from, m.attr, m.round, false); if (r.error) sendTo(me, { t: 'error', msg: r.error }); } break;
    case 'rematch':
      if (from === 'host' && room.status === 'finished') {
        room.status = 'lobby'; room.game = null;
        room.players.forEach((p) => { p.ready = p.id === 'host'; p.away = false; });
        pushLobby();
      }
      break;
    case 'leave': onGuestGone(from); break;
  }
}

function startMatch() {
  const theme = getTheme(room.themeId);
  const uids = room.players.map((p) => p.id);
  const { stacks, reserve } = Engine.deal(theme.cards.map((c) => c.id), uids);
  const counts = {}; uids.forEach((u) => (counts[u] = stacks[u].length));
  room.status = 'playing';
  room.players.forEach((p) => (p.away = false));
  room.game = { round: 1, order: uids, challengerId: uids[Math.floor(Math.random() * uids.length)], stacks, reserve, counts, eliminated: [], turnStartedAt: Date.now(), turnMs: GRACE_MS, winnerId: null };
  pushRound();
}

function schedule() {
  clearTimeout(timer);
  const g = room.game;
  const ch = room.players.find((p) => p.id === g.challengerId);
  g.turnMs = ch && ch.away ? AWAY_MS : GRACE_MS;
  g.turnStartedAt = Date.now();
  const round = g.round;
  timer = setTimeout(() => autoPlay(round), g.turnMs);
}

function pushRound() {
  schedule();
  const g = room.game, theme = getTheme(room.themeId);
  const counts = room.players.map((q) => ({ name: q.name, n: g.stacks[q.id].length, chal: q.id === g.challengerId }));
  room.players.forEach((p) => {
    const st = g.stacks[p.id];
    sendTo(p, { t: 'round', round: g.round, themeName: theme.name, challenger: nameOf(g.challengerId), isChallenger: p.id === g.challengerId, card: st.length ? theme.byId[st[0]] : null, counts, secs: Math.round(g.turnMs / 1000) });
  });
}

function autoPlay(round) {
  if (!room || room.status !== 'playing' || room.game.round !== round) return;
  const g = room.game;
  const ch = room.players.find((p) => p.id === g.challengerId);
  if (ch) ch.away = true;
  const card = getTheme(room.themeId).byId[g.stacks[g.challengerId][0]];
  const attr = Engine.ATTRS.slice().sort((a, b) => card.stats[b] - card.stats[a])[0];
  applyChoice(g.challengerId, attr, round, true);
}

function applyChoice(uid, attr, expectedRound, auto) {
  const g = room.game;
  if (room.status !== 'playing' || !g) return { error: 'No active match.' };
  if (expectedRound !== g.round) return { error: 'That round was already played.' };
  if (uid !== g.challengerId) return { error: 'It is not your turn.' };
  if (!Engine.ATTRS.includes(attr)) return { error: 'Unknown stat.' };
  const theme = getTheme(room.themeId);
  const prevOut = g.eliminated.slice();
  const out = Engine.playRound({ order: g.order, stacks: g.stacks, challengerUid: g.challengerId, round: g.round, attr, getStat: (id, a) => theme.byId[id].stats[a], maxRounds: MAX_ROUNDS });
  g.counts = out.counts; g.eliminated = out.eliminated;
  const me = room.players.find((p) => p.id === uid);
  if (me && !auto) me.away = false;
  const last = out.last;
  const result = {
    t: 'result', round: last.round, attr: last.attr, challenger: nameOf(last.challengerUid), auto,
    steps: last.steps.map((s) => ({ rows: Object.entries(s.reveals).map(([u, r]) => ({ name: nameOf(u), card: theme.byId[r.cardId].name, value: r.value, lead: s.leaders.includes(u) })) })),
    winner: last.winnerUid != null ? nameOf(last.winnerUid) : null, split: last.splitUids.map(nameOf), pot: last.potSize,
    out: out.eliminated.filter((u) => !prevOut.includes(u)).map(nameOf),
    counts: room.players.map((p) => ({ name: p.name, n: g.counts[p.id] })),
  };
  room.players.forEach((p) => sendTo(p, result));
  if (out.finished) {
    room.status = 'finished'; g.winnerId = out.matchWinnerUid; clearTimeout(timer);
    const standings = room.players.slice().sort((a, b) => g.counts[b.id] - g.counts[a.id]).map((p) => ({ name: p.name, n: g.counts[p.id] }));
    room.players.forEach((p) => sendTo(p, { t: 'end', winner: nameOf(g.winnerId), rounds: g.round, standings, host: p.id === 'host' }));
  } else {
    g.round += 1; g.challengerId = out.nextChallengerUid;
    pushRound();
  }
  return {};
}

// ---------------- guest ----------------
function guestJoin(name, code) {
  role = 'guest';
  peer = new Peer();
  peer.on('open', () => {
    conn = peer.connect('uca-' + code.toLowerCase(), { reliable: true });
    conn.on('open', () => conn.send({ t: 'join', name }));
    conn.on('data', onMsg);
    conn.on('close', () => { if (role === 'guest') { toast('Disconnected from host.'); reset(); } });
  });
  peer.on('error', (e) => { toast(e.type === 'peer-unavailable' ? 'Room not found. Check the code.' : 'Connection error: ' + (e.type || e)); reset(); });
}

// ---------------- rendering ----------------
function cardHtml(c, clickable) {
  const rows = Engine.ATTRS.map((a) => `<button class="stat ${clickable ? 'click' : ''}" ${clickable ? `data-a="choose" data-attr="${a}"` : 'disabled'}><span class="l">${LABEL[a]}</span><span class="bar"><i style="width:${c.stats[a]}%"></i></span><span class="v">${c.stats[a]}</span></button>`).join('');
  return `<div class="card"><h3>#${String(c.number).padStart(2, '0')} ${esc(c.name)}</h3><div class="meta">Rank ${c.rank} · ${c.rarity} · OVR ${c.overall}</div>${rows}</div>`;
}

function resultHtml(r) {
  const steps = r.steps.map((s, i) => `${i ? `<div class="warn">🤝 Tie-breaker ${i}</div>` : ''}${s.rows.map((x) => `<div>• ${esc(x.name)}: ${esc(x.card)} — <b>${x.value}</b>${x.lead ? ' 🔝' : ''}</div>`).join('')}`).join('');
  const end = r.winner ? `<div class="win">🏆 ${esc(r.winner)} wins ${r.pot} cards!</div>` : `<div class="warn">Pot of ${r.pot} split: ${r.split.map(esc).join(', ')}</div>`;
  return `<div class="panel"><b>Round ${r.round} — ${LABEL[r.attr]}</b> <span class="dim">(${esc(r.challenger)} challenged${r.auto ? ', auto-played' : ''})</span>${steps}${end}${r.out.map((n) => `<div>💀 ${esc(n)} is out</div>`).join('')}<div class="dim">${r.counts.map((c) => `${esc(c.name)} ${c.n}`).join(' · ')}</div></div>`;
}

function screenHome() {
  return `<h1>🎴 Ultimate Card Arena</h1><p class="dim">2–4 friends · pick a universe · cards are dealt for you · win every card.</p>
  <div class="panel"><input data-f="name" placeholder="Your name" maxlength="16" value="${esc(form.name)}">
  <button data-a="create">Create room</button></div>
  <div class="panel"><input data-f="code" placeholder="Room code" maxlength="6" value="${esc(form.code)}" style="text-transform:uppercase">
  <button class="alt" data-a="join">Join room</button></div>`;
}

function screenLobby() {
  const l = ui.lobby, isHost = l.you === 'host';
  const players = l.players.map((p) => `<div>${p.id === 'host' ? '👑' : p.ready ? '✅' : '⏳'} ${esc(p.name)}${p.id === l.you ? ' <span class="dim">(you)</span>' : ''}</div>`).join('');
  const theme = getTheme(l.themeId);
  const link = location.origin + location.pathname + '?join=' + l.code;
  const themes = isHost ? THEMES.map((t) => `<button class="${t.id === l.themeId ? '' : 'alt'}" data-a="theme" data-id="${t.id}">${t.emoji} ${esc(t.name)}</button>`).join('') : `<p>${theme.emoji} <b>${esc(theme.name)}</b></p>`;
  const action = isHost ? `<button class="good" data-a="start" ${l.canStart ? '' : 'disabled'}>${l.canStart ? '▶️ Start match' : 'Waiting for players to be ready'}</button>`
    : `<button data-a="ready">${l.players.find((p) => p.id === l.you).ready ? '❌ Not ready' : "✅ I'm ready"}</button>`;
  return `<h1>Room</h1><div class="code" id="code">${l.code}</div>
  <div class="row"><button class="alt" data-a="copy" data-text="${esc(l.code)}">Copy code</button><button class="alt" data-a="copy" data-text="${esc(link)}">Copy invite link</button></div>
  <div class="panel"><b>Players (${l.players.length}/4)</b>${players}</div>
  <div class="panel"><b>Universe</b>${themes}</div>${action}<button class="alt" data-a="leave">Leave</button>`;
}

function screenGame() {
  const r = ui.round;
  const status = !r.card ? 'You are out of cards. Watching the rest of the match.' : r.isChallenger ? '🔥 Your turn: tap a stat on your card' : `${esc(r.challenger)} is choosing a stat…`;
  return `<div class="row"><b>${esc(r.themeName)} · Round ${r.round}</b><span class="dim" style="text-align:right">⏱ <span id="timer"></span></span></div>
  <div>${r.counts.map((c) => `<span class="chip ${c.chal ? 'chal' : ''}">${esc(c.name)} ${c.n}</span>`).join('')}</div>
  <p class="${r.isChallenger ? 'win' : 'dim'}">${status}</p>${r.card ? cardHtml(r.card, r.isChallenger) : ''}
  ${ui.last ? '<h2>Last round</h2>' + resultHtml(ui.last) : ''}<button class="alt" data-a="leave">Leave</button>`;
}

function screenEnd() {
  const e = ui.end;
  return `<h1>🏆 ${esc(e.winner)} wins!</h1><p class="dim">${e.rounds} rounds</p>
  <div class="panel">${e.standings.map((s, i) => `<div>${i + 1}. ${esc(s.name)} — ${s.n} cards</div>`).join('')}</div>
  ${ui.last ? resultHtml(ui.last) : ''}
  ${e.host ? '<button class="good" data-a="rematch">🔁 Rematch</button>' : '<p class="dim center">Waiting for the host to start a rematch…</p>'}<button class="alt" data-a="leave">Leave</button>`;
}

function render() {
  const body = { home: screenHome, lobby: screenLobby, game: screenGame, end: screenEnd }[ui.screen]();
  $app.innerHTML = `<div data-screen="${ui.screen}">${body}</div>`;
  tick();
}
function tick() {
  const el = document.getElementById('timer');
  if (el && ui.round) el.textContent = Math.max(0, ui.round.secs - Math.floor((Date.now() - ui.recv) / 1000)) + 's';
}
setInterval(tick, 1000);

// ---------------- events ----------------
$app.addEventListener('input', (e) => {
  const f = e.target.dataset && e.target.dataset.f;
  if (f === 'name') form.name = e.target.value;
  if (f === 'code') form.code = e.target.value.toUpperCase();
});
$app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  const d = b.dataset;
  switch (d.a) {
    case 'create':
      if (!form.name.trim()) return toast('Enter your name first.');
      try { localStorage.setItem('uca-name', form.name.trim()); } catch (x) {}
      hostCreate(cleanName(form.name)); break;
    case 'join':
      if (!form.name.trim()) return toast('Enter your name first.');
      if (form.code.trim().length < 4) return toast('Enter the room code.');
      try { localStorage.setItem('uca-name', form.name.trim()); } catch (x) {}
      guestJoin(cleanName(form.name), form.code.trim()); break;
    case 'ready': toHost({ t: 'ready' }); break;
    case 'start': toHost({ t: 'start' }); break;
    case 'theme': toHost({ t: 'theme', id: d.id }); break;
    case 'rematch': toHost({ t: 'rematch' }); break;
    case 'choose': toHost({ t: 'choose', attr: d.attr, round: ui.round.round }); break;
    case 'copy': if (navigator.clipboard) navigator.clipboard.writeText(d.text).then(() => toast('Copied!')); break;
    case 'leave':
      if (role === 'host') room && room.players.forEach((p) => p.conn && p.conn.send({ t: 'closed', msg: 'The host closed the room.' }));
      else if (conn) try { conn.send({ t: 'leave' }); } catch (x) {}
      setTimeout(reset, 50); break;
  }
});
window.__arena = { get room() { return room; }, get ui() { return ui; } };
render();
})();
