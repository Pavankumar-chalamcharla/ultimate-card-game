(function (global) {
'use strict';

// unbiased random integer in [min, max) using the browser/Node Web Crypto API
function randInt(min, max) {
  const range = max - min;
  const lim = Math.floor(4294967296 / range) * range;
  const a = new Uint32Array(1);
  let x;
  do { crypto.getRandomValues(a); x = a[0]; } while (x >= lim);
  return min + (x % range);
}

const ATTRS = ['strength', 'speed', 'endurance', 'durability', 'iq', 'battleIq', 'powers', 'combat', 'stamina', 'agility'];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(len = 6) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[randInt(0, CODE_ALPHABET.length)];
  return s;
}

// Fisher-Yates with a cryptographically secure RNG
function secureShuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 2p: 26/26, 3p: 17/17/17 + 1 reserve, 4p: 13 each. Index 0 of a stack is the top card.
function deal(cardIds, uids) {
  if (cardIds.length !== 52 || new Set(cardIds).size !== 52) throw new Error('A theme needs exactly 52 unique cards');
  const n = uids.length;
  if (n < 2 || n > 4) throw new Error('2-4 players required');
  const shuffled = secureShuffle(cardIds);
  const per = Math.floor(52 / n);
  const stacks = {};
  uids.forEach((u) => (stacks[u] = []));
  for (let i = 0; i < per * n; i++) stacks[uids[i % n]].push(shuffled[i]);
  const reserve = shuffled.slice(per * n);
  const total = Object.values(stacks).reduce((s, x) => s + x.length, 0) + reserve.length;
  if (total !== 52) throw new Error('Deal verification failed');
  return { stacks, reserve };
}

function nextChallenger(order, prevUid, stacks) {
  const idx = order.indexOf(prevUid);
  for (let k = 1; k <= order.length; k++) {
    const u = order[(idx + k) % order.length];
    if (stacks[u].length > 0) return u;
  }
  return null;
}

// Resolves one round (including tie-breakers). Mutates `stacks`.
function resolveRound({ stacks, order, challengerUid, getStat }) {
  const n = order.length;
  let contenders = order.filter((u) => stacks[u].length > 0);
  const pot = [];
  const steps = [];
  let winnerUid = null;
  let splitUids = [];
  for (;;) {
    const reveals = {};
    for (const u of contenders) {
      const id = stacks[u].shift();
      reveals[u] = { cardId: id, value: getStat(id) };
      pot.push(id);
    }
    const max = Math.max(...contenders.map((u) => reveals[u].value));
    const leaders = contenders.filter((u) => reveals[u].value === max);
    steps.push({ reveals, leaders });
    if (leaders.length === 1) { winnerUid = leaders[0]; break; }
    const canContinue = leaders.filter((u) => stacks[u].length > 0);
    if (canContinue.length === 0) { splitUids = leaders; break; }
    if (canContinue.length === 1) { winnerUid = canContinue[0]; break; }
    contenders = canContinue;
  }
  const shuffledPot = secureShuffle(pot);
  if (winnerUid !== null) {
    stacks[winnerUid].push(...shuffledPot); // bottom of the winner's stack
  } else {
    const k = splitUids.length;
    const base = Math.floor(shuffledPot.length / k);
    let rem = shuffledPot.length - base * k;
    const ci = order.indexOf(challengerUid);
    const clockwise = splitUids.slice().sort((a, b) => ((order.indexOf(a) - ci + n) % n) - ((order.indexOf(b) - ci + n) % n));
    let p = 0;
    for (const u of clockwise) {
      const take = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      stacks[u].push(...shuffledPot.slice(p, p + take));
      p += take;
    }
  }
  return { winnerUid, splitUids, potSize: pot.length, steps };
}

function playRound({ order, stacks, challengerUid, round, attr, getStat, maxRounds = 400 }) {
  const res = resolveRound({ stacks, order, challengerUid, getStat: (id) => getStat(id, attr) });
  const counts = {};
  order.forEach((u) => (counts[u] = stacks[u].length));
  const alive = order.filter((u) => counts[u] > 0);
  let finished = false;
  let matchWinnerUid = null;
  if (alive.length <= 1) { finished = true; matchWinnerUid = alive[0] ?? null; }
  else if (round >= maxRounds) { finished = true; matchWinnerUid = alive.slice().sort((a, b) => counts[b] - counts[a])[0]; }
  const eliminated = order.filter((u) => counts[u] === 0);
  const nextChallengerUid = finished ? challengerUid : nextChallenger(order, challengerUid, stacks);
  return {
    counts, eliminated, finished, matchWinnerUid, nextChallengerUid,
    last: { round, attr, challengerUid, winnerUid: res.winnerUid, splitUids: res.splitUids, potSize: res.potSize, steps: res.steps },
  };
}

const api = { ATTRS, makeCode, secureShuffle, deal, nextChallenger, resolveRound, playRound };
if (typeof module === 'object' && module.exports) module.exports = api; else global.Engine = api;

})(typeof globalThis !== 'undefined' ? globalThis : this);
