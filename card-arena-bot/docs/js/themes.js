(function (global) {
'use strict';
const E = (typeof module === 'object' && module.exports) ? require('./engine') : global.Engine;
const ATTRS = E.ATTRS;

const RANKS = [[90, 'SSS', 'Mythic'], [80, 'SS', 'Legendary'], [70, 'S', 'Epic'], [60, 'A', 'Rare'], [50, 'B', 'Uncommon'], [40, 'C', 'Common'], [0, 'D', 'Common']];

// rows: [name, strength, speed, endurance, durability, iq, battleIq, powers, combat, stamina, agility]
function build(id, name, emoji, rows) {
  if (rows.length !== 52) throw new Error(`${name}: needs 52 cards, has ${rows.length}`);
  if (new Set(rows.map((r) => r[0])).size !== 52) throw new Error(`${name}: duplicate names`);
  const cards = rows.map((r, i) => {
    const stats = {};
    ATTRS.forEach((a, k) => {
      const v = r[k + 1];
      if (!Number.isInteger(v) || v < 0 || v > 100) throw new Error(`${r[0]}: bad ${a}`);
      stats[a] = v;
    });
    const overall = Math.round(ATTRS.reduce((s, a) => s + stats[a], 0) / ATTRS.length); // equal-weight average
    const [, rank, rarity] = RANKS.find(([min]) => overall >= min);
    return { id: `${id}_${String(i + 1).padStart(2, '0')}`, number: i + 1, name: r[0], themeId: id, stats, overall, rank, rarity };
  });
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  return { id, name, emoji, cards, byId };
}

const naruto = [
  ['Naruto Uzumaki', 88, 90, 95, 88, 62, 80, 97, 85, 99, 88],
  ['Sasuke Uchiha', 82, 95, 85, 80, 85, 92, 95, 92, 82, 94],
  ['Sakura Haruno', 85, 70, 72, 70, 88, 78, 70, 80, 68, 72],
  ['Kakashi Hatake', 70, 88, 80, 75, 92, 97, 88, 95, 78, 88],
  ['Itachi Uchiha', 75, 96, 78, 72, 98, 99, 96, 97, 70, 95],
  ['Madara Uchiha', 96, 93, 90, 92, 92, 98, 100, 98, 95, 90],
  ['Hashirama Senju', 97, 88, 98, 97, 86, 92, 100, 95, 98, 85],
  ['Tobirama Senju', 80, 98, 82, 80, 96, 96, 92, 93, 80, 92],
  ['Minato Namikaze', 82, 100, 85, 80, 96, 98, 96, 97, 82, 98],
  ['Jiraiya', 86, 84, 85, 84, 92, 93, 92, 92, 82, 82],
  ['Tsunade', 98, 70, 86, 90, 90, 88, 90, 86, 84, 68],
  ['Orochimaru', 72, 84, 88, 90, 98, 94, 94, 88, 78, 84],
  ['Pain', 78, 80, 85, 88, 95, 96, 98, 90, 76, 78],
  ['Konan', 55, 76, 70, 68, 90, 88, 86, 78, 68, 80],
  ['Obito Uchiha', 82, 92, 88, 88, 88, 94, 98, 92, 86, 90],
  ['Gaara', 74, 78, 86, 92, 86, 90, 92, 82, 85, 70],
  ['Rock Lee', 88, 96, 98, 90, 52, 72, 20, 98, 98, 96],
  ['Might Guy', 96, 100, 100, 95, 60, 92, 28, 100, 100, 98],
  ['Neji Hyuga', 74, 88, 76, 74, 92, 92, 80, 94, 74, 88],
  ['Hinata Hyuga', 66, 76, 74, 70, 82, 80, 78, 86, 76, 78],
  ['Shikamaru Nara', 40, 68, 66, 60, 100, 98, 70, 60, 62, 66],
  ['Choji Akimichi', 90, 58, 90, 92, 60, 70, 72, 78, 92, 50],
  ['Ino Yamanaka', 44, 64, 60, 55, 86, 78, 70, 58, 58, 66],
  ['Kiba Inuzuka', 64, 86, 78, 72, 60, 72, 62, 80, 80, 88],
  ['Shino Aburame', 54, 70, 74, 70, 90, 88, 76, 70, 78, 66],
  ['Tenten', 52, 72, 66, 60, 72, 80, 60, 82, 66, 80],
  ['Temari', 60, 76, 70, 66, 86, 84, 78, 76, 72, 74],
  ['Kankuro', 62, 70, 72, 76, 84, 82, 76, 72, 68, 70],
  ['Killer Bee', 90, 88, 94, 92, 72, 86, 92, 92, 96, 86],
  ['Fourth Raikage', 96, 100, 94, 94, 62, 76, 86, 96, 92, 96],
  ['Onoki', 66, 78, 66, 66, 96, 94, 94, 80, 64, 76],
  ['Mei Terumi', 64, 76, 78, 72, 92, 88, 92, 78, 80, 72],
  ['Kisame Hoshigaki', 90, 80, 100, 94, 74, 86, 86, 92, 100, 78],
  ['Deidara', 58, 80, 70, 64, 88, 90, 92, 76, 72, 82],
  ['Sasori', 62, 86, 80, 92, 96, 94, 90, 86, 76, 86],
  ['Hidan', 70, 78, 96, 100, 52, 64, 74, 80, 90, 74],
  ['Kakuzu', 80, 76, 92, 98, 86, 88, 88, 86, 86, 72],
  ['Zabuza Momochi', 82, 86, 84, 80, 78, 88, 76, 92, 80, 86],
  ['Haku', 50, 92, 62, 58, 86, 86, 86, 78, 68, 94],
  ['Kabuto Yakushi', 74, 88, 92, 90, 96, 92, 92, 88, 86, 86],
  ['Kaguya Otsutsuki', 98, 92, 98, 100, 90, 90, 100, 92, 100, 90],
  ['Black Zetsu', 55, 86, 90, 90, 98, 94, 82, 70, 100, 86],
  ['Hiruzen Sarutobi', 72, 80, 78, 78, 95, 96, 94, 88, 70, 76],
  ['Danzo Shimura', 70, 86, 80, 86, 94, 94, 92, 86, 72, 84],
  ['Kushina Uzumaki', 76, 84, 92, 86, 84, 84, 92, 84, 92, 80],
  ['Asuma Sarutobi', 74, 80, 76, 72, 82, 88, 70, 88, 74, 80],
  ['Yamato', 70, 80, 82, 86, 84, 86, 88, 80, 80, 78],
  ['Shisui Uchiha', 74, 100, 82, 76, 96, 96, 98, 95, 80, 98],
  ['Boruto Uzumaki', 72, 86, 84, 78, 80, 86, 92, 82, 82, 86],
  ['Kawaki', 88, 90, 88, 92, 74, 82, 92, 86, 90, 86],
  ['Konohamaru Sarutobi', 60, 76, 72, 66, 68, 74, 72, 70, 70, 76],
  ['Sai', 56, 80, 74, 68, 88, 86, 76, 82, 72, 82],
];

// Original fantasy universe (no third-party IP), deterministic pseudo-random stats
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function fantasyRows() {
  const first = ['Aldric', 'Brynn', 'Caelum', 'Dorian', 'Elowen', 'Fenris', 'Gwyn', 'Haldor', 'Isolde', 'Jarek', 'Kaela', 'Lorcan', 'Mirela'];
  const tail = ['the Ashen', 'Stormborn', 'of the Veil', 'Ironhand'];
  const r = rng(20261209);
  const rows = [];
  for (const t of tail) for (const f of first) {
    const base = 35 + Math.floor(r() * 45);
    const stats = ATTRS.map(() => Math.max(5, Math.min(99, base + Math.floor((r() - 0.5) * 50))));
    rows.push([`${f} ${t}`, ...stats]);
  }
  return rows;
}

const THEMES = [
  build('naruto', 'Naruto', '🍥', naruto),
  build('fantasy', 'Original Fantasy', '🐉', fantasyRows()),
];
const getTheme = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

const api = { THEMES, getTheme };
if (typeof module === 'object' && module.exports) module.exports = api; else global.Themes = api;

})(typeof globalThis !== 'undefined' ? globalThis : this);
