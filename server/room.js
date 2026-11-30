/* TỰ SINH bởi server/build-room.js — đừng sửa tay. */
var CastleRules = (function () { var module = { exports: {} }; var self = undefined;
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

  // Độ khó trơn 1→20 (trước đây kẹp ở màn 10 ⇒ 10–20 như nhau).
  R.skill = function (level) { return Math.min(1, Math.max(0, (level - 1) / 19)); };

  // Khắc chế: lính của người chơi → lính AI nên ra.
  R.COUNTER = { rusher: 'knight', knight: 'archer', archer: 'rusher', bomber: 'rusher', giant: 'archer' };

  // AI chọn lính. threat = loại lính người chơi gần lâu đài AI nhất (hoặc null).
  // Xác suất khắc chế tăng theo skill; còn lại chọn ngẫu nhiên trong số đủ tiền.
  // Trả về { pick } hoặc { wait: true } (để dành năng lượng cho lính khắc chế).
  R.aiPick = function (opts, energy, threat, skill, costs, rnd) {
    rnd = rnd || Math.random;
    var counter = threat ? R.COUNTER[threat] : null;
    if (counter && rnd() < 0.25 + 0.7 * skill) {
      if (costs[counter] <= energy) return { pick: counter };
      if (rnd() < skill) return { wait: true };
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
    bamboo:   { name: 'Tre Làng', sku: 'castle.skin.bamboo', L: [150, 180, 70], R: [150, 180, 70], mortar: 'rgba(60,80,20,.35)', pattern: 'bamboo' }
  };
  R.skinFor = function (id) { return R.SKINS[id] || R.SKINS.default; };
  // Skin dùng được: default + skin có entitlement (sku).
  R.ownedSkins = function (entitlements) {
    var e = entitlements || [];
    return Object.keys(R.SKINS).filter(function (id) { var s = R.SKINS[id]; return !s.sku || e.indexOf(s.sku) >= 0; });
  };
  // Lâu đài thuần (không DOM) — skin chỉ gắn nhãn, KHÔNG tham gia số gạch.
  R.castleSpec = function (skinId, brickHp) {
    var cols = R.CASTLE_HEIGHTS.map(function (h) { return { bricks: h, hp: brickHp || 2 }; });
    return { skin: R.SKINS[skinId] ? skinId : 'default', cols: cols, total: R.CASTLE_HEIGHTS.reduce(function (a, b) { return a + b; }, 0) };
  };
  R.SHOP_LABEL = { cosmetic: '🎨 Trang trí', boost: '⏩ Tăng tốc', 'cosmetic+boost': '🎨 + ⏩' };
  R.shopLabel = function (kind) { return R.SHOP_LABEL[kind] || kind; };
  return R;
});

return module.exports; })();
var CastleSim = (function () { var module = { exports: {} }; var self = undefined;
/* sim.js — mô phỏng trận PvP của Castle Busters, KHÔNG DOM, chạy trên server
   (room module, 30Hz) và trong test. Thế giới có kích thước CỐ ĐỊNH để hai người
   chơi trên hai màn hình khác nhau thấy cùng một trận; client tự co giãn + lật.

   Hai bên đối xứng hoàn toàn: 'L' và 'R'. Không có điểm/combo (đó là chuyện
   của chế độ đấu máy), chỉ có thắng/thua.

   Luật lấy từ game.js (chế độ đấu máy) — cùng hằng số, cùng công thức đạn
   vòng cung, cùng hành vi lính. Khác biệt có chủ ý:
   - gạch rơi tức thời (client tự vẽ cảnh rơi), không mô phỏng vy của gạch;
   - mọi quân hai bên ép cấp chuẩn (5) như Đấu Chuẩn — không pay-to-win;
   - hoà tuyệt đối ở hiệp phụ là HOÀ, không ưu tiên bên nào.

   Mọi thứ người xem cần biết mà không suy ra được từ state (gạch vỡ, đạn bắn,
   lính chết) được đẩy vào `events` để room module broadcast. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.CastleSim = factory;
})(typeof self !== 'undefined' ? self : this, function (RULES) {
  'use strict';

  var WORLD = { W: 400, H: 720 };
  WORLD.gy = WORLD.H - 144;                // = H - clamp(round(H*.2),140,210)
  WORLD.bw = 22;                           // = clamp(round(W*.055),16,30)
  WORLD.bh = 16;                           // = round(bw*.72)
  WORLD.margin = 12;                       // = max(10, W*.03)

  var GRAV = 1500, CANNON_CD = 0.9, CANNON_DMG = 3, BRICK_HP = 2;
  var UNIT_TYPES = {
    rusher: { cost: 2, hp: 6, dmg: 1, atkCd: 0.4, speed: 132, range: 20, kind: 'melee', r: 12 },
    knight: { cost: 2, hp: 12, dmg: 2, atkCd: 0.5, speed: 76, range: 20, kind: 'melee', r: 13 },
    archer: { cost: 3, hp: 8, dmg: 1, atkCd: 0.75, speed: 64, range: 150, kind: 'ranged', r: 12 },
    bomber: { cost: 4, hp: 8, dmg: 3, atkCd: 1.5, speed: 52, range: 250, kind: 'artillery', r: 14 },
    giant:  { cost: 5, hp: 42, dmg: 3, atkCd: 0.95, speed: 44, range: 24, kind: 'melee', r: 20 }
  };
  var MAX_UNITS_PER_SIDE = 24;             // chặn spam làm phồng state/CPU

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function other(s) { return s === 'L' ? 'R' : 'L'; }

  function buildCastle(side) {
    var W = WORLD.W, bw = WORLD.bw, m = WORLD.margin;
    var cols = RULES.CASTLE_HEIGHTS.map(function (h, i) {
      var hp = []; for (var k = 0; k < h; k++) hp.push(BRICK_HP);
      return { x: side === 'L' ? m + i * bw : W - m - bw - i * bw, hp: hp };
    });
    var total = RULES.CASTLE_HEIGHTS.reduce(function (a, b) { return a + b; }, 0);
    var n = cols.length;
    return {
      side: side, cols: cols, total: total,
      innerEdge: side === 'L' ? cols[n - 1].x + bw : cols[n - 1].x,
      cannon: { x: side === 'L' ? cols[0].x + bw : cols[0].x, y: WORLD.gy - 8 * WORLD.bh - 6 }
    };
  }

  function create(opts) {
    opts = opts || {};
    var lv = RULES.matchLevels('standard', null, 1);
    var s = {
      time: RULES.ROUND, overtime: false, finalRush: false, otStart: null, over: false, result: null,
      side: {
        L: { energy: RULES.START_ENERGY, cd: 0, castle: buildCastle('L'), lv: lv.L },
        R: { energy: RULES.START_ENERGY, cd: 0, castle: buildCastle('R'), lv: lv.R }
      },
      units: [], balls: [], arrows: [], nextId: 1,
      rnd: opts.rnd || Math.random,
      events: []
    };
    return s;
  }

  function ev(s, n, d) { s.events.push([n, d]); }
  function r1(v) { return Math.round(v * 10) / 10; }

  // ---- gạch ----
  function brickY(j) { return WORLD.gy - (j + 1) * WORLD.bh; }
  function bricks(c) { var n = 0; for (var i = 0; i < c.cols.length; i++) n += c.cols[i].hp.length; return n; }
  function hpSum(c) { var n = 0; for (var i = 0; i < c.cols.length; i++) for (var j = 0; j < c.cols[i].hp.length; j++) n += c.cols[i].hp[j]; return n; }
  function castleHP(c) { return bricks(c) / c.total; }

  function damageArea(s, c, hx, hy, dmg, radius) {
    var destroyed = 0, touched = 0, bw = WORLD.bw, bh = WORLD.bh;
    for (var i = 0; i < c.cols.length; i++) {
      var col = c.cols[i];
      for (var j = col.hp.length - 1; j >= 0; j--) {
        var dx = col.x + bw / 2 - hx, dy = brickY(j) + bh / 2 - hy;
        if (dx * dx + dy * dy <= radius * radius) {
          col.hp[j] -= dmg; touched++;
          if (col.hp[j] <= 0) { col.hp.splice(j, 1); destroyed++; ev(s, 'brk', { s: c.side, c: i, j: j }); }
        }
      }
    }
    return { destroyed: destroyed, touched: touched };
  }
  function damageColumnBase(s, c, ci, dmg) {
    var col = c.cols[ci];
    if (!col || !col.hp.length) return;
    col.hp[0] -= dmg;
    if (col.hp[0] <= 0) { col.hp.splice(0, 1); ev(s, 'brk', { s: c.side, c: ci, j: 0 }); }
  }
  // Cột còn gạch gần địch nhất. Cả hai lâu đài xếp cột từ NGOÀI vào TRONG
  // (chỉ số n-1 luôn sát giữa sân), nên hai bên dùng chung một vòng lặp.
  function frontColumn(c) {
    for (var j = c.cols.length - 1; j >= 0; j--) if (c.cols[j].hp.length) return j;
    return -1;
  }
  function frontX(c, fi) {
    if (fi < 0) return c.side === 'R' ? WORLD.W : 0;
    return c.side === 'R' ? c.cols[fi].x : c.cols[fi].x + WORLD.bw;
  }

  // ---- hành động của người chơi ----
  function deploy(s, side, type) {
    if (s.over) return false;
    if (!Object.prototype.hasOwnProperty.call(UNIT_TYPES, type)) return false;   // chặn '__proto__', 'toString'…
    var base = UNIT_TYPES[type], me = s.side[side === 'L' || side === 'R' ? side : ''];
    if (!base || !me) return false;
    if (me.energy < base.cost) return false;
    var n = 0; for (var i = 0; i < s.units.length; i++) if (s.units[i].side === side) n++;
    if (n >= MAX_UNITS_PER_SIDE) return false;
    me.energy -= base.cost;
    var t = RULES.scaleUnit(base, me.lv[type]);
    var x = side === 'L' ? me.castle.innerEdge + 8 : me.castle.innerEdge - 8;
    var u = { id: s.nextId++, side: side, type: type, t: t, x: x, y: WORLD.gy - t.r, hp: t.hp, hpMax: t.hp,
      dir: side === 'L' ? 1 : -1, cd: 0, atk: 0 };
    s.units.push(u);
    ev(s, 'dep', { id: u.id, s: side, k: type });
    return true;
  }

  // Ngắm vào nửa sân địch. (tx,ty) là toạ độ thế giới chưa lật.
  function fire(s, side, tx, ty) {
    if (s.over) return false;
    var me = s.side[side === 'L' || side === 'R' ? side : ''];
    if (!me || me.cd > 0) return false;
    if (typeof tx !== 'number' || typeof ty !== 'number' || !isFinite(tx) || !isFinite(ty)) return false;
    var W = WORLD.W;
    if (side === 'L' ? tx < W * 0.4 : tx > W * 0.6) return false;
    var src = me.castle.cannon;
    tx = clamp(tx, WORLD.bw, W - WORLD.bw); ty = clamp(ty, 10, WORLD.gy);
    var T = clamp(Math.abs(tx - src.x) / 360, 0.55, 1.5);
    var vx = (tx - src.x) / T, vy = (ty - src.y - 0.5 * GRAV * T * T) / T;
    var b = { id: s.nextId++, side: side, kind: 'cannon', x: src.x, y: src.y, vx: vx, vy: vy,
      r: Math.max(8, WORLD.bh * 0.5), dmg: CANNON_DMG, life: 4 };
    s.balls.push(b);
    me.cd = CANNON_CD;
    ev(s, 'shot', { id: b.id, s: side, k: 'cannon', x: r1(b.x), y: r1(b.y), vx: r1(vx), vy: r1(vy), r: b.r });
    return true;
  }

  function lobBomb(s, un, tx, ty) {
    var T = clamp(Math.abs(tx - un.x) / 300, 0.5, 1.3);
    var y0 = un.y - un.t.r;
    var vx = (tx - un.x) / T, vy = (ty - y0 - 0.5 * GRAV * T * T) / T;
    var b = { id: s.nextId++, side: un.side, kind: 'bomb', x: un.x, y: y0, vx: vx, vy: vy,
      r: Math.max(6, WORLD.bh * 0.38), dmg: un.t.dmg, life: 3 };
    s.balls.push(b);
    ev(s, 'shot', { id: b.id, s: un.side, k: 'bomb', x: r1(b.x), y: r1(b.y), vx: r1(vx), vy: r1(vy), r: b.r });
  }
  function shootArrow(s, un, tx, ty, atCastle) {
    var T = atCastle ? clamp(Math.abs(tx - un.x) / 300, 0.35, 1.1) : 0.5;
    var y0 = un.y - un.t.r, g = GRAV * 0.35;
    var vx = (tx - un.x) / T, vy = (ty - un.y - 0.5 * g * T * T) / T;
    var a = { id: s.nextId++, side: un.side, x: un.x, y: y0, vx: vx, vy: vy, dmg: un.t.dmg, life: atCastle ? 2 : 1.5, targetUnit: !atCastle };
    s.arrows.push(a);
    ev(s, 'arw', { id: a.id, s: un.side, x: r1(a.x), y: r1(a.y), vx: r1(vx), vy: r1(vy) });
  }

  // ---- một bước ----
  function step(s, dt) {
    if (s.over) return;
    var gy = WORLD.gy, W = WORLD.W, bw = WORLD.bw;
    s.time = Math.max(0, s.time - dt);
    var rate = RULES.energyRate(s.time, s.overtime);
    ['L', 'R'].forEach(function (k) {
      var p = s.side[k];
      p.energy = Math.min(RULES.ENERGY_MAX, p.energy + rate * dt);
      p.cd = Math.max(0, p.cd - dt);
    });
    if (!s.overtime && !s.finalRush && s.time <= RULES.FINAL_SECS) { s.finalRush = true; ev(s, 'rush', {}); }

    // đạn đại bác + bom
    for (var i = s.balls.length - 1; i >= 0; i--) {
      var ball = s.balls[i], steps = 3, sdt = dt / steps, gone = false;
      for (var k = 0; k < steps && !gone; k++) {
        ball.vy += GRAV * sdt; ball.x += ball.vx * sdt; ball.y += ball.vy * sdt; ball.life -= sdt;
        var target = s.side[other(ball.side)].castle;
        var res = damageArea(s, target, ball.x, ball.y, ball.dmg, ball.r + bw * (ball.kind === 'bomb' ? 0.5 : 0.6));
        if (res.touched > 0) { ev(s, 'boom', { id: ball.id, x: r1(ball.x), y: r1(ball.y), hit: 1, big: ball.kind !== 'bomb' ? 1 : 0 }); gone = true; }
        else if (ball.y >= gy - 2) { ev(s, 'boom', { id: ball.id, x: r1(ball.x), y: gy, hit: 0, big: 0 }); gone = true; }
        else if (ball.x < -30 || ball.x > W + 30 || ball.life <= 0) { ev(s, 'boom', { id: ball.id, gone: 1 }); gone = true; }
      }
      if (gone) s.balls.splice(i, 1);
    }

    // lính
    for (var u = s.units.length - 1; u >= 0; u--) {
      var un = s.units[u];
      if (un.hp <= 0) { ev(s, 'die', { id: un.id }); s.units.splice(u, 1); continue; }
      un.cd = Math.max(0, un.cd - dt); un.mv = 0;
      var enemy = s.side[other(un.side)].castle;

      if (un.t.kind === 'artillery') {
        var afi = frontColumn(enemy), acx = frontX(enemy, afi);
        if (afi >= 0 && Math.abs(acx - un.x) <= un.t.range) {
          if (un.cd <= 0) {
            un.cd = un.t.atkCd; un.atk++;
            var acol = enemy.cols[afi];
            var ty2 = acol.hp.length ? brickY(acol.hp.length - 1) : gy - WORLD.bh;
            lobBomb(s, un, acol.x + bw / 2, ty2 + WORLD.bh / 2);
          }
        } else un.mv = un.dir * un.t.speed * dt;
        continue;
      }

      var foe = null, foeDist = 1e9;
      for (var v = 0; v < s.units.length; v++) {
        var o = s.units[v]; if (o.side === un.side || o.hp <= 0) continue;
        var d = (o.x - un.x) * un.dir;
        if (d >= -un.t.r && d < foeDist) { foeDist = d; foe = o; }
      }
      var reach = un.t.kind === 'ranged' ? un.t.range : (un.t.r + 14);
      if (foe && foeDist <= reach) {
        if (un.cd <= 0) {
          un.cd = un.t.atkCd; un.atk++;
          if (un.t.kind === 'ranged') shootArrow(s, un, foe.x, foe.y, false);
          else foe.pend = (foe.pend || 0) + un.t.dmg;
        }
      } else {
        var fi = frontColumn(enemy), cfx = frontX(enemy, fi);
        if (fi >= 0 && (cfx - un.x) * un.dir <= reach) {
          if (un.cd <= 0) {
            un.cd = un.t.atkCd; un.atk++;
            if (un.t.kind === 'ranged') {
              var col = enemy.cols[fi];
              shootArrow(s, un, col.x + bw / 2, col.hp.length ? brickY(col.hp.length - 1) + WORLD.bh / 2 : gy, true);
            } else damageColumnBase(s, enemy, fi, un.t.dmg);
          }
        } else un.mv = un.dir * un.t.speed * dt;
      }
    }

    // tên
    for (var a = s.arrows.length - 1; a >= 0; a--) {
      var ar = s.arrows[a], hit = false;
      ar.vy += GRAV * 0.35 * dt; ar.x += ar.vx * dt; ar.y += ar.vy * dt; ar.life -= dt;
      if (ar.targetUnit) {
        for (var w = 0; w < s.units.length; w++) {
          var tu = s.units[w]; if (tu.side === ar.side || tu.hp <= 0) continue;
          if (Math.abs(tu.x - ar.x) < tu.t.r && Math.abs(tu.y - ar.y) < tu.t.r) { tu.pend = (tu.pend || 0) + ar.dmg; hit = true; break; }
        }
      } else {
        var tc = s.side[other(ar.side)].castle;
        if (damageArea(s, tc, ar.x, ar.y, ar.dmg, bw * 0.5).touched > 0) hit = true;
      }
      if (hit || ar.y >= gy || ar.x < -20 || ar.x > W + 20 || ar.life <= 0) {
        ev(s, 'arx', { id: ar.id, hit: hit ? 1 : 0, x: r1(ar.x), y: r1(ar.y) });
        s.arrows.splice(a, 1);
      }
    }

    // Sát thương lên lính áp dụng SAU khi mọi lính đã hành động: xử lý tuần tự
    // mà trừ máu ngay thì bên được duyệt trước trong mảng luôn đánh trước — đấu
    // máy không sao, PvP thì đó là lợi thế vô hình cho một bên.
    // Cùng lý do, di chuyển cũng áp dụng sau: mọi lính "nhìn" cùng một ảnh vị trí đầu tick.
    for (var q = 0; q < s.units.length; q++) {
      var pu = s.units[q];
      if (pu.pend) { pu.hp -= pu.pend; pu.pend = 0; }
      if (pu.mv) { pu.x += pu.mv; pu.mv = 0; }
    }

    checkEnd(s);
  }

  // result: { win: 'L'|'R'|'draw', ko: bool }
  function finish(s, win, ko) {
    s.over = true; s.result = { win: win, ko: !!ko };
    ev(s, 'end', s.result);
  }
  function checkEnd(s) {
    var cL = s.side.L.castle, cR = s.side.R.castle;
    var bL = bricks(cL), bR = bricks(cR);
    if (bL === 0 && bR === 0) return finish(s, 'draw', true);
    if (bR === 0) return finish(s, 'L', true);
    if (bL === 0) return finish(s, 'R', true);
    if (s.overtime) {
      var hL = hpSum(cL), hR = hpSum(cR);
      // Hoà tuyệt đối khi hết giờ hiệp phụ: PvP thì không có "đội nhà".
      if (s.time <= 0 && bL === bR && hL === hR && (s.otStart.L - bL) === (s.otStart.R - bR)) return finish(s, 'draw', false);
      var r = RULES.resolveOvertime({ lostL: s.otStart.L - bL, lostR: s.otStart.R - bR, bricksL: bL, bricksR: bR,
        hpSumL: hL, hpSumR: hR, timeLeft: s.time });
      if (r) finish(s, r === 'win' ? 'L' : 'R', false);
    } else if (s.time <= 0) {
      var tr = RULES.resolveTimeUp(bL, bR);
      if (tr === 'overtime') {
        s.overtime = true; s.time = RULES.OT_SECS; s.otStart = { L: bL, R: bR };
        ev(s, 'ot', {});
      } else finish(s, tr === 'win' ? 'L' : 'R', false);
    }
  }

  // Bên thua bỏ trận (rớt mạng quá lâu / thoát): bên kia thắng.
  function forfeit(s, loser) { if (!s.over) finish(s, other(loser), false); s.result.forfeit = loser; }

  return {
    WORLD: WORLD, UNIT_TYPES: UNIT_TYPES, GRAV: GRAV, CANNON_CD: CANNON_CD, BRICK_HP: BRICK_HP,
    MAX_UNITS_PER_SIDE: MAX_UNITS_PER_SIDE,
    create: create, step: step, deploy: deploy, fire: fire, forfeit: forfeit,
    bricks: bricks, castleHP: castleHP, frontColumn: frontColumn, other: other
  };
});

return module.exports; })();
// ═══════════════════════════════════════════════════════════════════════════
// Arcade room module — Castle Busters Đấu Online 1v1 (server-authoritative).
//
// Ghép trận do platform lo (lệnh `quick`): người thứ nhất tạo phòng và chờ,
// người thứ hai được đưa vào đúng phòng đó. File này chỉ lo vòng đời trận:
//   wait (1 người) → count (3s) → play → over → (cả hai bấm đấu lại) → count …
//
// Thiết kế state cho diff rẻ (platform diff theo chỉ số mảng, 30Hz):
// - gạch: mỗi cột là MỘT chuỗi chữ số máu ("2212"), vỡ một viên = đổi một chuỗi;
// - lính: object theo id, chết = một op delete;
// - đạn/tên KHÔNG nằm trong state: quỹ đạo là parabol xác định, nên chỉ gửi sự
//   kiện bắn (vị trí + vận tốc) và sự kiện nổ — client tự bay mượt ở 60fps.
// ═══════════════════════════════════════════════════════════════════════════

var SIM = CastleSim(CastleRules);
var COUNTDOWN = 3;
var FORFEIT_SECS = 15;           // rớt mạng quá lâu giữa trận = xử thua
var game = null;                 // state mô phỏng — mỗi phòng một sandbox riêng
var seat = { L: null, R: null }; // playerId theo bên
var names = { L: null, R: null };
var offline = { L: 0, R: 0 };    // số giây mất kết nối liên tục
var rematch = { L: false, R: false };
var cnt = 0;
var acc = 0;                     // gom dt để gửi số thực ít chữ số

function sideOf(pid) { return seat.L === pid ? 'L' : seat.R === pid ? 'R' : null; }
function cleanName(n, side) {
  n = typeof n === 'string' ? n.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '';
  return n || (side === 'L' ? 'Xanh' : 'Đỏ');
}
function r1(v) { return Math.round(v * 10) / 10; }

function castleWire(c) {
  return c.cols.map(function (col) { return col.hp.map(function (h) { return Math.max(1, Math.ceil(h)); }).join(''); });
}

function writeState(room) {
  var st = room.state;
  st.ph = room.state.ph;
  st.n = { L: names.L, R: names.R };
  st.id = { L: seat.L, R: seat.R };
  st.on = { L: !!seat.L && offline.L === 0, R: !!seat.R && offline.R === 0 };
  st.rm = { L: rematch.L, R: rematch.R };
  st.cnt = Math.ceil(cnt);
  if (!game) return;
  st.t = Math.ceil(game.time * 10) / 10;
  st.ot = game.overtime ? 1 : 0;
  st.fr = game.finalRush ? 1 : 0;
  st.e = { L: r1(game.side.L.energy), R: r1(game.side.R.energy) };
  st.cd = { L: r1(game.side.L.cd), R: r1(game.side.R.cd) };
  st.c = { L: castleWire(game.side.L.castle), R: castleWire(game.side.R.castle) };
  var u = {};
  for (var i = 0; i < game.units.length; i++) {
    var un = game.units[i];
    u[un.id] = { s: un.side, k: un.type, x: Math.round(un.x), hp: r1(Math.max(0, un.hp)), m: r1(un.hpMax), a: un.atk };
  }
  st.u = u;
  st.res = game.result ? { w: game.result.win, ko: game.result.ko ? 1 : 0, ff: game.result.forfeit || null } : null;
}

function flushEvents(room) {
  if (!game || !game.events.length) return;
  // Gộp cả tick thành MỘT broadcast: ít frame hơn, và client xử lý theo đúng thứ tự.
  room.broadcast('fx', game.events);
  game.events = [];
}

function startCountdown(room) {
  game = SIM.create();
  rematch = { L: false, R: false };
  cnt = COUNTDOWN;
  room.state.ph = 'count';
  room.lock();                               // đủ hai người: không ghép thêm ai
}

module.exports = {
  config: { tickRate: 30, maxPlayers: 2 },

  initialState: function () {
    return { v: 1, ph: 'wait', cnt: 0, n: { L: null, R: null }, id: { L: null, R: null },
      on: { L: false, R: false }, rm: { L: false, R: false }, res: null };
  },

  onJoin: function (room, p) {
    var side = sideOf(p.id);
    if (!side) side = !seat.L ? 'L' : !seat.R ? 'R' : null;
    if (!side) return;                          // platform đã chặn người thứ ba (maxPlayers 2)
    seat[side] = p.id; names[side] = cleanName(p.name, side); offline[side] = 0;
    if (seat.L && seat.R && room.state.ph === 'wait') startCountdown(room);
    writeState(room);
  },

  onLeave: function (room, p, reason) {
    var side = sideOf(p.id);
    if (!side) return;
    var ph = room.state.ph;
    if (ph === 'count' || ph === 'play') {
      SIM.forfeit(game, side);
      room.state.ph = 'over';
      flushEvents(room);
    }
    seat[side] = null; rematch[side] = false;
    if (room.state.ph === 'wait') room.unlock();
    writeState(room);
  },

  onMessage: function (room, p, type, d) {
    var side = sideOf(p.id);
    if (!side) return;
    d = d && typeof d === 'object' ? d : {};
    if (type === 'deploy') {
      if (room.state.ph === 'play' && typeof d.k === 'string') SIM.deploy(game, side, d.k);
    } else if (type === 'fire') {
      if (room.state.ph === 'play') SIM.fire(game, side, Number(d.x), Number(d.y));
    } else if (type === 'rematch') {
      if (room.state.ph !== 'over' || !seat.L || !seat.R) return;
      rematch[side] = true;
      if (rematch.L && rematch.R) startCountdown(room);
    } else if (type === 'emote') {
      var e = typeof d.e === 'string' ? d.e.slice(0, 4) : '';
      if (/^(gg|wow|lol|hi|angry)$/.test(e)) room.broadcast('emote', { s: side, e: e });
    }
    writeState(room);
  },

  onTick: function (room, dt) {
    var ph = room.state.ph;
    // mất kết nối: đếm giờ; giữa trận quá FORFEIT_SECS là xử thua
    var live = {};
    for (var i = 0; i < room.players.length; i++) live[room.players[i].id] = room.players[i].live;
    ['L', 'R'].forEach(function (s) {
      if (!seat[s]) { offline[s] = 0; return; }
      offline[s] = live[seat[s]] ? 0 : offline[s] + dt;
    });
    if (ph === 'count' || ph === 'play') {
      var gone = offline.L >= FORFEIT_SECS ? 'L' : offline.R >= FORFEIT_SECS ? 'R' : null;
      if (gone) { SIM.forfeit(game, gone); room.state.ph = 'over'; flushEvents(room); writeState(room); return; }
    }

    if (ph === 'count') {
      cnt -= dt;
      if (cnt <= 0) { cnt = 0; room.state.ph = 'play'; room.broadcast('go', {}); }
    } else if (ph === 'play') {
      SIM.step(game, dt);
      if (game.over) room.state.ph = 'over';
      flushEvents(room);
    }
    writeState(room);
  }
};
