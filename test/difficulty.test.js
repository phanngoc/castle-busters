'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../rules.js');
const { measure } = require('./difficulty.js');

test('phong độ: thắng đậm +1, thắng sát nút giữ, thua −1, có trần/sàn', () => {
  assert.strictEqual(R.nextForm(0, 'win', 0.9), 1);
  assert.strictEqual(R.nextForm(0, 'win', 0.3), 0);
  assert.strictEqual(R.nextForm(-2, 'win', 0.1), -1);
  assert.strictEqual(R.nextForm(0, 'lose', 0), -1);
  assert.strictEqual(R.nextForm(3, 'lose', 0), 0);
  assert.strictEqual(R.nextForm(3, 'win', 1), R.DIFF.formMax);
  assert.strictEqual(R.nextForm(-9, 'lose', 0), R.DIFF.formMin);
  assert.strictEqual(R.nextForm('hỏng', 'win', 0.1), 0);
});

test('răng cưa: trùm khó hơn màn liền trước và màn liền sau', () => {
  for (const lv of [4, 8, 12, 16]) {
    assert.ok(R.isBoss(lv));
    assert.ok(R.campaignSkill(lv, 0) > R.campaignSkill(lv - 1, 0));
    assert.ok(R.campaignSkill(lv, 0) > R.campaignSkill(lv + 1, 0));
  }
  assert.ok(R.isBoss(20));
});

test('AI không bao giờ bắn nhanh hơn hồi đại bác của người chơi', () => {
  for (let k = 0; k <= 1.25; k += 0.05) {
    const t = R.aiTuning(k);
    assert.ok(t.fire[0] > R.AMMO.ball.cd && t.fire[1] >= t.fire[0] && t.deploy[1] >= t.deploy[0], 'k=' + k);
  }
});

test('AI để dành năng lượng cho quân đã chọn thay vì xả quân rẻ', () => {
  const costs = { knight: 2, giant: 5 };
  assert.deepStrictEqual(R.aiPick(['knight', 'giant'], 2, null, 1, costs, () => 0.9, 1), { wait: true, want: 'giant' });
  assert.deepStrictEqual(R.aiPick(['knight', 'giant'], 5, null, 1, costs, () => 0.9, 1), { pick: 'giant' });
});

// Trận giả lập có seed cố định ⇒ kết quả lặp lại được. Ngưỡng rộng hơn nhiễu mẫu (N=60).
test('tỉ lệ thắng của người chơi trung bình nằm trong dải mục tiêu', async () => {
  const r = await measure({ n: 60, levels: [1, 10, 20], bots: ['newbie', 'average'] });
  const w = (b, l) => r.find((x) => x.bot === b && x.level === l).win;
  assert.ok(w('newbie', 1) >= 0.5, 'người mới màn 1: ' + w('newbie', 1));
  assert.ok(w('average', 1) >= 0.9, 'màn 1: ' + w('average', 1));
  assert.ok(w('average', 10) >= 0.55 && w('average', 10) <= 0.92, 'màn 10: ' + w('average', 10));
  assert.ok(w('average', 20) >= 0.12 && w('average', 20) <= 0.5, 'màn 20: ' + w('average', 20));
});
