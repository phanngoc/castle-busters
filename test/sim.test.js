// Mô phỏng PvP (sim.js) + room module đã build (server/room.js) chạy trong vm
// giống sandbox của platform: không require, không window.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RULES = require('../rules.js');
const SIM = require('../sim.js')(RULES);
const DT = 1 / 30;

function run(s, secs) { for (let t = 0; t < secs; t += DT) SIM.step(s, DT); }
function evs(s, n) { return s.events.filter((e) => e[0] === n); }

test('bắn đại bác vào lâu đài địch làm vỡ gạch, có sự kiện brk', () => {
  const s = SIM.create();
  const before = SIM.bricks(s.side.R.castle);
  const fi = SIM.frontColumn(s.side.R.castle);
  const col = s.side.R.castle.cols[fi];
  assert.ok(SIM.fire(s, 'L', col.x + SIM.WORLD.bw / 2, SIM.WORLD.gy - col.hp.length * SIM.WORLD.bh * 0.6));
  assert.equal(SIM.fire(s, 'L', 300, 400), false, 'đang hồi chiêu thì không bắn được');
  run(s, 1.6);
  assert.ok(SIM.bricks(s.side.R.castle) < before, 'phải mất gạch');
  assert.ok(evs(s, 'brk').length > 0);
  assert.equal(evs(s, 'shot').length, 1);
  assert.equal(evs(s, 'boom').length, 1);
});

test('không được bắn vào nửa sân của mình; toạ độ rác bị từ chối', () => {
  const s = SIM.create();
  assert.equal(SIM.fire(s, 'L', 50, 400), false);
  assert.equal(SIM.fire(s, 'R', 350, 400), false);
  assert.equal(SIM.fire(s, 'R', NaN, 400), false);
  assert.ok(SIM.fire(s, 'R', 50, 400));
});

test('triển quân tốn năng lượng, không đủ thì từ chối, loại lạ bị từ chối', () => {
  const s = SIM.create();
  assert.equal(s.side.L.energy, RULES.START_ENERGY);
  assert.ok(SIM.deploy(s, 'L', 'rusher'));
  assert.ok(SIM.deploy(s, 'L', 'knight'));
  assert.equal(SIM.deploy(s, 'L', 'giant'), false, 'hết năng lượng');
  assert.equal(SIM.deploy(s, 'R', '__proto__'), false);
  assert.equal(s.units.length, 2);
});

// PvP phải công bằng tuyệt đối: thứ tự duyệt mảng không được cho bên nào đánh
// trước, và "cột trước" của hai lâu đài phải là cột sát giữa sân ở CẢ hai bên.
for (const team of [['knight', 'rusher', 'archer'], ['giant', 'bomber'], ['bomber', 'archer', 'rusher'], ['giant', 'knight', 'archer']]) {
  test('đối xứng: ' + team.join('+') + ' hai bên ⇒ hai lâu đài mất gạch như nhau', () => {
    const s = SIM.create({});
    s.side.L.energy = s.side.R.energy = 10;
    for (const k of team) { SIM.deploy(s, 'L', k); SIM.deploy(s, 'R', k); }
    run(s, 25);
    assert.equal(SIM.bricks(s.side.L.castle), SIM.bricks(s.side.R.castle));
    assert.deepEqual(s.units.filter((u) => u.side === 'L').map((u) => u.type),
      s.units.filter((u) => u.side === 'R').map((u) => u.type));
  });
}

test('cột trước của lâu đài phải là cột sát giữa sân (không phải cột ngoài cùng)', () => {
  const s = SIM.create();
  const R4 = s.side.R.castle.cols[4], R0 = s.side.R.castle.cols[0];
  assert.ok(R4.x < R0.x, 'cột 4 của bên phải nằm gần giữa sân hơn cột 0');
  assert.equal(SIM.frontColumn(s.side.R.castle), 4);
  assert.equal(SIM.frontColumn(s.side.L.castle), 4);
});

test('lính tự đi đánh lâu đài khi không có địch cản', () => {
  const s = SIM.create();
  s.side.L.energy = 10;
  SIM.deploy(s, 'L', 'giant');
  const before = SIM.bricks(s.side.R.castle);
  run(s, 12);
  assert.ok(SIM.bricks(s.side.R.castle) < before);
  assert.ok(s.units[0].atk > 0, 'đếm số đòn đánh để client chạy hoạt ảnh');
});

test('hết 60s: chênh nhiều thì phân thắng thua, sát nút thì hiệp phụ', () => {
  const a = SIM.create();
  a.side.R.castle.cols[0].hp = [];   // R mất 4 viên
  run(a, RULES.ROUND + 0.1);
  assert.equal(a.over, true); assert.equal(a.result.win, 'L');

  const b = SIM.create();
  run(b, RULES.ROUND + 0.1);
  assert.equal(b.overtime, true, 'hoà gạch ⇒ hiệp phụ');
  run(b, RULES.OT_SECS + 0.1);
  assert.equal(b.over, true); assert.equal(b.result.win, 'draw', 'PvP hoà tuyệt đối thì là hoà, không ưu tiên bên nào');
});

