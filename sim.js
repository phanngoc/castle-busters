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
