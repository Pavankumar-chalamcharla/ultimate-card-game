'use strict';
// Simulates 3 browsers (host + 2 guests) with an in-memory fake of PeerJS.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
let JSDOM;
try { ({ JSDOM } = require('jsdom')); } catch (e) { JSDOM = null; }

const docs = path.join(__dirname, '..', 'docs');
const read = (f) => fs.readFileSync(path.join(docs, f), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeNetwork() {
  const registry = new Map();
  let n = 0;
  class Emitter { constructor() { this.h = {}; } on(e, f) { (this.h[e] = this.h[e] || []).push(f); } emit(e, ...a) { (this.h[e] || []).forEach((f) => f(...a)); } }
  class Conn extends Emitter {
    constructor(peerId) { super(); this.peer = peerId; this.other = null; }
    send(d) { const copy = JSON.parse(JSON.stringify(d)); setTimeout(() => this.other.emit('data', copy), 0); }
  }
  class Peer extends Emitter {
    constructor(id) {
      super();
      this.id = id || 'guest' + ++n;
      setTimeout(() => {
        if (registry.has(this.id)) return this.emit('error', { type: 'unavailable-id' });
        registry.set(this.id, this); this.emit('open', this.id);
      }, 0);
    }
    connect(remoteId) {
      const mine = new Conn(remoteId), theirs = new Conn(this.id);
      mine.other = theirs; theirs.other = mine;
      setTimeout(() => {
        const remote = registry.get(remoteId);
        if (!remote) return this.emit('error', { type: 'peer-unavailable' });
        remote.emit('connection', theirs); mine.emit('open'); theirs.emit('open');
      }, 0);
      return mine;
    }
    destroy() { registry.delete(this.id); }
  }
  return Peer;
}

function openWindow(Peer) {
  const dom = new JSDOM('<!doctype html><body><div id="app"></div><div id="toast"></div></body>', { runScripts: 'outside-only', url: 'https://example.github.io/arena/' });
  const w = dom.window;
  w.Peer = Peer;
  for (const f of ['js/engine.js', 'js/themes.js', 'js/app.js']) w.eval(read(f));
  return w;
}
const type = (w, field, value) => { const el = w.document.querySelector(`[data-f=${field}]`); el.value = value; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const click = (w, sel) => { const el = w.document.querySelector(sel); assert.ok(el, 'missing ' + sel); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return; await sleep(5); } throw new Error('timeout'); };
const screen = (w) => w.document.querySelector('[data-screen]').dataset.screen;

test('host + 2 guests play a complete match in the browser build', { skip: !JSDOM }, async () => {
  const Peer = makeNetwork();
  const [h, a, b] = [openWindow(Peer), openWindow(Peer), openWindow(Peer)];
  type(h, 'name', 'Host'); click(h, '[data-a=create]');
  await until(() => screen(h) === 'lobby');
  const code = h.document.getElementById('code').textContent;
  assert.match(code, /^[A-Z2-9]{6}$/);
  for (const [w, nm] of [[a, 'Ann'], [b, 'Bo']]) {
    type(w, 'code', code.toLowerCase()); type(w, 'name', nm); click(w, '[data-a=join]');
    await until(() => screen(w) === 'lobby');
  }
  await until(() => h.document.body.textContent.includes('Players (3/4)'));
  assert.ok(h.document.querySelector('[data-a=start]').disabled);
  click(a, '[data-a=ready]'); click(b, '[data-a=ready]');
  await until(() => !h.document.querySelector('[data-a=start]').disabled);
  click(h, '[data-a=start]');
  await until(() => [h, a, b].every((w) => screen(w) === 'game'));
  const wins = [h, a, b];
  for (let i = 0; i < 3000 && !wins.some((w) => screen(w) === 'end'); i++) {
    for (const w of wins) {
      const btn = w.document.querySelector('[data-screen=game] button[data-a=choose]');
      if (btn) { btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); break; }
    }
    await sleep(4);
  }
  await until(() => wins.every((w) => screen(w) === 'end'));
  assert.ok(h.document.querySelector('[data-a=rematch]'));
  assert.ok(!a.document.querySelector('[data-a=rematch]'));
  click(h, '[data-a=rematch]');
  await until(() => wins.every((w) => screen(w) === 'lobby'));
  // a stranger with a wrong code gets a clean error
  const x = openWindow(Peer);
  type(x, 'code', 'ZZZZZZ'); type(x, 'name', 'X'); click(x, '[data-a=join]');
  await until(() => x.document.getElementById('toast').textContent.includes('Room not found'));
  [...wins, x].forEach((w) => w.close());
});