test('phá hết gạch là KO ngay', () => {
  const s = SIM.create();
  s.side.L.castle.cols.forEach((c) => { c.hp = []; });
  SIM.step(s, DT);
  assert.deepEqual(s.result, { win: 'R', ko: true });
});

// ── room module trong vm (như sandbox platform) ─────────────────────────────
function loadRoom() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'room.js'), 'utf8');
  const ctx = { Math, JSON, Number, String, Boolean, Array, Object, isNaN, isFinite, parseInt, parseFloat,
    console, module: { exports: {} }, exports: {} };
  ctx.globalThis = ctx;
  vm.createContext(ctx, { codeGeneration: { strings: false, wasm: false } });
  new vm.Script(src, { filename: 'room.js' }).runInContext(ctx, { timeout: 1000 });
  const mod = ctx.module.exports;
  const out = [];
  const room = { state: mod.initialState(), players: [], locked: false,
    broadcast: (n, d) => out.push([n, d]), lock() { this.locked = true; }, unlock() { this.locked = false; } };
  return { mod, room, out };
}
function join(env, id, name) { env.room.players.push({ id, name, live: true }); env.mod.onJoin(env.room, { id, name }); }
function tick(env, secs) { for (let t = 0; t < secs; t += DT) env.mod.onTick(env.room, DT); }

test('room: đủ 2 người ⇒ khoá phòng, đếm ngược 3s rồi vào trận', () => {
  const env = loadRoom();
  assert.equal(env.mod.config.maxPlayers, 2);
  join(env, 'a', 'An');
  assert.equal(env.room.state.ph, 'wait');
  join(env, 'b', '<b>Bình</b>');
  assert.equal(env.room.state.ph, 'count');
  assert.equal(env.room.locked, true);
  assert.equal(env.room.state.n.R, 'bBình/b', 'tên bị lọc ký tự HTML');
  tick(env, 3.1);
  assert.equal(env.room.state.ph, 'play');
  assert.ok(env.out.some((e) => e[0] === 'go'));
  assert.equal(env.room.state.c.L.length, 5);
  assert.equal(env.room.state.c.L[2], '22222222');
});

test('room: lệnh của người chơi đi đúng bên, broadcast fx mỗi tick', () => {
  const env = loadRoom();
  join(env, 'a', 'An'); join(env, 'b', 'Bình'); tick(env, 3.1);
  env.mod.onMessage(env.room, { id: 'b' }, 'deploy', { k: 'rusher' });
  const ids = Object.keys(env.room.state.u);
  assert.equal(ids.length, 1);
  assert.equal(env.room.state.u[ids[0]].s, 'R');
  env.mod.onMessage(env.room, { id: 'a' }, 'fire', { x: 330, y: 500 });
  tick(env, DT);
  const fx = env.out.filter((e) => e[0] === 'fx').flatMap((e) => e[1]);
  assert.ok(fx.some((e) => e[0] === 'dep'));
  assert.ok(fx.some((e) => e[0] === 'shot' && e[1].s === 'L'));
  env.mod.onMessage(env.room, { id: 'zzz' }, 'deploy', { k: 'giant' });   // người lạ: bỏ qua
  assert.equal(Object.keys(env.room.state.u).length, 1);
});

test('room: rớt mạng giữa trận quá 15s ⇒ xử thua; thoát hẳn ⇒ thua ngay', () => {
  const env = loadRoom();
  join(env, 'a', 'An'); join(env, 'b', 'Bình'); tick(env, 3.1);
  env.room.players[1].live = false;
  tick(env, 10);
  assert.equal(env.room.state.ph, 'play', 'còn trong cửa sổ chờ nối lại');
  assert.equal(env.room.state.on.R, false);
  tick(env, 6);
  assert.equal(env.room.state.ph, 'over');
  assert.equal(env.room.state.res.w, 'L');
  assert.equal(env.room.state.res.ff, 'R');

  const e2 = loadRoom();
  join(e2, 'a', 'An'); join(e2, 'b', 'Bình'); tick(e2, 4);
  e2.mod.onLeave(e2.room, { id: 'a' }, 'left');
  assert.equal(e2.room.state.res.w, 'R');
});

test('room: cả hai bấm đấu lại ⇒ trận mới, lâu đài nguyên vẹn', () => {
  const env = loadRoom();
  join(env, 'a', 'An'); join(env, 'b', 'Bình'); tick(env, 3.1);
  tick(env, RULES.ROUND + RULES.OT_SECS + 1);
  assert.equal(env.room.state.ph, 'over');
  env.mod.onMessage(env.room, { id: 'a' }, 'rematch', {});
  assert.equal(env.room.state.ph, 'over'); assert.equal(env.room.state.rm.L, true);
  env.mod.onMessage(env.room, { id: 'b' }, 'rematch', {});
  assert.equal(env.room.state.ph, 'count');
  assert.equal(env.room.state.res, null);
});
