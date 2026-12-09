'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../src/engine');
const { THEMES } = require('../src/themes');

const ids = THEMES[0].cards.map((c) => c.id);

test('deal: 2/3/4 players, nothing lost', () => {
  for (const [n, per, res] of [[2, 26, 0], [3, 17, 1], [4, 13, 0]]) {
    const uids = Array.from({ length: n }, (_, i) => i + 1);
    const { stacks, reserve } = engine.deal(ids, uids);
    uids.forEach((u) => assert.strictEqual(stacks[u].length, per));
    assert.strictEqual(reserve.length, res);
    const all = [...uids.flatMap((u) => stacks[u]), ...reserve];
    assert.strictEqual(new Set(all).size, 52);
  }
});

test('simple win collects all revealed cards', () => {
  const stacks = { 1: ['a', 'b'], 2: ['c', 'd'] };
  const val = { a: 10, b: 0, c: 50, d: 0 };
  const r = engine.resolveRound({ stacks, order: [1, 2], challengerUid: 1, getStat: (id) => val[id] });
  assert.strictEqual(r.winnerUid, 2);
  assert.deepStrictEqual(stacks[1], ['b']);
  assert.strictEqual(stacks[2].length, 3);
});

test('tie goes to next cards; loser cards stay in pot', () => {
  const stacks = { 1: ['a', 'x'], 2: ['b', 'y'], 3: ['c'] };
  const val = { a: 50, b: 50, c: 10, x: 5, y: 9 };
  const r = engine.resolveRound({ stacks, order: [1, 2, 3], challengerUid: 1, getStat: (id) => val[id] });
  assert.strictEqual(r.winnerUid, 2);
  assert.strictEqual(r.potSize, 5);
  assert.strictEqual(stacks[2].length, 5);
  assert.strictEqual(stacks[1].length, 0);
});

test('tie where only one tied player can continue: that player wins', () => {
  const stacks = { 1: ['a'], 2: ['b', 'y'] };
  const val = { a: 50, b: 50, y: 1 };
  const r = engine.resolveRound({ stacks, order: [1, 2], challengerUid: 1, getStat: (id) => val[id] });
  assert.strictEqual(r.winnerUid, 2);
  assert.strictEqual(stacks[2].length, 3); // y + pot (a, b)
});

test('tie where nobody can continue: pot split, remainder clockwise from challenger', () => {
  const stacks = { 1: ['a'], 2: ['b'], 3: ['c'] };
  const val = { a: 50, b: 50, c: 50 };
  const r = engine.resolveRound({ stacks, order: [1, 2, 3], challengerUid: 2, getStat: (id) => val[id] });
  assert.strictEqual(r.winnerUid, null);
  assert.deepStrictEqual([stacks[1].length, stacks[2].length, stacks[3].length], [1, 1, 1]);
  const s2 = { 1: ['a'], 2: ['b'] };
  engine.resolveRound({ stacks: s2, order: [1, 2], challengerUid: 1, getStat: () => 1 });
  assert.deepStrictEqual([s2[1].length, s2[2].length], [1, 1]);
});

test('full random matches always finish and conserve cards', () => {
  const theme = THEMES[0];
  for (const n of [2, 3, 4]) {
    for (let game = 0; game < 40; game++) {
      const order = Array.from({ length: n }, (_, i) => i + 1);
      const { stacks, reserve } = engine.deal(ids, order);
      let challenger = order[0];
      let round = 1;
      let finished = false;
      while (!finished) {
        const top = theme.byId[stacks[challenger][0]];
        const attr = engine.ATTRS[Math.floor(Math.random() * 10)];
        void top;
        const out = engine.playRound({ order, stacks, challengerUid: challenger, round, attr, getStat: (id, a) => theme.byId[id].stats[a], maxRounds: 2000 });
        const total = order.reduce((s, u) => s + stacks[u].length, 0) + reserve.length;
        assert.strictEqual(total, 52);
        finished = out.finished;
        challenger = out.nextChallengerUid;
        round++;
      }
      assert.ok(round < 2002);
    }
  }
});
