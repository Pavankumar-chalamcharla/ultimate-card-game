'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createBot } = require('../src/bot');
const engine = require('../src/engine');

function makeBot(opts = {}) {
  const log = [];
  let mid = 100;
  const bot = createBot({ botInfo: { id: 1, is_bot: true, first_name: 'Arena', username: 'arena_bot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false }, ...opts });
  bot.api.config.use(async (prev, method, payload) => {
    log.push({ method, payload });
    if (method === 'sendMessage') return { ok: true, result: { message_id: ++mid, chat: { id: payload.chat_id }, date: 0, text: payload.text } };
    return { ok: true, result: true };
  });
  return { bot, log };
}
let uid = 0;
const user = (id, name) => ({ id, is_bot: false, first_name: name });
const say = (bot, u, text) => bot.handleUpdate({ update_id: ++uid, message: { message_id: ++uid, from: u, chat: { id: u.id, type: 'private' }, date: 0, text, entities: text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : [] } });
const tap = (bot, u, data) => bot.handleUpdate({ update_id: ++uid, callback_query: { id: String(++uid), from: u, chat_instance: 'c', data, message: { message_id: 5, chat: { id: u.id, type: 'private' }, date: 0 } } });

test('3 players play a full match through the bot', async () => {
  const { bot, log } = makeBot();
  const [a, b, c] = [user(1, 'Ann'), user(2, 'Bo'), user(3, 'Cy')];
  await say(bot, a, '/create');
  const room = [...bot._rooms.values()][0];
  await say(bot, b, `/start join_${room.code}`);
  await say(bot, c, `/join ${room.code.toLowerCase()}`);
  assert.strictEqual(room.players.length, 3);
  await tap(bot, b, `r:${room.code}`);
  await tap(bot, a, `s:${room.code}`); // c not ready -> refused
  assert.strictEqual(room.status, 'lobby');
  await tap(bot, c, `r:${room.code}`);
  await tap(bot, a, `s:${room.code}`);
  assert.strictEqual(room.status, 'playing');
  let rounds = 0;
  while (room.status === 'playing' && rounds < 3000) {
    const g = room.game;
    const total = Object.values(g.stacks).reduce((s, x) => s + x.length, 0) + g.reserve.length;
    assert.strictEqual(total, 52);
    const chal = [a, b, c].find((u) => u.id === g.challengerId);
    await tap(bot, user(99, 'Nobody'), `a:${room.code}:${g.round}:speed`); // outsider ignored
    const other = [a, b, c].find((u) => u.id !== g.challengerId);
    await tap(bot, other, `a:${room.code}:${g.round}:speed`); // not your turn
    await tap(bot, chal, `a:${room.code}:${g.round}:${engine.ATTRS[rounds % 10]}`);
    await tap(bot, chal, `a:${room.code}:${g.round - 1}:speed`); // stale tap ignored
    rounds++;
  }
  assert.strictEqual(room.status, 'finished');
  assert.ok(log.some((l) => l.method === 'sendMessage' && /wins the match/.test(l.payload.text)));
  await tap(bot, a, `m:${room.code}`);
  assert.strictEqual(room.status, 'lobby');
});

test('idle challenger is auto-played and match completes', async () => {
  const { bot } = makeBot({ graceMs: 15, awayMs: 3 });
  const [a, b] = [user(11, 'Ann'), user(12, 'Bo')];
  await say(bot, a, '/create');
  const room = [...bot._rooms.values()][0];
  await say(bot, b, `/join ${room.code}`);
  await tap(bot, b, `r:${room.code}`);
  await tap(bot, a, `s:${room.code}`);
  for (let i = 0; i < 1600 && room.status === 'playing'; i++) await new Promise((r) => setTimeout(r, 25));
  assert.strictEqual(room.status, 'finished');
});
