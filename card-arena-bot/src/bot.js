'use strict';
const fs = require('fs');
const path = require('path');
const { Bot, InlineKeyboard } = require('grammy');
const engine = require('./engine');
const { THEMES, getTheme } = require('./themes');

const LABELS = { strength: 'Strength', speed: 'Speed', endurance: 'Endurance', durability: 'Durability', iq: 'IQ', battleIq: 'Battle IQ', powers: 'Powers', combat: 'Combat', stamina: 'Stamina', agility: 'Agility' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const same = (a, b) => String(a) === String(b);

const RULES = `<b>🎴 Ultimate Card Arena — rules</b>

• 2–4 players, one universe, 52 cards. The bot shuffles and deals automatically (3 players: 17 each + 1 reserve card).
• Only you see your top card. The challenger picks one of its 10 stats.
• Everyone reveals their top card. Highest value wins ALL revealed cards (they go to the bottom of the winner's stack).
• Tie for highest? The tied players reveal their next cards, same stat, for the whole pot. If a tied player has no cards left they can't continue; if nobody can, the pot is split.
• Challenger passes clockwise each round. You're out when you start a round with no cards. Last player with cards wins.
• Idle challenger? After 60s the bot auto-plays their best stat. No cards are ever redistributed.`;

function createBot(opts = {}) {
  const { token, botInfo, dataFile = null, graceMs = 60000, awayMs = 5000, maxRounds = 400 } = opts;
  const bot = new Bot(token || 'TEST:TOKEN', botInfo ? { botInfo } : undefined);

  const rooms = new Map(); // code -> room
  const userRoom = new Map(); // user id -> code
  const timers = new Map(); // code -> timeout

  // ---------- persistence ----------
  function load() {
    if (!dataFile || !fs.existsSync(dataFile)) return;
    try {
      for (const r of JSON.parse(fs.readFileSync(dataFile, 'utf8'))) {
        rooms.set(r.code, r);
        r.players.forEach((p) => userRoom.set(p.id, r.code));
      }
    } catch (e) { console.error('Could not load state:', e.message); }
  }
  function save() {
    if (!dataFile) return;
    try {
      fs.mkdirSync(path.dirname(dataFile), { recursive: true });
      fs.writeFileSync(dataFile + '.tmp', JSON.stringify([...rooms.values()]));
      fs.renameSync(dataFile + '.tmp', dataFile);
    } catch (e) { console.error('Could not save state:', e.message); }
  }

  // ---------- helpers ----------
  const uname = () => bot.botInfo.username;
  const nameOf = (room, id) => (room.players.find((p) => same(p.id, id)) || { name: 'Player' }).name;
  async function send(id, text, extra = {}) {
    try { return await bot.api.sendMessage(id, text, { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }); }
    catch (e) { console.error('send failed', id, e.message); return null; }
  }
  const broadcast = (room, text, extra) => Promise.all(room.players.map((p) => send(p.id, text, extra)));

  function cardText(c, hl) {
    const rows = engine.ATTRS.map((a) => {
      const v = c.stats[a];
      const bar = '█'.repeat(Math.round(v / 10)).padEnd(10, '░');
      return `${LABELS[a].padEnd(10)} ${bar} ${String(v).padStart(3)}${a === hl ? ' ◀' : ''}`;
    });
    return `🃏 <b>#${String(c.number).padStart(2, '0')} ${esc(c.name)}</b>\nRank <b>${c.rank}</b> · ${c.rarity} · OVR ${c.overall}\n<pre>${rows.join('\n')}</pre>`;
  }

  // ---------- lobby ----------
  const canStart = (room) => room.players.length >= 2 && room.players.every((p) => same(p.id, room.hostId) || p.ready);

  function lobbyText(room) {
    const t = getTheme(room.themeId);
    const list = room.players.map((p) => `${same(p.id, room.hostId) ? '👑' : p.ready ? '✅' : '⏳'} ${esc(p.name)}`).join('\n');
    return `🎴 <b>Ultimate Card Arena</b>\nRoom code: <code>${room.code}</code>\nInvite: https://t.me/${uname()}?start=join_${room.code}\n\n<b>Players (${room.players.length}/4)</b>\n${list}\n\nUniverse: ${t.emoji} <b>${esc(t.name)}</b>\n${canStart(room) ? 'Everyone is ready — host can start!' : 'Need 2–4 players, all ready.'}`;
  }
  function lobbyKb(room, uid) {
    const kb = new InlineKeyboard();
    if (same(uid, room.hostId)) {
      THEMES.forEach((t) => kb.text(`${t.id === room.themeId ? '✅ ' : ''}${t.emoji} ${t.name}`, `t:${room.code}:${t.id}`).row());
      kb.text(canStart(room) ? '▶️ Start match' : '⏳ Waiting for players', `s:${room.code}`).row();
    } else {
      const p = room.players.find((x) => same(x.id, uid));
      kb.text(p && p.ready ? '❌ Not ready' : "✅ I'm ready", `r:${room.code}`).row();
    }
    return kb.text('🚪 Leave', `l:${room.code}`);
  }
  async function refreshLobby(room) {
    const text = lobbyText(room);
    await Promise.all(room.players.map(async (p) => {
      const extra = { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: lobbyKb(room, p.id) };
      if (p.lobbyMsg) {
        try { await bot.api.editMessageText(p.id, p.lobbyMsg, text, extra); return; }
        catch (e) { if (/not modified/i.test(e.message || '')) return; }
      }
      const m = await send(p.id, text, { reply_markup: extra.reply_markup });
      if (m) p.lobbyMsg = m.message_id;
    }));
    save();
  }

  function newRoom(uid, name) {
    let code;
    do { code = engine.makeCode(); } while (rooms.has(code));
    const room = { code, hostId: uid, themeId: THEMES[0].id, status: 'lobby', createdAt: Date.now(), players: [{ id: uid, name, ready: false, lobbyMsg: null, away: false }], game: null };
    rooms.set(code, room);
    userRoom.set(uid, code);
    return room;
  }

  async function leave(room, uid) {
    const p = room.players.find((x) => same(x.id, uid));
    if (!p) return 'none';
    if (room.status === 'playing') { p.away = true; save(); return 'away'; }
    room.players = room.players.filter((x) => !same(x.id, uid));
    userRoom.delete(uid);
    if (room.players.length === 0) { rooms.delete(room.code); clearTimer(room.code); save(); return 'left'; }
    if (same(room.hostId, uid)) room.hostId = room.players[0].id;
    if (room.status === 'lobby') await refreshLobby(room);
    else await broadcast(room, `🚪 ${esc(p.name)} left the room.`);
    save();
    return 'left';
  }

  // returns an error string, or null if the user is free to create/join a room
  async function freeUp(uid) {
    const code = userRoom.get(uid);
    if (!code) return null;
    const room = rooms.get(code);
    if (!room) { userRoom.delete(uid); return null; }
    if (room.status === 'playing') return `You are in a running match (room ${code}). Use /status to continue, or /leave to go away (you'll be auto-played).`;
    await leave(room, uid);
    return null;
  }

  async function joinRoom(ctx, code) {
    const uid = ctx.from.id;
    code = String(code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return ctx.reply('Room not found. Check the code.');
    if (room.players.some((p) => same(p.id, uid))) {
      if (room.status === 'lobby') { room.players.find((p) => same(p.id, uid)).lobbyMsg = null; return refreshLobby(room); }
      return sendRoundView(room, room.players.find((p) => same(p.id, uid)));
    }
    if (room.status !== 'lobby') return ctx.reply('That match already started.');
    if (room.players.length >= 4) return ctx.reply('Room is full (4 players max).');
    const err = await freeUp(uid);
    if (err) return ctx.reply(err);
    room.players.push({ id: uid, name: ctx.from.first_name || 'Player', ready: false, lobbyMsg: null, away: false });
    userRoom.set(uid, code);
    return refreshLobby(room);
  }

  async function createRoom(ctx) {
    const err = await freeUp(ctx.from.id);
    if (err) return ctx.reply(err);
    const room = newRoom(ctx.from.id, ctx.from.first_name || 'Player');
    return refreshLobby(room);
  }

  // ---------- match ----------
  function clearTimer(code) { const t = timers.get(code); if (t) { clearTimeout(t); timers.delete(code); } }
  function schedule(room) {
    clearTimer(room.code);
    if (room.status !== 'playing') return;
    const g = room.game;
    const ch = room.players.find((p) => same(p.id, g.challengerId));
    const round = g.round;
    const remaining = Math.max(1, (ch && ch.away ? awayMs : graceMs) - (Date.now() - g.turnStartedAt));
    timers.set(room.code, setTimeout(() => onTimeout(room.code, round).catch((e) => console.error(e)), remaining));
  }

  function startMatch(room) {
    const theme = getTheme(room.themeId);
    const uids = room.players.map((p) => p.id);
    const { stacks, reserve } = engine.deal(theme.cards.map((c) => c.id), uids);
    const challengerId = uids[Math.floor(Math.random() * uids.length)];
    const counts = {};
    uids.forEach((u) => (counts[u] = stacks[u].length));
    room.status = 'playing';
    room.players.forEach((p) => (p.away = false));
    room.game = { round: 1, order: uids, challengerId, stacks, reserve, counts, eliminated: [], turnStartedAt: Date.now(), matchWinnerId: null };
    save();
    return reserve.length;
  }

  async function sendRoundView(room, p) {
    const g = room.game;
    if (!g || room.status !== 'playing') return;
    p.away = false;
    if (g.stacks[p.id].length === 0) return send(p.id, '💀 You are out of cards. You will still get the round results.');
    const theme = getTheme(room.themeId);
    const card = theme.byId[g.stacks[p.id][0]];
    const counts = room.players.map((x) => `${esc(x.name)} ${g.stacks[x.id].length}`).join(' · ');
    if (same(p.id, g.challengerId)) {
      const kb = new InlineKeyboard();
      engine.ATTRS.forEach((a, i) => { kb.text(`${LABELS[a]} ${card.stats[a]}`, `a:${room.code}:${g.round}:${a}`); if (i % 2 === 1) kb.row(); });
      return send(p.id, `🔥 <b>Round ${g.round} — your turn!</b>\nPick a stat to challenge with (${Math.round(graceMs / 1000)}s).\n\n${cardText(card)}\n📊 ${counts}`, { reply_markup: kb });
    }
    return send(p.id, `🎴 <b>Round ${g.round}</b> — ${esc(nameOf(room, g.challengerId))} is choosing a stat.\nYour top card:\n\n${cardText(card)}\n📊 ${counts}`);
  }

  async function beginRound(room) {
    schedule(room);
    save();
    await Promise.all(room.players.map((p) => sendRoundView(room, p)));
  }

  // Synchronous state change (safe against double taps). Returns { error } or { out, newlyOut, auto }.
  function applyChoice(room, uid, attr, expectedRound, auto) {
    const g = room.game;
    if (room.status !== 'playing' || !g) return { error: 'No active match.' };
    if (expectedRound !== g.round) return { error: 'That round was already played.' };
    if (!same(uid, g.challengerId)) return { error: 'It is not your turn.' };
    if (!engine.ATTRS.includes(attr)) return { error: 'Unknown stat.' };
    const theme = getTheme(room.themeId);
    const prevOut = g.eliminated.slice();
    const out = engine.playRound({
      order: g.order, stacks: g.stacks, challengerUid: g.challengerId, round: g.round, attr,
      getStat: (id, a) => theme.byId[id].stats[a], maxRounds,
    });
    g.counts = out.counts;
    g.eliminated = out.eliminated;
    if (out.finished) { room.status = 'finished'; g.matchWinnerId = out.matchWinnerUid; clearTimer(room.code); }
    else { g.round += 1; g.challengerId = out.nextChallengerUid; g.turnStartedAt = Date.now(); }
    const p = room.players.find((x) => same(x.id, uid));
    if (p && !auto) p.away = false;
    save();
    return { out, auto, newlyOut: out.eliminated.filter((u) => !prevOut.some((x) => same(x, u))) };
  }

  function roundText(room, res) {
    const theme = getTheme(room.themeId);
    const last = res.out.last;
    const lines = [`⚔️ <b>Round ${last.round} — ${LABELS[last.attr]}</b> (${esc(nameOf(room, last.challengerId))} challenged${res.auto ? ', auto-played' : ''})`];
    last.steps.forEach((s, i) => {
      if (i > 0) lines.push(`\n🤝 <b>Tie-breaker ${i}</b>`);
      for (const [uid, r] of Object.entries(s.reveals)) {
        lines.push(`• ${esc(nameOf(room, uid))}: ${esc(theme.byId[r.cardId].name)} — <b>${r.value}</b>${s.leaders.some((l) => same(l, uid)) ? ' 🔝' : ''}`);
      }
    });
    if (last.winnerUid !== null && last.winnerUid !== undefined) lines.push(`\n🏆 <b>${esc(nameOf(room, last.winnerUid))}</b> wins ${last.potSize} cards!`);
    else lines.push(`\n🤝 Pot of ${last.potSize} cards split between ${last.splitUids.map((u) => esc(nameOf(room, u))).join(', ')}.`);
    res.newlyOut.forEach((u) => lines.push(`💀 ${esc(nameOf(room, u))} is out of cards!`));
    lines.push(`\n📊 ${room.players.map((p) => `${esc(p.name)} ${room.game.counts[p.id]}`).join(' · ')}`);
    return lines.join('\n');
  }

  async function afterChoice(room, res) {
    await broadcast(room, roundText(room, res));
    if (res.auto) {
      const ch = room.players.find((p) => same(p.id, res.out.last.challengerId));
      if (ch) await send(ch.id, '⏰ You were away, so I played your best stat. You will be auto-played quickly until you tap anything or send /status.');
    }
    if (room.status === 'finished') return announceWinner(room);
    return beginRound(room);
  }

  async function announceWinner(room) {
    const g = room.game;
    const standings = room.players.slice().sort((a, b) => g.counts[b.id] - g.counts[a.id]).map((p, i) => `${i + 1}. ${esc(p.name)} — ${g.counts[p.id]} cards`).join('\n');
    const text = `🏆 <b>${esc(nameOf(room, g.matchWinnerId))} wins the match!</b>\nRounds played: ${g.round}\n\n${standings}`;
    await Promise.all(room.players.map((p) => {
      const kb = new InlineKeyboard();
      if (same(p.id, room.hostId)) kb.text('🔁 Rematch', `m:${room.code}`).row();
      kb.text('🚪 Leave', `l:${room.code}`);
      return send(p.id, text + (same(p.id, room.hostId) ? '' : '\n\nWaiting for the host to start a rematch…'), { reply_markup: kb });
    }));
  }

  async function onTimeout(code, round) {
    const room = rooms.get(code);
    if (!room || room.status !== 'playing' || room.game.round !== round) return;
    const g = room.game;
    const ch = room.players.find((p) => same(p.id, g.challengerId));
    if (ch) ch.away = true;
    const card = getTheme(room.themeId).byId[g.stacks[g.challengerId][0]];
    const attr = engine.ATTRS.slice().sort((a, b) => card.stats[b] - card.stats[a])[0];
    const res = applyChoice(room, g.challengerId, attr, round, true);
    if (!res.error) await afterChoice(room, res);
  }

  // ---------- commands ----------
  const privateOnly = (ctx) => {
    if (ctx.chat && ctx.chat.type === 'private') return true;
    ctx.reply(`Let's play in private so your cards stay hidden: https://t.me/${uname()}`).catch(() => {});
    return false;
  };

  bot.command('start', async (ctx) => {
    if (!privateOnly(ctx)) return;
    const payload = String(ctx.match || '');
    if (payload.startsWith('join_')) return joinRoom(ctx, payload.slice(5));
    const kb = new InlineKeyboard().text('➕ Create room', 'new');
    return ctx.reply('🎴 Welcome to Ultimate Card Arena!\n\nCreate a room and send the invite link to 1–3 friends, or join with /join CODE.\nSee /rules for how to play.', { reply_markup: kb });
  });
  bot.command('help', (ctx) => ctx.reply('/create – new room\n/join CODE – join a room\n/status – resend your current round\n/leave – leave the room\n/rules – how to play'));
  bot.command('rules', (ctx) => ctx.reply(RULES, { parse_mode: 'HTML' }));
  bot.command('create', async (ctx) => { if (privateOnly(ctx)) return createRoom(ctx); });
  bot.command('join', async (ctx) => {
    if (!privateOnly(ctx)) return;
    if (!ctx.match) return ctx.reply('Usage: /join ABC123');
    return joinRoom(ctx, ctx.match);
  });
  bot.command('leave', async (ctx) => {
    const room = rooms.get(userRoom.get(ctx.from.id));
    if (!room) return ctx.reply('You are not in a room.');
    const r = await leave(room, ctx.from.id);
    return ctx.reply(r === 'away' ? 'Marked as away: the bot will auto-play your turns. Send /status to come back.' : 'You left the room.');
  });
  bot.command('status', async (ctx) => {
    const room = rooms.get(userRoom.get(ctx.from.id));
    if (!room) return ctx.reply('You are not in a room. Use /create or /join CODE.');
    const p = room.players.find((x) => same(x.id, ctx.from.id));
    if (room.status === 'lobby') { p.lobbyMsg = null; return refreshLobby(room); }
    if (room.status === 'finished') return announceWinner(room);
    return sendRoundView(room, p);
  });

  // ---------- buttons ----------
  bot.on('callback_query:data', async (ctx) => {
    const [kind, code, a, b] = ctx.callbackQuery.data.split(':');
    const uid = ctx.from.id;
    let toast;
    let alert = false;
    try {
      if (kind === 'new') {
        await createRoom(ctx);
      } else {
        const room = rooms.get(code);
        const me = room && room.players.find((p) => same(p.id, uid));
        if (!room || !me) { toast = 'This room no longer exists.'; alert = true; }
        else if (kind === 't') {
          if (!same(uid, room.hostId) || room.status !== 'lobby') toast = 'Only the host can pick the universe.';
          else if (!THEMES.some((t) => t.id === a)) toast = 'Unknown universe.';
          else { room.themeId = a; await refreshLobby(room); }
        } else if (kind === 'r') {
          if (room.status === 'lobby') { me.ready = !me.ready; await refreshLobby(room); }
        } else if (kind === 's') {
          if (!same(uid, room.hostId) || room.status !== 'lobby') toast = 'Only the host can start.';
          else if (!canStart(room)) { toast = 'Need 2–4 players and everyone ready.'; alert = true; }
          else {
            const reserve = startMatch(room);
            const t = getTheme(room.themeId);
            await broadcast(room, `🎴 <b>Match started!</b> ${t.emoji} ${esc(t.name)}\nCards shuffled and dealt: ${room.game.stacks[room.players[0].id].length} each${reserve ? ` (+${reserve} reserve card set aside)` : ''}.`);
            await beginRound(room);
          }
        } else if (kind === 'l') {
          const r = await leave(room, uid);
          toast = r === 'away' ? 'Marked away. Send /status to return.' : 'You left the room.';
          if (r === 'left') await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => {});
        } else if (kind === 'a') {
          const res = applyChoice(room, uid, b, Number(a), false);
          if (res.error) { toast = res.error; alert = true; }
          else {
            await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => {});
            await afterChoice(room, res);
          }
        } else if (kind === 'm') {
          if (!same(uid, room.hostId) || room.status !== 'finished') toast = 'Only the host can start a rematch.';
          else {
            room.status = 'lobby';
            room.game = null;
            room.players.forEach((p) => { p.ready = false; p.away = false; p.lobbyMsg = null; });
            await refreshLobby(room);
          }
        }
      }
    } catch (e) {
      console.error(e);
      toast = 'Something went wrong. Try /status.';
    }
    await ctx.answerCallbackQuery(toast ? { text: toast, show_alert: alert } : undefined).catch(() => {});
  });

  bot.catch((err) => console.error('Bot error:', err.message));

  // drop abandoned rooms after 12h
  const sweeper = setInterval(() => {
    const cutoff = Date.now() - 12 * 3600 * 1000;
    for (const [code, r] of rooms) {
      if (r.createdAt < cutoff && r.status !== 'playing') {
        r.players.forEach((p) => userRoom.delete(p.id));
        rooms.delete(code);
      }
    }
    save();
  }, 3600 * 1000);
  sweeper.unref();

  load();
  rooms.forEach((r) => { if (r.status === 'playing') schedule(r); });

  bot._rooms = rooms; // exposed for tests
  return bot;
}

module.exports = { createBot };
