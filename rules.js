/* rules.js — luật thuần của Castle Busters (không DOM), dùng chung cho game.js
   (script tag → window.CastleRules) và test (require). BRAINSTORM #1, 04/11/2026. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CastleRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var R = {
    ROUND: 60, ENERGY_MAX: 10, ENERGY_REGEN: 1.05, START_ENERGY: 4,
    FINAL_SECS: 15, FINAL_MULT: 2,          // 15s cuối: năng lượng x2
    OT_SECS: 20, OT_MULT: 3,                // hiệp phụ 20s, năng lượng x3
    NEAR_TIE_BRICKS: 1,                     // chênh <= 1 viên lúc hết giờ ⇒ hiệp phụ
    WIN_BONUS: 300, KO_PER_SEC: 10, LOSS_DAILY_FACTOR: 0.5
  };

  // Năng lượng/giây — AI và người chơi dùng CÙNG hàm (không còn +25% cho AI).
  R.energyRate = function (timeLeft, overtime) {
    if (overtime) return R.ENERGY_REGEN * R.OT_MULT;
    return timeLeft <= R.FINAL_SECS ? R.ENERGY_REGEN * R.FINAL_MULT : R.ENERGY_REGEN;
  };

  // Hết 60s: 'win' | 'lose' | 'overtime'. bricksL/R = số gạch còn lại.
  R.resolveTimeUp = function (bricksL, bricksR) {
    if (Math.abs(bricksL - bricksR) <= R.NEAR_TIE_BRICKS) return 'overtime';
    return bricksL > bricksR ? 'win' : 'lose';
  };

  // Trong hiệp phụ, mỗi frame. o = { lostL, lostR (gạch mất từ đầu hiệp phụ),
  // bricksL, bricksR, hpSumL, hpSumR (tổng máu gạch còn lại), timeLeft }.
  // Mất gạch trước là thua; hết giờ: ít gạch hơn thua, rồi ít máu gạch hơn thua,
  // bằng hết thì người chơi (bên thủ nhà) thắng — không còn hòa.
  R.resolveOvertime = function (o) {
    if (o.lostL > 0 || o.lostR > 0) {
      if (o.lostL !== o.lostR) return o.lostL > o.lostR ? 'lose' : 'win';
      // cùng frame mất bằng nhau: rơi xuống so tiếp như hết giờ
      if (o.timeLeft > 0) return null;
    }
    if (o.timeLeft > 0) return null;
    if (o.bricksL !== o.bricksR) return o.bricksL > o.bricksR ? 'win' : 'lose';
    if (o.hpSumL !== o.hpSumR) return o.hpSumL > o.hpSumR ? 'win' : 'lose';
    return 'win';
  };

  // Điểm cuối trận. ko = lâu đài địch về 0 trước khi hết giờ.
  R.finalScore = function (base, result, timeLeft, ko) {
    var s = base;
    if (result === 'win') {
      s += R.WIN_BONUS;
      if (ko) s += R.KO_PER_SEC * Math.ceil(Math.max(0, timeLeft));
    }
    return s;
  };
  // Bảng daily: thua chỉ tính một nửa. Bảng alltime giữ nguyên điểm.
  R.dailyScore = function (score, result) {
    return result === 'lose' ? Math.floor(score * R.LOSS_DAILY_FACTOR) : score;
  };

  // Độ khó nền trơn 1→20 (trước đây kẹp ở màn 10 ⇒ 10–20 như nhau).
  R.skill = function (level) { return Math.min(1, Math.max(0, (level - 1) / 19)); };

  // ---- Độ khó v2 (31/12/2026) — đo bằng test/difficulty.js ----
  // AI khó hơn nhờ CHƠI GIỎI hơn (bắn đều tay, ngắm chuẩn, ra quân sát năng lượng); không thêm
  // năng lượng, không thêm máu, và không bao giờ bắn nhanh hơn hồi đại bác của người chơi (0.9s).
  // Nhịp răng cưa: màn cuối mỗi đấu trường là màn TRÙM, màn đầu vùng mới chùng xuống một nhịp.
  R.DIFF = { base: 0.12, top: 1.0, curve: 0.7, boss: 0.10, rest: 0.04, formStep: 0.07, formMin: -4, formMax: 3, bigWin: 0.7 };
  // Đấu Chuẩn: AI như nhau cho MỌI người chơi (không theo màn, không theo phong độ) để điểm bảng so được.
  R.STANDARD_AI = { skill: 0.85, deck: ['knight', 'archer', 'bomber', 'giant', 'sapper'] };
  R.isBoss = function (level) { return level === R.arenaFor(level).to; };
  // Phong độ (form): thắng áp đảo ⇒ địch mạnh lên một nấc; thua ⇒ nhẹ tay một nấc.
  R.nextForm = function (form, result, hpL) {
    var D = R.DIFF, f = Math.max(D.formMin, Math.min(D.formMax, Math.round(Number(form) || 0)));
    if (result === 'win') return f < 0 || hpL >= D.bigWin ? Math.min(D.formMax, f + 1) : f;
    return f > 0 ? 0 : Math.max(D.formMin, f - 1);       // đang bị đẩy cao mà thua: về mức chuẩn ngay
  };
  R.campaignSkill = function (level, form) {
    var D = R.DIFF, a = R.arenaFor(level), k = D.base + (D.top - D.base) * Math.pow(R.skill(level), D.curve);
    if (level === a.to) k += D.boss; else if (level === a.from && level > 1) k -= D.rest;
    return Math.max(0, Math.min(1.25, k + (Number(form) || 0) * D.formStep));
  };
  // Tay nghề → thông số AI. k ≤ 1 trùng công thức cũ; k > 1 (trùm, phong độ cao) nhích tiếp tới sàn.
  R.aiTuning = function (k) {
    function at(v, slope, floor) { return Math.max(floor, v - slope * k); }
    return {
      deploy: [at(4.2, 3.2, 0.7), at(6.0, 4.4, 1.1)],
      fire: [at(4.5, 3.5, 0.95), at(6.5, 5.2, 1.1)],    // sàn 0.95 > hồi đạn tròn 0.9
      scatter: at(2.4, 2.15, 0.2),                      // × bề rộng gạch
      plan: Math.max(0, Math.min(1, k * 1.1 - 0.1)),    // tỉ lệ biết để dành cho quân mạnh
      outpost: at(0.4, 0.25, 0.1)                       // tỉ lệ phí đạn vào tiền đồn
    };
  };

  // Khắc chế: lính của người chơi → lính AI nên ra.
  R.COUNTER = { rusher: 'knight', knight: 'archer', archer: 'rusher', bomber: 'rusher', giant: 'archer' };

  // AI chọn lính. threat = loại lính người chơi gần lâu đài AI nhất (hoặc null).
  // Xác suất khắc chế tăng theo skill; còn lại chọn ngẫu nhiên trong số đủ tiền.
  // Trả về { pick } hoặc { wait: true } (để dành năng lượng cho lính khắc chế).
  // plan = xác suất chọn quân TRƯỚC rồi mới để dành năng lượng (trả { wait, want }), thay vì
  // vớ quân nào đang đủ tiền — kiểu cũ làm AI xả quân rẻ, gần như không bao giờ ra Khổng lồ.
  R.aiPick = function (opts, energy, threat, skill, costs, rnd, plan) {
    rnd = rnd || Math.random;
    var counter = threat ? R.COUNTER[threat] : null;
    if (counter && opts.indexOf(counter) < 0) counter = null;   // đội hình AI không có quân khắc chế
    if (counter && rnd() < 0.25 + 0.7 * skill) {
      if (costs[counter] <= energy) return { pick: counter };
      if (rnd() < skill) return plan ? { wait: true, want: counter } : { wait: true };
    }
    if (plan && opts.length && rnd() < plan) {
      var w = opts[Math.floor(rnd() * opts.length)];
      return costs[w] <= energy ? { pick: w } : { wait: true, want: w };
    }
    var aff = opts.filter(function (k) { return costs[k] <= energy; });
    if (!aff.length) return { wait: true };
    return { pick: aff[Math.floor(rnd() * aff.length)] };
  };

  // ---- Tiến trình (design §2.2–§2.3; CONTRACT.md) ----
  R.UNIT_LVL_MIN = 1; R.UNIT_LVL_MAX = 9; R.STANDARD_LVL = 5;
  R.UNITS = ['rusher', 'knight', 'archer', 'bomber', 'giant'];
  function lvlClamp(l) { l = Math.floor(Number(l) || 1); return l < 1 ? 1 : l > 9 ? 9 : l; }
  R.unitLevel = lvlClamp;
  // Hệ số máu & sát thương. Chi phí/tốc độ KHÔNG đổi.
  R.statMult = function (lvl) { return Math.round((1 + 0.04 * (lvlClamp(lvl) - 1)) * 10000) / 10000; };
  // Chỉ số hiệu dụng của 1 quân ở cấp lvl: chỉ hp & dmg nhân hệ số.
  R.scaleUnit = function (base, lvl) {
    var m = R.statMult(lvl), o = {};
    for (var k in base) o[k] = base[k];
    o.hp = base.hp * m; o.dmg = base.dmg * m; o.lvl = lvlClamp(lvl);
    return o;
  };
  // AI màn chiến dịch m dùng quân cấp min(9, 1 + floor((m-1)/2.5)).
  R.aiUnitLevel = function (stage) { return Math.min(9, 1 + Math.floor((Math.max(1, stage | 0) - 1) / 2.5)); };
  // Bảng cấp quân cho 1 trận. mode 'standard' ⇒ MỌI quân cả 2 bên = 5, bỏ qua cấp sở hữu.
  R.matchLevels = function (mode, owned, stage) {
    var L = {}, E = {};
    R.UNITS.forEach(function (u) {
      if (mode === 'standard') { L[u] = R.STANDARD_LVL; E[u] = R.STANDARD_LVL; }
      else { L[u] = lvlClamp(owned && owned[u]); E[u] = R.aiUnitLevel(stage); }
    });
    return { L: L, R: E };
  };
  // Bảng xếp hạng theo mode: standard chỉ nộp vào 'standard'; chiến dịch giữ daily/alltime.
  R.boardsFor = function (mode) { return mode === 'standard' ? ['standard'] : ['alltime', 'daily']; };
  // Chi phí nâng cấp lên cấp `to` (2..9) — §2.3, chỉ để HIỂN THỊ; server quyết.
  R.UPGRADE = { 2: [2, 50, 4], 3: [4, 150, 10], 4: [10, 400, 25], 5: [20, 1000, 50], 6: [50, 2000, 100], 7: [100, 4000, 200], 8: [200, 8000, 400], 9: [400, 15000, 600] };
  R.upgradeCost = function (to) { var c = R.UPGRADE[to]; return c ? { cards: c[0], gold: c[1], xp: c[2] } : null; };
  R.xpToNext = function (n) { return 100 + 40 * n; };

  // ---- Hình lâu đài + skin (chỉ đổi MÀU, không đổi số gạch/hitbox) ----
  R.CASTLE_HEIGHTS = [4, 6, 8, 6, 4];
  R.SKINS = {
    default:  { name: 'Đá Xám', sku: null, L: [120, 150, 200], R: [200, 130, 120], mortar: 'rgba(255,255,255,.10)', pattern: 'plain' },
    ice:      { name: 'Gạch Băng', sku: 'castle.skin.ice', L: [150, 215, 245], R: [150, 215, 245], mortar: 'rgba(255,255,255,.35)', pattern: 'ice' },
    redstone: { name: 'Đá Đỏ', sku: 'castle.skin.redstone', L: [178, 58, 48], R: [178, 58, 48], mortar: 'rgba(255,200,150,.18)', pattern: 'redstone' },
    bamboo:   { name: 'Tre Làng', sku: 'castle.skin.bamboo', L: [150, 180, 70], R: [150, 180, 70], mortar: 'rgba(60,80,20,.35)', pattern: 'bamboo' },
    // skin thưởng khi vượt đấu trường (không bán): mở theo màn chiến dịch đã tới
    sandstone: { name: 'Sa Thạch', sku: null, unlockLevel: 9, L: [230, 184, 114], R: [230, 184, 114], mortar: 'rgba(120,70,40,.3)', pattern: 'sand' },
    obsidian:  { name: 'Hắc Thạch', sku: null, unlockLevel: 20, L: [82, 75, 108], R: [82, 75, 108], mortar: 'rgba(20,16,30,.4)', pattern: 'obsidian' }
  };
  R.skinFor = function (id) { return R.SKINS[id] || R.SKINS.default; };
  // Skin dùng được: default + skin có entitlement (sku) + skin thưởng đã tới màn mở khoá.
  R.ownedSkins = function (entitlements, level) {
    var e = entitlements || [], lv = Number(level) || 0;
    return Object.keys(R.SKINS).filter(function (id) {
      var s = R.SKINS[id];
      if (s.unlockLevel) return lv >= s.unlockLevel;
      return !s.sku || e.indexOf(s.sku) >= 0;
    });
  };

  // ---- Đấu trường (04/12/2026): mỗi 4 màn một vùng đất — chất liệu lâu đài địch, phông nền,
  // đội hình AI. Chỉ đổi NHÌN + bộ quân AI; số gạch/hitbox giữ nguyên. Online luôn 'meadow'.
  // Độ khó theo màn đo bằng test/difficulty.js (README mục Độ khó). Bộ 4 quân có Khổng lồ + Kiếm sĩ mạnh hơn bộ 5 quân rẻ (AI chọn ngẫu nhiên ⇒ spam quân yếu).
  R.ARENAS = [
    { id: 'meadow',  name: 'Đồng Cỏ',     from: 1,  to: 4,  theme: 'default',   ai: ['rusher', 'knight', 'archer', 'bomber'] },
    { id: 'desert',  name: 'Sa Mạc Đỏ',   from: 5,  to: 8,  theme: 'sandstone', ai: ['knight', 'archer', 'bomber', 'giant'] },
    { id: 'snow',    name: 'Băng Nguyên', from: 9,  to: 12, theme: 'ice',       ai: ['knight', 'archer', 'giant', 'sapper'] },
    { id: 'bamboo',  name: 'Rừng Tre',    from: 13, to: 16, theme: 'bamboo',    ai: ['rusher', 'knight', 'giant', 'sapper'] },
    { id: 'volcano', name: 'Núi Lửa',     from: 17, to: 20, theme: 'obsidian',  ai: ['knight', 'bomber', 'giant', 'sapper'] }
  ];
  R.arenaFor = function (level) {
    var lv = Math.max(1, Math.min(20, Number(level) || 1));
    for (var i = 0; i < R.ARENAS.length; i++) if (lv <= R.ARENAS[i].to) return R.ARENAS[i];
    return R.ARENAS[R.ARENAS.length - 1];
  };
  // Đội hình AI theo màn: người chơi mở Khổng lồ ở màn 3 thì địch cũng có từ màn 3, nếu không
  // màn 3–4 dễ hơn hẳn màn 2 (bot mới chơi: 45% → 97%).
  R.aiDeck = function (level) {
    var a = R.arenaFor(level);
    return a.id === 'meadow' && level >= R.UNIT_UNLOCK.giant ? ['knight', 'archer', 'bomber', 'giant'] : a.ai.slice();
  };
  R.arenaIndex = function (level) { return R.ARENAS.indexOf(R.arenaFor(level)); };

  // ---- Trang bị (04/12/2026): mang 4 trong 6 loại quân + 1 loại đạn pháo vào trận ----
  // Quân và đạn mở khoá theo màn chiến dịch đã tới. Chỉ áp cho đấu máy (chiến dịch + Chuẩn);
  // Online vẫn 5 quân cổ điển + đạn tròn (server sim.js không biết trang bị).
  R.DECK_SIZE = 4;
  R.ALL_UNITS = ['rusher', 'knight', 'archer', 'bomber', 'giant', 'sapper'];
  R.UNIT_UNLOCK = { rusher: 1, knight: 1, archer: 1, bomber: 1, giant: 3, sapper: 5 };
  R.DEFAULT_DECK = ['rusher', 'knight', 'archer', 'bomber'];
  R.unlockedUnits = function (level) {
    var lv = Number(level) || 1;
    return R.ALL_UNITS.filter(function (u) { return lv >= R.UNIT_UNLOCK[u]; });
  };
  // Vá đội hình: bỏ quân lạ / chưa mở / trùng, cắt còn DECK_SIZE, thiếu thì bù quân mặc định
  // rồi quân đã mở khác. Luôn trả đúng DECK_SIZE quân khác nhau, theo thứ tự ALL_UNITS.
  R.fixDeck = function (deck, level) {
    var open = R.unlockedUnits(level), out = [];
    (Array.isArray(deck) ? deck : []).forEach(function (u) { if (open.indexOf(u) >= 0 && out.indexOf(u) < 0 && out.length < R.DECK_SIZE) out.push(u); });
    R.DEFAULT_DECK.concat(open).forEach(function (u) { if (out.length < R.DECK_SIZE && open.indexOf(u) >= 0 && out.indexOf(u) < 0) out.push(u); });
    return R.ALL_UNITS.filter(function (u) { return out.indexOf(u) >= 0; });
  };
  // Đạn pháo. dmg ≥ BRICK_HP (2) với mọi loại ⇒ viên nào chạm cũng vỡ gạch thường (README).
  // size = cỡ viên đạn, blast = hệ số bán kính nổ, unitDmg = sát thương lính mặt đất trong vùng nổ.
  R.AMMO = {
    ball:    { name: 'Đạn tròn', ic: '⚫', unlock: 1, cd: 0.9,  n: 1, dmg: 3, size: 1,    blast: 1,    spread: 0,    unitDmg: 0, desc: 'Cân bằng · hồi nhanh' },
    // cân bằng 04/12 (bot 30 trận/biến thể, màn 12 + 16): ba loại ngang nhau trong nhiễu ±4 trận ⇒ là lựa chọn, không phải nâng cấp
    scatter: { name: 'Đạn chùm', ic: '🟠', unlock: 4, cd: 1.4,  n: 3, dmg: 2, size: 0.62, blast: 0.55, spread: 0.11, unitDmg: 1, desc: '3 viên toả rộng · hạ lính gác, sập hầm' },
    bomb:    { name: 'Bom phá',  ic: '💥', unlock: 7, cd: 1.7,  n: 1, dmg: 3, size: 1.3,  blast: 1.45, spread: 0,    unitDmg: 5, desc: 'Nổ lan rộng · trúng cả lính · hồi lâu' }
  };
  R.AMMO_ORDER = ['ball', 'scatter', 'bomb'];
  R.fixAmmo = function (id, level) { var a = R.AMMO[id]; return a && (Number(level) || 1) >= a.unlock ? id : 'ball'; };
  // Đồ đã mở (ngoài đồ khởi đầu) dưới dạng id 'u:giant' / 'a:bomb' / 's:sandstone' — để gắn
  // nhãn MỚI cho thứ người chơi chưa xem trong Trang bị (người chơi cũ đã qua màn 3/5 từ trước
  // khi có Trang bị sẽ không thấy màn chúc mừng mở khoá, 05/12/2026).
  R.unlockIds = function (level, entitlements) {
    var lv = Number(level) || 1, out = [];
    R.unlockedUnits(lv).forEach(function (u) { if (R.DEFAULT_DECK.indexOf(u) < 0) out.push('u:' + u); });
    R.AMMO_ORDER.forEach(function (a) { if (a !== 'ball' && lv >= R.AMMO[a].unlock) out.push('a:' + a); });
    R.ownedSkins(entitlements, lv).forEach(function (s) { if (s !== 'default') out.push('s:' + s); });
    return out;
  };
  R.unseenIds = function (level, entitlements, seen) {
    var s = Array.isArray(seen) ? seen : [];
    return R.unlockIds(level, entitlements).filter(function (id) { return s.indexOf(id) < 0; });
  };
  // Thứ vừa mở khoá khi lên màn `to` (để chúc mừng ở màn kết).
  R.unlocksAt = function (to) {
    var out = [];
    if (!(to > 1)) return out;                    // màn 1 = đồ khởi đầu, không phải "mở khoá"
    R.ALL_UNITS.forEach(function (u) { if (R.UNIT_UNLOCK[u] === to) out.push({ kind: 'unit', id: u }); });
    R.AMMO_ORDER.forEach(function (a) { if (R.AMMO[a].unlock === to) out.push({ kind: 'ammo', id: a }); });
    Object.keys(R.SKINS).forEach(function (s) { if (R.SKINS[s].unlockLevel === to) out.push({ kind: 'skin', id: s }); });
    R.ARENAS.forEach(function (a) { if (a.from === to && to > 1) out.push({ kind: 'arena', id: a.id }); });
    return out;
  };

  // ---- Khinh khí cầu tiếp tế (04/12/2026): bay ngang trời, bên nào bắn trúng được quà ----
  // Không xuất hiện trong hiệp phụ (giữ luật "mất gạch trước là thua" sạch).
  R.BALLOON = { first: 11, every: 16, speed: 30, r: 13, minY: 0.2, maxY: 0.42 };
  R.LOOT = ['big', 'energy', 'repair'];
  R.BIG_SHOTS = 3; R.BIG_BLAST = 1.6;
  // Đạn lớn cộng dồn với bom phải có trần: 1.45 × 1.6 = 2.32 phá ~23/28 gạch một phát (review PR #8).
  R.BIG_BLAST_CAP = 1.75;
  R.blastMult = function (blast, big) { return big ? Math.min(blast * R.BIG_BLAST, R.BIG_BLAST_CAP) : blast; }; R.LOOT_ENERGY = 4; R.LOOT_REPAIR = 3;
  R.pickLoot = function (rnd) { return R.LOOT[Math.floor((rnd || Math.random)() * R.LOOT.length) % R.LOOT.length]; };
  // Sửa lâu đài: thêm tối đa n viên vào các cột thiếu nhiều nhất (không vượt chiều cao gốc).
  // cols = [{ have, max }]. Trả mảng chỉ số cột được thêm (theo thứ tự thêm).
  R.repairPlan = function (cols, n) {
    var have = cols.map(function (c) { return c.have; }), out = [];
    for (var k = 0; k < n; k++) {
      var best = -1, gap = 0;
      for (var i = 0; i < cols.length; i++) { var g = cols[i].max - have[i]; if (g > gap) { gap = g; best = i; } }
      if (best < 0) break;
      have[best]++; out.push(best);
    }
    return out;
  };
  // Lâu đài thuần (không DOM) — skin chỉ gắn nhãn, KHÔNG tham gia số gạch.
  R.castleSpec = function (skinId, brickHp) {
    var cols = R.CASTLE_HEIGHTS.map(function (h) { return { bricks: h, hp: brickHp || 2 }; });
    return { skin: R.SKINS[skinId] ? skinId : 'default', cols: cols, total: R.CASTLE_HEIGHTS.reduce(function (a, b) { return a + b; }, 0) };
  };
  // ---- Chiến trường hầm (04/12/2026) — CHỈ chế độ đấu máy; online (sim.js) vẫn luật cổ điển ----
  // Đặc công: đào hầm dưới đất (lính/tên/lính gác không với tới), luồn qua tiền đồn tới
  // dưới chân cột trước của lâu đài địch, gài bộc phá. Khắc chế: bắn đạn xuống đất ngay
  // trên đầu nó ⇒ sập hầm. blastR tính theo bề rộng viên gạch.
  R.SAPPER = { cost: 3, hp: 6, speed: 46, digT: 0.55, plantT: 0.9, blastDmg: 4, blastR: 1.35, caveR: 34, caveDmg: 8 };
  R.TUNNEL_LANES = 2;
  // Lính gác: cung thủ đứng trên tháp (cột 1 và 3 của lâu đài + đỉnh tiền đồn), tự bắn.
  // Cột còn < minBricks viên thì không lên gác lại được.
  R.GUARD = { hp: 8, dmg: 1, atkCd: 1.6, range: 180, respawn: 12, minBricks: 2, cols: [1, 3] };
  // Tiền đồn: tháp nhỏ chắn trước lâu đài. Gạch cứng hơn (CANNON_DMG 3 vẫn ≥ brickHp).
  // KHÔNG tính vào HP thắng/thua — chỉ là lá chắn + chòi gác.
  R.OUTPOST = { heights: [6], brickHp: 3, gap: 0.45 };
  R.CAVE_PTS = 40; R.GUARD_KILL_PTS = 50;

  // Lính gác chọn mục tiêu. Ưu tiên giữ nhà: lính địch trên mặt đất gần nhất trong tầm;
  // không có thì lính gác địch gần nhất trong tầm (hai bên bắn nhau qua sân).
  // Lính dưới hầm (ug) không ai nhìn thấy. Trả về { kind: 'unit'|'guard', t } hoặc null.
  R.guardTarget = function (side, gx, gy, range, units, guards) {
    var best = null, bd = 1e9, i, d;
    for (i = 0; i < units.length; i++) {
      var u = units[i];
      if (u.side === side || u.hp <= 0 || u.ug) continue;
      d = Math.abs(u.x - gx);
      if (d <= range && d < bd) { bd = d; best = u; }
    }
    if (best) return { kind: 'unit', t: best };
    for (i = 0; i < guards.length; i++) {
      var g = guards[i];
      if (g.side === side || !g.alive) continue;
      d = Math.sqrt((g.x - gx) * (g.x - gx) + (g.y - gy) * (g.y - gy));
      if (d <= range && d < bd) { bd = d; best = g; }
    }
    return best ? { kind: 'guard', t: best } : null;
  };
  // Đạn rơi xuống đất tại x: những đặc công của bên `victim` đang dưới hầm trong bán kính r.
  R.caveHits = function (x, victim, units, r) {
    return units.filter(function (u) { return u.side === victim && u.ug && u.hp > 0 && Math.abs(u.x - x) <= r; });
  };
  R.tunnelLane = function (n) { return ((n | 0) % R.TUNNEL_LANES + R.TUNNEL_LANES) % R.TUNNEL_LANES; };

  R.SHOP_LABEL = { cosmetic: '🎨 Trang trí', boost: '⏩ Tăng tốc', 'cosmetic+boost': '🎨 + ⏩' };
  R.shopLabel = function (kind) { return R.SHOP_LABEL[kind] || kind; };
  return R;
});
