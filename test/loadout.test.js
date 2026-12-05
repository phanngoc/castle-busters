'use strict';
// Đấu trường + trang bị + khinh khí cầu (rules.js, 04/12/2026).
const test = require('node:test');
const assert = require('node:assert');
const R = require('../rules.js');

test('đấu trường: mỗi 4 màn một vùng, phủ kín màn 1..20, chất liệu địch có thật', () => {
  const seen = [];
  for (let l = 1; l <= 20; l++) seen.push(R.arenaFor(l).id);
  assert.deepStrictEqual([seen[0], seen[4], seen[8], seen[12], seen[16], seen[19]], ['meadow', 'desert', 'snow', 'bamboo', 'volcano', 'volcano']);
  assert.strictEqual(R.arenaFor(0).id, 'meadow');
  assert.strictEqual(R.arenaFor(99).id, 'volcano');
  for (const a of R.ARENAS) {
    assert.ok(R.SKINS[a.theme], a.id + ' theme ' + a.theme);
    assert.ok(a.ai.length >= R.DECK_SIZE && a.ai.every((u) => R.ALL_UNITS.includes(u)), a.id + ' ai deck');
  }
});

test('đội hình: màn 1 có đúng 4 quân khởi đầu; Khổng lồ mở màn 3, Đặc công màn 5', () => {
  assert.deepStrictEqual(R.unlockedUnits(1), R.DEFAULT_DECK);
  assert.ok(R.unlockedUnits(3).includes('giant') && !R.unlockedUnits(3).includes('sapper'));
  assert.ok(R.unlockedUnits(5).includes('sapper'));
});

test('fixDeck luôn trả đúng 4 quân khác nhau, đã mở, theo thứ tự chuẩn', () => {
  const ok = (d) => d.length === R.DECK_SIZE && new Set(d).size === d.length;
  assert.deepStrictEqual(R.fixDeck(null, 1), R.DEFAULT_DECK);
  assert.deepStrictEqual(R.fixDeck(['giant', 'sapper', 'knight'], 1), R.DEFAULT_DECK);           // chưa mở ⇒ bỏ
  const d = R.fixDeck(['giant', 'giant', 'archer', 'bogus'], 5);
  assert.ok(ok(d) && d.includes('giant') && d.includes('archer'), d.join());
  assert.deepStrictEqual(R.fixDeck(['sapper', 'giant', 'archer', 'knight', 'rusher'], 9), ['knight', 'archer', 'giant', 'sapper']);
  assert.ok(ok(R.fixDeck('rác', 20)));
});

test('đạn pháo: mở theo màn, sai thì về đạn tròn; dmg mọi loại ≥ máu gạch thường (2)', () => {
  assert.strictEqual(R.fixAmmo('scatter', 3), 'ball');
  assert.strictEqual(R.fixAmmo('scatter', 4), 'scatter');
  assert.strictEqual(R.fixAmmo('bomb', 7), 'bomb');
  assert.strictEqual(R.fixAmmo('laser', 20), 'ball');
  for (const id of R.AMMO_ORDER) assert.ok(R.AMMO[id].dmg >= 2 && R.AMMO[id].cd > 0 && R.AMMO[id].n >= 1, id);
});

test('skin thưởng mở theo màn; skin bán vẫn cần entitlement', () => {
  assert.deepStrictEqual(R.ownedSkins([], 8), ['default']);
  assert.deepStrictEqual(R.ownedSkins([], 9), ['default', 'sandstone']);
  assert.deepStrictEqual(R.ownedSkins(['castle.skin.ice'], 20), ['default', 'ice', 'sandstone', 'obsidian']);
});

