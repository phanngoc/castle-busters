/* difficulty.js — đo độ khó Castle Busters: chạy game.js THẬT trong Node (DOM giả, không render),
   3 trình độ người chơi × các màn, chia ra nhiều tiến trình.
   Chạy: node test/difficulty.js            (N=60 trận/ô, LV=1,5,10 chọn màn, BOTS=casual,average,skilled)
         ROOT=/đường/dẫn/bản/khác node test/difficulty.js   → đo bản khác để so trước/sau
   Bot tuân đúng luật người chơi: năng lượng, hồi đại bác, chỉ bắn được 60% sân phía địch. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { fork } = require('node:child_process');

// react: nghỉ thêm giữa hai phát (s) · err: sai số ngắm (bề rộng gạch) · think: nhịp ra quân (s)
// counter: xác suất chọn quân khắc chế · dig: xác suất bắn sập hầm · balloon: xác suất bắn khí cầu
const BOTS = {
  newbie:  { react: [2.0, 5.0], err: 2.2, think: [3.0, 6.0], counter: 0,   dig: 0,   balloon: 0.05 },
  casual:  { react: [0.9, 2.4], err: 1.3, think: [2.0, 3.6], counter: 0,   dig: 0.1, balloon: 0.15 },
  average: { react: [0.35, 1.1], err: 0.8, think: [0.9, 2.0], counter: 0.35, dig: 0.4, balloon: 0.4 },
  skilled: { react: [0.1, 0.4], err: 0.4, think: [0.3, 0.9], counter: 0.75, dig: 0.8, balloon: 0.8 }
};

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function load(root, seed) {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : /^create|^getImage|measure/.test(String(k)) ? () => grad : noop, set: (o, k, v) => { o[k] = v; return true; } });
  const el = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, addEventListener: noop, appendChild: noop,
    getContext: () => ctx, querySelector: el, querySelectorAll: () => [], animate: noop, setAttribute: noop, getAttribute: () => null, innerHTML: '', textContent: '', value: '' });
  const els = {}, store = {};
  const M = {}; Object.getOwnPropertyNames(Math).forEach((k) => { M[k] = Math[k]; }); M.random = rng(seed);
  const w = { innerWidth: 390, innerHeight: 844, devicePixelRatio: 1, addEventListener: noop, location: { search: '?debug=1' },
    document: { getElementById: (id) => els[id] || (els[id] = el()), createElement: el, querySelectorAll: () => [], querySelector: el, addEventListener: noop, body: el() },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    requestAnimationFrame: noop, setTimeout: noop, clearTimeout: noop, setInterval: noop, navigator: {}, performance: { now: () => 0 }, Math: M, console };
  w.window = w; w.self = w;
  // new Function thay cho node:vm: vm + JIT của Node 24 thỉnh thoảng SIGSEGV khi chạy hàng nghìn trận
  const names = Object.keys(w).concat('module');
  for (const f of ['rules.js', 'game.js']) new Function(...names, fs.readFileSync(path.join(root, f), 'utf8'))(...names.map((k) => w[k]));
  return { cb: w.__cb, rnd: M.random };
}

function play(env, level, B, mode, form) {
  const { cb, rnd } = env, R = cb.RULES, r = (a) => a[0] + rnd() * (a[1] - a[0]);
  cb.setLevel(level); if (cb.setForm) cb.setForm(form || 0);
  cb.newGame(mode || 'campaign');
  // đội hình như người thật: có Khổng lồ là mang; đạn tròn
  if (level >= R.UNIT_UNLOCK.giant) cb.setLoadout(['knight', 'archer', 'bomber', 'giant'], 'ball');
  const S = cb.S, U = cb.UNIT_TYPES, g = cb.geo(), dt = 1 / 30;
  // Người chơi lên cấp quân cùng nhịp với chiến dịch, chậm hơn AI một cấp (không nạp tiền).
  if (S.mode === 'campaign') for (const k in S.lv.L) S.lv.L[k] = Math.max(1, R.aiUnitLevel(level) - 1);
  let t = 0, nd = 1 + rnd(), nf = 1 + rnd(), want = null, seenB = null, tryB = false, steps = 0;
  while (!S.over && steps++ < 30 * 120) {
    t += dt;
    if (t >= nd) {
      if (!want) {
        let thr = null, tx = 1e9; for (const u of S.units) if (u.side === 'R' && u.hp > 0 && !u.ug && u.x < tx) { tx = u.x; thr = u.type; }
        const c = thr && R.COUNTER[thr];
        want = c && S.deck.indexOf(c) >= 0 && rnd() < B.counter ? c : S.deck[Math.floor(rnd() * S.deck.length)];
      }
      if (U[want].cost <= S.energy) { cb.deploy(want); want = null; nd = t + r(B.think); }
    }
    if (S.cannonCd <= 0 && t >= nf) {
      const e = () => (rnd() + rnd() - 1) * 1.6 * B.err * g.brickW;
      let x = null, y = 0;
      const dig = S.units.find((u) => u.side === 'R' && u.ug && u.hp > 0 && u.x > g.W * 0.42 && !u.botSeen);
      if (S.balloon && S.balloon !== seenB) { seenB = S.balloon; tryB = rnd() < B.balloon; }
      if (dig) { dig.botSeen = true; if (rnd() < B.dig) { x = dig.x - dig.t.speed * 0.6 + e(); y = g.groundY; } }
      if (x == null && S.balloon && tryB && S.balloon.x > g.W * 0.45) { tryB = false; x = S.balloon.x + S.balloon.dir * 18 + e(); y = S.balloon.y - 6 + e() * 0.6; }
      if (x == null) { const f = cb.frontColumn('R'); if (f) { x = f.x + g.brickW / 2 + e(); y = g.groundY - f.n * g.brickH * (0.35 + rnd() * 0.5) + e() * 0.5; } }
      if (x != null) cb.fire(Math.max(g.W * 0.4, x), y);
      nf = t + R.AMMO.ball.cd + r(B.react);
    }
    cb.step(dt);
  }
  return { win: S.result === 'win', ko: S.time > 0 && !S.overtime, t, ot: S.overtimeUsed, hpL: S.hpL, hpR: S.hpR };
}

function cell(root, bot, level, n, mode) {
  const env = load(root, 1000 * level + bot.length), o = { bot, level, n, win: 0, t: 0, ot: 0, hpL: 0, ko: 0, close: 0 };
  for (let i = 0; i < n; i++) { const m = play(env, level, BOTS[bot], mode); o.win += m.win; o.t += m.t; o.ot += m.ot; o.hpL += m.hpL; o.ko += m.win && m.ko; o.close += Math.abs(m.hpL - m.hpR) < 0.25; }
  for (const k of ['win', 't', 'ot', 'hpL', 'ko', 'close']) o[k] /= n;
  return o;
}

// Cả chiến dịch: n người chơi đi từ màn 1, thua thì đánh lại, phong độ chạy theo luật thật.
// level ở đây = số thứ tự người chơi (để chia việc); trả về số lần thử từng màn, bỏ cuộc sau 15 lần.
function campaign(root, bot, who) {
  const env = load(root, 77 + who * 131 + bot.length), R = env.cb.RULES, tries = [], forms = []; let form = 0;
  for (let lv = 1; lv <= 20; lv++) {
    let k = 0, m;
    do { m = play(env, lv, BOTS[bot], 'campaign', form); k++; if (R.nextForm) form = R.nextForm(form, m.win ? 'win' : 'lose', m.hpL); } while (!m.win && k < 15);
    tries.push(k); forms.push(form);
  }
  return { bot, level: who, tries, forms };
}

async function measure(opts) {
  opts = opts || {};
  const root = opts.root || path.join(__dirname, '..'), n = opts.n || 60, lvs = opts.levels || Array.from({ length: 20 }, (_, i) => i + 1), bots = opts.bots || Object.keys(BOTS);
  const jobs = []; for (const b of bots) for (const l of lvs) jobs.push([root, b, l, n, opts.mode]);
  const out = [], P = Math.min(jobs.length, Math.max(1, Math.min(6, os.cpus().length - 2)));
  await Promise.all(Array.from({ length: P }, () => new Promise((res, rej) => {
    const c = fork(__filename, ['--worker']);
    const next = () => { const j = jobs.shift(); if (j) c.send(j); else { c.disconnect(); res(); } };
    c.on('message', (m) => { out.push(m); next(); }); c.on('error', rej); c.on('exit', (code, sig) => { if (code || sig) rej(new Error('worker exit ' + (sig || code))); }); next();
  })));
  return out;
}

module.exports = { measure, load, play, BOTS };
if (process.argv[2] === '--worker') process.on('message', (j) => process.send(j[4] === 'run' ? campaign(j[0], j[1], j[2]) : cell(...j)));
else if (require.main === module) (async () => {
  const E = process.env, bots = E.BOTS ? E.BOTS.split(',') : Object.keys(BOTS), t0 = Date.now();
  const levels = E.LV ? E.LV.split(',').map(Number) : undefined;
  const r = await measure({ root: E.ROOT, n: +E.N || 60, levels, bots, mode: E.MODE });
  const p = (v) => String(Math.round(v * 100)).padStart(4) + '%';
  for (const b of bots) {
    const rows = r.filter((x) => x.bot === b).sort((x, y) => x.level - y.level);
    console.log('\n' + b); console.log('màn     ' + rows.map((x) => String(x.level).padStart(5)).join(''));
    console.log('thắng   ' + rows.map((x) => p(x.win)).join('')); console.log('nhà còn ' + rows.map((x) => p(x.hpL)).join(''));
    console.log('sát nút ' + rows.map((x) => p(x.close)).join('')); console.log('giây    ' + rows.map((x) => String(Math.round(x.t)).padStart(5)).join(''));
  }
  // CAMP=số người chơi giả lập mỗi trình độ (0 = bỏ qua)
  const np = E.CAMP === undefined ? 40 : +E.CAMP;
  if (np && E.MODE !== 'standard') {
    const c = await measure({ root: E.ROOT, bots, levels: Array.from({ length: np }, (_, i) => i + 1), mode: 'run' });
    console.log('\nCHIẾN DỊCH — số lần thử trung bình để qua màn (có phong độ)\nmàn     ' + Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(5)).join('') + '  tổng');
    for (const b of bots) {
      const rows = c.filter((x) => x.bot === b), avg = (k, i) => rows.reduce((a, x) => a + x[k][i], 0) / rows.length, a = Array.from({ length: 20 }, (_, i) => avg('tries', i));
      console.log(b.padEnd(8) + a.map((v) => v.toFixed(1).padStart(5)).join('') + '  ' + a.reduce((x, y) => x + y, 0).toFixed(0) + ' trận');
      console.log(' phong độ' + a.map((_, i) => avg('forms', i).toFixed(1).padStart(5)).join('').slice(1));
    }
  }
  console.log('\n' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
})();