test('unlocksAt báo đúng thứ mới mở khi lên màn', () => {
  const kinds = (to) => R.unlocksAt(to).map((u) => u.kind + ':' + u.id).sort();
  assert.deepStrictEqual(kinds(3), ['unit:giant']);
  assert.deepStrictEqual(kinds(5), ['arena:desert', 'unit:sapper']);
  assert.deepStrictEqual(kinds(9), ['arena:snow', 'skin:sandstone']);
  assert.deepStrictEqual(kinds(2), []);
  assert.deepStrictEqual(R.unlocksAt(1), []);
});

test('sửa lâu đài: lấp cột thiếu nhiều nhất trước, không vượt chiều cao gốc', () => {
  const cols = [{ have: 4, max: 4 }, { have: 2, max: 6 }, { have: 7, max: 8 }];
  assert.deepStrictEqual(R.repairPlan(cols, 3), [1, 1, 1]);
  assert.deepStrictEqual(R.repairPlan([{ have: 5, max: 6 }, { have: 7, max: 8 }], 3), [0, 1]);
  assert.deepStrictEqual(R.repairPlan([{ have: 4, max: 4 }], 3), []);
});

test('khinh khí cầu: quà nằm trong bảng, không phụ thuộc thứ tự gọi', () => {
  assert.strictEqual(R.pickLoot(() => 0), 'big');
  assert.strictEqual(R.pickLoot(() => 0.999), 'repair');
  for (let i = 0; i < 50; i++) assert.ok(R.LOOT.includes(R.pickLoot()));
});

test('AI không ra quân khắc chế nằm ngoài đội hình của nó', () => {
  const costs = { rusher: 2, knight: 2, archer: 3, bomber: 4, giant: 5, sapper: 3 };
  // người chơi ra Kỵ binh ⇒ khắc chế là Kiếm sĩ; đội hình AI không có Kiếm sĩ ⇒ chọn trong đội hình
  for (let i = 0; i < 20; i++) {
    const p = R.aiPick(['archer', 'bomber', 'giant', 'sapper'], 10, 'rusher', 1, costs, Math.random);
    assert.ok(p.wait || ['archer', 'bomber', 'giant', 'sapper'].includes(p.pick), JSON.stringify(p));
  }
});

test('đạn lớn × bom có trần nổ; đạn thường không đổi', () => {
  assert.strictEqual(R.blastMult(1, false), 1);
  assert.strictEqual(R.blastMult(R.AMMO.bomb.blast, false), R.AMMO.bomb.blast);
  assert.strictEqual(R.blastMult(1, true), R.BIG_BLAST);
  assert.ok(R.blastMult(R.AMMO.bomb.blast, true) <= R.BIG_BLAST_CAP);
  assert.ok(R.blastMult(R.AMMO.bomb.blast, true) > R.blastMult(1, true), 'bom lớn vẫn to nhất');
  assert.ok(R.blastMult(R.AMMO.scatter.blast, true) < R.blastMult(1, true));
});

test('nhãn MỚI: chỉ đồ đã mở ngoài đồ khởi đầu, đã xem thì thôi', () => {
  assert.deepStrictEqual(R.unlockIds(1, []), []);                                   // người mới: không gì "mới"
  assert.deepStrictEqual(R.unlockIds(3, []), ['u:giant']);
  const lv20 = R.unlockIds(20, []);
  for (const id of ['u:giant', 'u:sapper', 'a:scatter', 'a:bomb']) assert.ok(lv20.includes(id), id);
  assert.ok(!lv20.some((id) => id === 'u:rusher' || id === 'a:ball' || id === 's:default'), lv20.join());
  assert.ok(lv20.filter((id) => id.startsWith('s:')).length >= 2, 'skin mở theo màn: ' + lv20.join());
  assert.deepStrictEqual(R.unseenIds(5, [], ['u:giant']), R.unlockIds(5, []).filter((id) => id !== 'u:giant'));
  assert.deepStrictEqual(R.unseenIds(20, [], lv20), []);
  assert.deepStrictEqual(R.unseenIds(3, [], 'hỏng'), ['u:giant']);                  // dữ liệu lưu hỏng không làm vỡ
});
