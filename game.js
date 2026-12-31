/* Castle Busters — web clone (canvas). Vanilla JS, no deps.
   Core loop: deploy troops that clash mid-field + fire arcing cannonballs that
   smash destructible brick castles. 60s round; lowest-HP castle loses. */
(function () {
  'use strict';

  var cv = document.getElementById('game');
  var ctx = cv.getContext('2d');
  var DPR = Math.min(window.devicePixelRatio || 1, 2);

  // ---- tunables ----
  var GRAV = 1500;            // px/s^2 for cannonballs & falling bricks
  var RULES = window.CastleRules;          // rules.js — luật thuần, có unit test
  var ROUND = RULES.ROUND;                 // seconds
  var ENERGY_MAX = RULES.ENERGY_MAX;
  var CANNON_CD = 0.9;       // seconds
  var CANNON_DMG = 3;        // >= BRICK_HP so a direct hit shatters bricks
  var BRICK_HP = 2;
  var COMBO_WINDOW = 2.6;    // seconds to keep a scoring combo alive

  var UNIT_TYPES = {
    rusher: { name: 'Kỵ binh', ic: '🐎', cost: 2, hp: 6, dmg: 1, atkCd: 0.4, speed: 132, range: 20, kind: 'melee', r: 12, col: '#ffd27a' },
    knight: { name: 'Kiếm sĩ', ic: '🛡️', cost: 2, hp: 12, dmg: 2, atkCd: 0.5, speed: 76, range: 20, kind: 'melee', r: 13, col: '#cfd8e6' },
    archer: { name: 'Cung thủ', ic: '🏹', cost: 3, hp: 8, dmg: 1, atkCd: 0.75, speed: 64, range: 150, kind: 'ranged', r: 12, col: '#a7e0a0' },
    bomber: { name: 'Pháo thủ', ic: '💣', cost: 4, hp: 8, dmg: 3, atkCd: 1.5, speed: 52, range: 250, kind: 'artillery', r: 14, col: '#c9a0ff' },
    giant:  { name: 'Khổng lồ', ic: '🪓', cost: 5, hp: 42, dmg: 3, atkCd: 0.95, speed: 44, range: 24, kind: 'melee', r: 20, col: '#e6b57a' },
    // đào hầm dưới đất, gài bộc phá dưới chân lâu đài địch (rules.js SAPPER)
    sapper: { name: 'Đặc công', ic: '⛏️', cost: RULES.SAPPER.cost, hp: RULES.SAPPER.hp, dmg: RULES.SAPPER.blastDmg, atkCd: 0, speed: RULES.SAPPER.speed, range: 0, kind: 'sapper', r: 12, col: '#d9b25f' }
  };
  var CARD_ORDER = ['rusher', 'knight', 'archer', 'bomber', 'giant', 'sapper'];
  window.CastleUnitTypes = UNIT_TYPES;                      // loadout.js đọc chỉ số để hiện thẻ
  var CARD_ORDER_ONLINE = CARD_ORDER.slice(0, 5);          // server sim.js chưa có hầm/đặc công
  // Đấu máy: chỉ 4 quân trong đội hình đã trang bị (rules.js DECK_SIZE). Online: 5 quân cổ điển.
  function cardOrder() { return S && S.online ? CARD_ORDER_ONLINE : (S && S.deck) || CARD_ORDER; }
  var ART = window.CastleArt || null;                       // castle-art.js — chỉ vẽ
  var G = RULES.GUARD, GUARD_S = 0.8;                       // lính gác: luật + tỉ lệ sprite

  // ---- progression (persisted) ----
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var LEVEL = clamp(parseInt(lsGet('cb_level', '1'), 10) || 1, 1, 20);
  var BEST = parseInt(lsGet('cb_best', '0'), 10) || 0;
  var FORM = parseInt(lsGet('cb_form', '0'), 10) || 0;      // phong độ −4..+3 (rules.js nextForm)

  // Platform trả save về sau khi khởi động. Lấy giá trị TỐT HƠN giữa local và
  // remote, không ghi đè mù — người chơi offline một lúc rồi mới online lại
  // thì tiến độ offline không được biến mất.
  window.__arcadeApplyRemote = function (d) {
    if (!d) return;
    if (typeof d.best === 'number' && d.best > BEST) { BEST = d.best; lsSet('cb_best', String(BEST)); }
    if (typeof d.level === 'number' && d.level > LEVEL) {
      LEVEL = clamp(d.level, 1, 20); lsSet('cb_level', String(LEVEL));
    }
  };

  // ---- audio (tiny Web Audio SFX) ----
  var AC = null, muted = (lsGet('cb_mute', '0') === '1');
  function initAudio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (AC && AC.state === 'suspended') AC.resume(); }
  function tone(freq, dur, type, gain, slideTo) {
    if (!AC || muted) return;
    var o = AC.createOscillator(), g = AC.createGain(), t0 = AC.currentTime;
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain || 0.15, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(AC.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur, gain) {
    if (!AC || muted) return;
    var n = Math.floor(AC.sampleRate * dur), buf = AC.createBuffer(1, n, AC.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = AC.createBufferSource(); src.buffer = buf;
    var g = AC.createGain(); g.gain.value = gain || 0.2;
    var f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    src.connect(f); f.connect(g); g.connect(AC.destination); src.start();
  }
  function sfx(kind) {
    if (!AC || muted) return;
    if (kind === 'fire') { tone(220, 0.18, 'sawtooth', 0.12, 520); }
    else if (kind === 'boom') { noise(0.28, 0.28); tone(90, 0.22, 'square', 0.14, 45); }
    else if (kind === 'deploy') { tone(520, 0.1, 'square', 0.1, 720); }
    else if (kind === 'hit') { tone(300, 0.06, 'square', 0.06); }
    else if (kind === 'pop') { tone(900, 0.08, 'square', 0.12, 1500); setTimeout(function () { tone(1300, 0.14, 'triangle', 0.12, 1900); }, 70); }
    else if (kind === 'win') { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone(f, 0.18, 'triangle', 0.16); }, i * 110); }); }
    else if (kind === 'lose') { [400, 320, 240, 160].forEach(function (f, i) { setTimeout(function () { tone(f, 0.2, 'sawtooth', 0.14); }, i * 130); }); }
  }

  // ---- world / state ----
  var W = 0, H = 0, groundY = 0, brickW = 20, brickH = 15;
  // UG = bề dày dải đất cắt lớp dưới mặt đất (đấu máy) — nơi đào hầm. Online = 0 (luật cổ điển).
  var UG = 0;
  function laneY(l) { return groundY + UG * (l ? 0.74 : 0.34); }   // tâm hầm làn l
  function tunH() { return Math.max(14, Math.round(UG * 0.32)); }
  // SW/SH = màn hình. Đấu máy: thế giới = màn hình (VS=1). Đấu online: thế giới có
  // kích thước CỐ ĐỊNH của sim.js để hai máy khác cỡ thấy cùng một trận; vẽ bằng
  // phép co (VS) + dời (VX, VY) sao cho mặt đất trùng vị trí như chế độ đấu máy.
  var SW = 0, SH = 0, VS = 1, VX = 0, VY = 0;
  var SIM = window.CastleSim ? window.CastleSim(RULES) : null;
  var TNOW = 0;               // đồng hồ hoạt ảnh (giây)
  var S = null; // game state

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---------- layout / resize ----------
  function resize() {
    SW = window.innerWidth; SH = window.innerHeight;
    cv.width = Math.floor(SW * DPR); cv.height = Math.floor(SH * DPR);
    cv.style.width = SW + 'px'; cv.style.height = SH + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    var gyScreen = SH - clamp(Math.round(SH * 0.2), 140, 210);
    if (S && S.online && SIM) {
      var Wd = SIM.WORLD;
      W = Wd.W; H = Wd.H; groundY = Wd.gy; brickW = Wd.bw; brickH = Wd.bh; UG = 0;
      VS = Math.min(SW / W, (gyScreen - 60) / 230);
      VX = (SW - W * VS) / 2; VY = gyScreen - groundY * VS;
    } else {
      W = SW; H = SH; VS = 1; VX = 0; VY = 0;
      UG = clamp(Math.round(SH * 0.075), 50, 66);   // nâng mặt đất lên để lộ dải hầm phía trên khay thẻ
      groundY = gyScreen - UG;
      brickW = clamp(Math.round(W * 0.055), 16, 30);
      brickH = Math.round(brickW * 0.72);
    }
    if (S) layoutCastles();
  }
  function toWorld(cx, cy) { return { x: (cx - VX) / VS, y: (cy - VY) / VS }; }

  // castle: { side, cols:[{x, bricks:[{hp,y,vy,flash}]}], total }
  // heights/brickHp mặc định = lâu đài chính; tiền đồn dùng RULES.OUTPOST.
  function buildCastle(side, heights, brickHp, outpost) {
    heights = heights || RULES.CASTLE_HEIGHTS;   // silhouette — skin KHÔNG đổi số gạch
    brickHp = brickHp || BRICK_HP;
    var n = heights.length;
    var castle = { side: side, cols: [], total: 0, dead: false, brickHp: brickHp, outpost: !!outpost };
    for (var i = 0; i < n; i++) {
      var bricks = [];
      for (var k = 0; k < heights[i]; k++) bricks.push({ hp: brickHp, y: 0, vy: 0, flash: 0 });
      castle.cols.push({ x: 0, bricks: bricks, heights0: heights[i] });
      castle.total += heights[i];
    }
    castle.aliveMax = castle.total;
    return castle;
  }
  function buildOutpost(side) { return buildCastle(side, RULES.OUTPOST.heights, RULES.OUTPOST.brickHp, true); }
  function forts() { return S.outL ? [S.left, S.right, S.outL, S.outR] : [S.left, S.right]; }
  function layoutCastles() {
    var n = S.left.cols.length;
    var margin = Math.max(10, W * 0.03);
    for (var i = 0; i < n; i++) {
      S.left.cols[i].x = margin + i * brickW;
      S.right.cols[i].x = W - margin - brickW - i * brickW;
    }
    S.left.innerEdge = S.left.cols[n - 1].x + brickW;
    S.right.innerEdge = S.right.cols[n - 1].x;
    // tiền đồn: ngay trước lâu đài, cột xếp từ ngoài vào trong như lâu đài
    if (S.outL) {
      var gap = Math.round(brickW * RULES.OUTPOST.gap);
      for (var o = 0; o < S.outL.cols.length; o++) {
        S.outL.cols[o].x = S.left.innerEdge + gap + o * brickW;
        S.outR.cols[o].x = S.right.innerEdge - gap - brickW - o * brickW;
      }
    }
    // set resting y for all bricks
    forts().forEach(function (c) {
      c.cols.forEach(function (col) {
        for (var j = 0; j < col.bricks.length; j++) { col.bricks[j].y = groundY - (j + 1) * brickH; col.bricks[j].vy = 0; }
      });
    });
    // cannon positions (in front / on top of own castle)
    S.cannonP = { x: S.left.cols[0].x + brickW * 1.0, y: groundY - (8 * brickH) - 6 };
    S.cannonE = { x: S.right.cols[0].x, y: groundY - (8 * brickH) - 6 };
    if (S.guards) S.guards.forEach(function (g) { var col = g.fort.cols[g.ci]; g.x = col.x + brickW / 2; if (col.bricks.length) g.y = col.bricks[col.bricks.length - 1].y; });
  }

  function castleHP(c) {
    var alive = 0;
    for (var i = 0; i < c.cols.length; i++) alive += c.cols[i].bricks.length;
    return alive / c.aliveMax;
  }

  // ---------- damage ----------
  // returns number of bricks destroyed (0 => nothing in range)
  function damageArea(castle, hx, hy, dmg, radius) {
    var destroyed = 0, touched = 0;
    for (var i = 0; i < castle.cols.length; i++) {
      var col = castle.cols[i];
      for (var j = col.bricks.length - 1; j >= 0; j--) {
        var b = col.bricks[j];
        var bx = col.x + brickW / 2, by = b.y + brickH / 2;
        var dx = bx - hx, dy = by - hy;
        if (dx * dx + dy * dy <= radius * radius) {
          b.hp -= dmg; b.flash = 0.12; touched++;
          if (b.hp <= 0) { col.bricks.splice(j, 1); destroyed++; debris(bx, by, brickCol(castle), 8); }
        }
      }
    }
    return { destroyed: destroyed, touched: touched };
  }
  function damageColumnBase(castle, colIndex, dmg) {
    var col = castle.cols[colIndex];
    if (!col || !col.bricks.length) return;
    var b = col.bricks[0];
    b.hp -= dmg; b.flash = 0.12;
    if (b.hp <= 0) { col.bricks.splice(0, 1); debris(col.x + brickW / 2, groundY - brickH / 2, brickCol(castle), 6); }
  }
  // Cột còn gạch gần địch nhất. Cả hai lâu đài xếp cột từ NGOÀI vào TRONG (chỉ số
  // n-1 sát giữa sân). Bản cũ lấy cột 0 cho lâu đài phải = cột NGOÀI CÙNG, nên lính
  // của người chơi đi xuyên lâu đài địch để đánh bức tường xa nhất.
  function frontColumn(castle) {
    var cols = castle.cols;
    for (var j = cols.length - 1; j >= 0; j--) if (cols[j].bricks.length) return j;
    return -1;
  }
  function other(sd) { return sd === 'L' ? 'R' : 'L'; }
  function castleOf(sd) { return sd === 'L' ? S.left : S.right; }
  function outpostOf(sd) { return sd === 'L' ? S.outL : S.outR; }
  // Công trình đầu tiên lính địch phải phá để tới lâu đài bên `sd`: tiền đồn còn gạch, rồi lâu đài.
  function frontFort(sd) {
    var o = outpostOf(sd);
    return o && bricks(o) > 0 ? o : castleOf(sd);
  }
  // Đạn/tên trúng công trình bên `sd` (lâu đài + tiền đồn).
  function hitForts(sd, x, y, dmg, radius) {
    var r = damageArea(castleOf(sd), x, y, dmg, radius), o = outpostOf(sd);
    if (o) { var r2 = damageArea(o, x, y, dmg, radius); r.destroyed += r2.destroyed; r.touched += r2.touched; }
    return r;
  }

  // Có viên gạch nào (lâu đài hoặc tiền đồn bên `sd`) nằm trong bán kính r quanh (x, y)?
  function touchForts(sd, x, y, r) {
    var list = [castleOf(sd), outpostOf(sd)];
    for (var f = 0; f < list.length; f++) {
      var c = list[f]; if (!c) continue;
      for (var i = 0; i < c.cols.length; i++) {
        var col = c.cols[i], bx = col.x + brickW / 2 - x;
        if (bx * bx > r * r) continue;
        for (var j = 0; j < col.bricks.length; j++) { var by = col.bricks[j].y + brickH / 2 - y; if (bx * bx + by * by <= r * r) return true; }
      }
    }
    return false;
  }

  // ---------- particles ----------
  // Mảnh gạch: col là một màu hoặc mảng màu chất liệu; mảnh to xoay tròn có viền mực.
  var PARTS_MAX = 360;   // trần số hạt: nổ chùm liên tiếp không được kéo khung hình xuống
  function debris(x, y, col, count) {
    for (var i = 0; i < count && S.parts.length < PARTS_MAX; i++) {
      var c = Array.isArray(col) ? col[i % col.length] : col, big = i % 3 === 0;
      S.parts.push({ x: x + rand(-4, 4), y: y + rand(-3, 3), vx: rand(-150, 150), vy: rand(-280, -50), life: rand(0.5, 1.0), col: c, s: big ? rand(4.5, 7) : rand(2.5, 4.5), g: 1,
        rot: rand(0, 6.28), vr: rand(-9, 9), chunk: big });
    }
  }
  function themeOf(castle) { return castle.side === 'L' ? (S.themeL || 'default') : (S.themeR || 'default'); }
  function brickCol(castle) { return ART ? ART.debrisColors(themeOf(castle)) : (castle.side === 'L' ? '#8fb7ff' : '#ffb08f'); }
  function puff(x, y, col, count, spd) {
    for (var i = 0; i < count && S.parts.length < PARTS_MAX; i++) S.parts.push({ x: x, y: y, vx: rand(-spd, spd), vy: rand(-spd, spd), life: rand(0.25, 0.55), col: col, s: rand(3, 6), g: 0 });
  }
  function floatText(x, y, txt, col) { S.floats.push({ x: x, y: y, txt: txt, col: col, life: 0.9 }); }

  // ---------- entities ----------
  function spawnUnit(side, type) {
    var lv = (S.lv && S.lv[side === 'L' ? 'L' : 'R'][type]) || 1;   // đặc công không nâng cấp ⇒ cấp 1
    var t = RULES.scaleUnit(UNIT_TYPES[type], lv);   // cấp quân: chỉ máu & sát thương
    var dir = side === 'L' ? 1 : -1;
    var x = side === 'L' ? (S.left.innerEdge + 8) : (S.right.innerEdge - 8);
    var un = { side: side, type: type, t: t, x: x, y: groundY - t.r, hp: t.hp, hpMax: t.hp, dir: dir, cd: 0, bob: rand(0, 6.28),
      walk: rand(0, 6.28), atkT: 9, hurt: 0, lastHp: t.hp, px: x, moving: true, born: 0 };
    if (type === 'sapper') {
      // đào thẳng xuống ngay tại chỗ ra quân rồi luồn ngang; mỗi đặc công một đường hầm
      var lane = RULES.tunnelLane(S.sapperN++);
      var tun = { side: side, lane: lane, x0: x, x1: x, caves: [], blown: false, active: true };
      S.tunnels.push(tun);
      for (var k = 0; S.tunnels.length > 14 && k < S.tunnels.length; k++) if (!S.tunnels[k].active) { S.tunnels.splice(k, 1); k--; }
      un.ug = true; un.ph = 'dig'; un.phT = 0; un.depth = 0; un.lane = lane; un.tun = tun; un.dust = 0;
      puff(x, groundY, '#b08a5a', 8, 90);
    }
    S.units.push(un);
  }
  // ---------- đặc công: đào → luồn hầm → gài bộc phá ----------
  function updateSapper(un, dt) {
    var SP = RULES.SAPPER, enemy = castleOf(other(un.side)), tun = un.tun;
    un.phT += dt;
    if (un.ph === 'dig') {
      un.depth = clamp(un.phT / SP.digT, 0, 1);
      if (un.atkT > 0.5) un.atkT = 0;                       // xẻng bổ liên tục
      if (un.phT >= SP.digT) { un.ph = 'tunnel'; un.phT = 0; }
      return;
    }
    var fi = frontColumn(enemy);
    if (fi < 0) return;
    var tx = enemy.cols[fi].x + brickW / 2;
    if (un.ph === 'tunnel') {
      var stepX = un.t.speed * dt;
      if ((tx - un.x) * un.dir <= stepX) { un.x = tx; un.ph = 'plant'; un.phT = 0; un.atkT = 0; }
      else un.x += un.dir * stepX;
      tun.x1 = un.x;
      // bụi đất phụt lên mặt đất ngay trên đầu hầm — dấu hiệu để bên kia bắn sập
      un.dust -= dt;
      if (un.dust <= 0) { un.dust = 0.2; puff(un.x + un.dir * 4, groundY - 2, '#b08a5a', 2, 35); }
      return;
    }
    if (un.ph === 'plant') {
      if (un.atkT > 0.5) un.atkT = 0;
      if (un.phT < SP.plantT) return;
      // BÙM: phá gạch đáy cột trước (gạch phía trên sụp xuống), hất văng lính địch đứng trên
      var by = groundY - brickH * 0.5;
      var res = damageArea(enemy, un.x, by, SP.blastDmg, brickW * SP.blastR);
      for (var i = 0; i < S.units.length; i++) {
        var o = S.units[i];
        if (o.side !== un.side && !o.ug && o.hp > 0 && Math.abs(o.x - un.x) < brickW * 1.6) o.hp -= SP.blastDmg;
      }
      tun.blown = true; tun.active = false; tun.x1 = un.x;
      puff(un.x, groundY - 4, '#ffb347', 18, 240); debris(un.x, groundY, '#7a5230', 12);
      S.shake = Math.max(S.shake, 11); sfx('boom');
      if (un.side === 'L') scoreHit(un.x, groundY - brickH * 3, res.destroyed, false);
      floatText(un.x, groundY - brickH * 4.2, 'BỘC PHÁ! 💥', un.side === 'L' ? '#fff3a0' : '#ffd34d');
      un.hp = 0; un.blown = true;
    }
  }
  // Đạn rơi xuống đất tại x: sập hầm của đặc công bên `victim`. Trả về số đặc công bị chôn.
  function caveIn(x, victim, by) {
    var hits = RULES.caveHits(x, victim, S.units, RULES.SAPPER.caveR);
    for (var i = 0; i < hits.length; i++) { hits[i].hp -= RULES.SAPPER.caveDmg; hits[i].hurt = 1; if (hits[i].hp <= 0) hits[i].caved = true; }
    // đoạn hầm nằm dưới chỗ đạn rơi sụp xuống (chỉ để nhìn)
    S.tunnels.forEach(function (t) {
      if (x >= Math.min(t.x0, t.x1) - 6 && x <= Math.max(t.x0, t.x1) + 6 && t.caves.length < 6) t.caves.push(x);
    });
    var n = 0; for (var j = 0; j < hits.length; j++) if (hits[j].caved) n++;
    if (n) {
      S.shake = Math.max(S.shake, 7);
      debris(x, groundY + 6, '#7a5230', 10);
      floatText(x, groundY - 18, 'SẬP HẦM!' + (by === 'L' ? ' +' + RULES.CAVE_PTS * n : ''), '#ffb35c');
      if (by === 'L') S.score += RULES.CAVE_PTS * n;
    }
    return n;
  }

  // ---------- lính gác trên tháp: tự bắn lính địch, không có thì bắn lính gác bên kia ----------
  function buildGuards() {
    S.guards = [];
    ['L', 'R'].forEach(function (sd) {
      G.cols.forEach(function (ci) { S.guards.push(newGuard(sd, castleOf(sd), ci)); });
      var o = outpostOf(sd);
      if (o) S.guards.push(newGuard(sd, o, o.cols.length - 1));
    });
  }
  function newGuard(sd, fort, ci) {
    return { side: sd, fort: fort, ci: ci, hp: G.hp, hpMax: G.hp, cd: rand(0.8, 1.8), atkT: 9, hurt: 0, lastHp: G.hp,
      alive: true, respawn: 0, x: 0, y: groundY, born: 1, dir: sd === 'L' ? 1 : -1 };
  }
  function updateGuards(dt) {
    for (var i = 0; i < S.guards.length; i++) {
      var g = S.guards[i], col = g.fort.cols[g.ci];
      g.x = col.x + brickW / 2;
      if (!g.alive) {
        if (col.bricks.length >= G.minBricks) {
          g.respawn -= dt;
          if (g.respawn <= 0) { g.alive = true; g.hp = g.hpMax; g.lastHp = g.hp; g.born = 0; g.cd = 1.2; g.y = col.bricks[col.bricks.length - 1].y;
            puff(g.x, g.y - 8, '#ffffffaa', 8, 70); }
        }
        continue;
      }
      if (!col.bricks.length || g.hp <= 0) { killGuard(g); continue; }
      g.y = col.bricks[col.bricks.length - 1].y;           // đứng trên viên gạch trên cùng (rơi theo khi gạch dưới vỡ)
      if (g.hp < g.lastHp - 1e-6) g.hurt = 1;
      g.lastHp = g.hp; g.atkT += dt; g.born += dt;
      if (g.hurt > 0) g.hurt = Math.max(0, g.hurt - dt * 6);
      g.cd -= dt;
      if (g.cd > 0) continue;
      var tg = RULES.guardTarget(g.side, g.x, g.y, G.range, S.units, S.guards);
      if (!tg) { g.cd = 0.3; continue; }
      g.cd = G.atkCd; g.atkT = 0;
      var t = tg.t, ty = tg.kind === 'unit' ? groundY - t.t.r : t.y - 12 * GUARD_S;
      g.dir = t.x >= g.x ? 1 : -1;
      var sx = g.x + g.dir * 5, sy = g.y - 20 * GUARD_S;
      var T = clamp(Math.abs(t.x - sx) / 380, 0.3, 0.75);
      S.arrows.push({ side: g.side, x: sx, y: sy, vx: (t.x - sx) / T, vy: (ty - sy - 0.5 * (GRAV * 0.35) * T * T) / T,
        dmg: G.dmg, life: 2, targetUnit: true, guard: true });
    }
  }
  function killGuard(g) {
    g.alive = false; g.respawn = G.respawn;
    var col = g.fort.cols[g.ci];
    puff(g.x, g.y - 10, TEAM_COL[g.side], 10, 140);
    // rơi khỏi tháp: xác ngã ở chân tháp nếu tháp sập, không thì ngay trên đỉnh
    S.dead.push({ type: 'archer', side: g.side, x: g.x, y: col.bricks.length ? g.y : groundY, dir: g.dir, s: GUARD_S, t: 0 });
  }
  var TEAM_COL = { L: '#4fa3ff', R: '#ff6b5b' };
  // Đạn đại bác/bom bay sát lính gác địch ⇒ trúng trực tiếp (một lần mỗi viên).
  function hitGuardsByBall(ball, victim) {
    for (var i = 0; i < S.guards.length; i++) {
      var g = S.guards[i];
      if (!g.alive || g.side !== victim) continue;
      var dx = g.x - ball.x, dy = (g.y - 12) - ball.y, rr = ball.r + 11;
      if (dx * dx + dy * dy > rr * rr) continue;
      g.hp -= ball.kind === 'cannon' ? 99 : 4; g.hurt = 1; ball.gHit = true;
      if (g.hp <= 0 && ball.side === 'L') { S.score += RULES.GUARD_KILL_PTS; floatText(g.x, g.y - 34, 'HẠ LÍNH GÁC +' + RULES.GUARD_KILL_PTS, '#fff3a0'); }
      else if (g.hp <= 0) floatText(g.x, g.y - 34, 'MẤT LÍNH GÁC!', '#ffd34d');
    }
  }
  // Đạn pháo đang trang bị (rules.js AMMO). AI luôn đạn tròn; online luôn đạn tròn.
  function ammoOf(side) { return RULES.AMMO[(side === 'L' ? S && S.ammo : S && S.ammoE) || 'ball'] || RULES.AMMO.ball; }
  function cannonCd(side) { return ammoOf(side).cd; }
  function fireCannon(side, tx, ty) {
    var src = side === 'L' ? S.cannonP : S.cannonE, A = ammoOf(side);
    var big = side === 'L' ? S.bigL > 0 : S.bigR > 0;
    tx = clamp(tx, brickW, W - brickW); ty = clamp(ty, 10, groundY);
    var T = clamp(Math.abs(tx - src.x) / 360, 0.55, 1.5);
    var vx = (tx - src.x) / T;
    var vy = (ty - src.y - 0.5 * GRAV * T * T) / T;
    var r0 = Math.max(8, brickH * 0.5), shot = ++S.shotN;
    for (var k = 0; k < A.n; k++) {
      // đạn chùm: viên giữa đi đúng đường ngắm, hai viên kia ngắn/dài hơn một chút
      var f = A.n > 1 ? (k - (A.n - 1) / 2) * 2 / (A.n - 1) * A.spread : 0;
      S.balls.push({ side: side, kind: 'cannon', ammo: A === RULES.AMMO.bomb ? 'bomb' : A.n > 1 ? 'scatter' : 'ball', shot: shot,
        x: src.x, y: src.y, vx: vx * (1 + f), vy: vy * (1 + f * 0.35), r: r0 * A.size * (big ? 1.3 : 1), dmg: A.dmg,
        hr: (r0 + brickW * 0.6) * RULES.blastMult(A.blast, big), unitDmg: A.unitDmg + (big ? 3 : 0), big: big, life: 4 });
    }
    if (big) { if (side === 'L') S.bigL--; else S.bigR--; }
    puff(src.x, src.y, big ? '#ffb347' : '#ffe6a3', big ? 14 : 8, 120);
    S.shake = Math.max(S.shake, big ? 5 : 3);
    if (side === 'L') { S.aimAngle = Math.atan2(vy, vx); S.recoilL = 1; sfx('fire'); }
    else { S.aimAngleE = Math.atan2(vy, vx); S.recoilR = 1; }
  }
  // bomber lobs a bomb at (tx,ty); reuses the ball pipeline (kind 'bomb')
  function lobBomb(un, tx, ty) {
    var T = clamp(Math.abs(tx - un.x) / 300, 0.5, 1.3);
    var vx = (tx - un.x) / T, vy = (ty - (un.y - un.t.r) - 0.5 * GRAV * T * T) / T;
    S.balls.push({ side: un.side, kind: 'bomb', x: un.x, y: un.y - un.t.r, vx: vx, vy: vy, r: Math.max(6, brickH * 0.38), dmg: un.t.dmg, life: 3 });
  }
  // Đạn có unitDmg (đạn chùm, bom phá, đạn lớn) làm bị thương lính MẶT ĐẤT của bên `victim` trong vùng nổ.
  function blastUnits(ball, victim) {
    if (!ball.unitDmg) return 0;
    var n = 0, rr = (ball.hr || 20) * 1.1;
    for (var i = 0; i < S.units.length; i++) {
      var u = S.units[i];
      if (u.side !== victim || u.ug || u.hp <= 0) continue;
      var dx = u.x - ball.x, dy = (u.y - u.t.r * 0.5) - ball.y;
      if (dx * dx + dy * dy <= rr * rr) { u.hp -= ball.unitDmg; n++; }
    }
    if (n && ball.side === 'L') floatText(ball.x, ball.y - 26, 'TRÚNG ' + n + ' LÍNH!', '#ffe08a');
    return n;
  }
  function shockwave(x, y, r) { S.rings.push({ x: x, y: y, r: r * 0.4, R: r * 1.25, life: 0.32, max: 0.32 }); }

  // ---------- khinh khí cầu tiếp tế (rules.js BALLOON) ----------
  var LOOT_TXT = { big: '💣 ĐẠN LỚN x' + RULES.BIG_SHOTS, energy: '⚡ +' + RULES.LOOT_ENERGY + ' NĂNG LƯỢNG', repair: '🧱 SỬA ' + RULES.LOOT_REPAIR + ' GẠCH' };
  var LOOT_IC = { big: '💣', energy: '⚡', repair: '🧱' };
  function updateBalloon(dt) {
    var B = RULES.BALLOON;
    if (S.overtime) { if (S.balloon) S.balloon = null; return; }
    if (!S.balloon) {
      S.balloonT -= dt;
      if (S.balloonT <= 0) {
        var dir = S.balloonN++ % 2 ? -1 : 1;
        S.balloon = { x: dir > 0 ? -24 : W + 24, y0: H * (B.minY + Math.random() * (B.maxY - B.minY)), y: 0, dir: dir, t: 0, loot: RULES.pickLoot(), pop: 0 };
        S.balloon.y = S.balloon.y0;
        S.balloonT = B.every;
        if (!S.balloonTip) { S.balloonTip = true; flashHint('🎈 Khinh khí cầu tiếp tế! Bắn trúng để nhận ' + LOOT_IC[S.balloon.loot], 2.6); }
      }
      return;
    }
    var bl = S.balloon;
    bl.t += dt; bl.x += bl.dir * B.speed * dt; bl.y = bl.y0 + Math.sin(bl.t * 1.6) * 7;
    if (bl.x < -40 || bl.x > W + 40) S.balloon = null;
  }
  function hitBalloon(ball) {
    var bl = S.balloon, dx = ball.x - bl.x, dy = ball.y - (bl.y - 6), rr = ball.r + RULES.BALLOON.r;
    if (dx * dx + dy * dy > rr * rr) return false;
    S.balloon = null;
    var side = ball.side, loot = bl.loot;
    for (var i = 0; i < 26; i++) S.parts.push({ x: bl.x, y: bl.y - 6, vx: rand(-200, 200), vy: rand(-260, 60), life: rand(0.6, 1.1),
      col: ['#ffd24a', '#ff6b5b', '#4fa3ff', '#7fe08a', '#fff'][i % 5], s: rand(3, 5), g: 1, rot: rand(0, 6.28), vr: rand(-12, 12), chunk: false });
    shockwave(bl.x, bl.y - 6, 30);
    sfx('pop');
    if (loot === 'big') { if (side === 'L') S.bigL = RULES.BIG_SHOTS; else S.bigR = RULES.BIG_SHOTS; }
    else if (loot === 'energy') { if (side === 'L') S.energy = Math.min(ENERGY_MAX, S.energy + RULES.LOOT_ENERGY); else S.ai.energy = Math.min(ENERGY_MAX, S.ai.energy + RULES.LOOT_ENERGY); }
    else if (loot === 'repair') repairCastle(castleOf(side), RULES.LOOT_REPAIR);
    floatText(bl.x, bl.y - 30, (side === 'L' ? '' : 'ĐỊCH: ') + LOOT_TXT[loot], side === 'L' ? '#fff3a0' : '#ffb3a8');
    if (side === 'L') { S.score += 30; flashHint(LOOT_TXT[loot] + '!', 1.6); }
    return true;
  }
  // Thả lại gạch từ trên trời xuống các cột thiếu nhiều nhất (không vượt chiều cao gốc).
  function repairCastle(c, n) {
    var plan = RULES.repairPlan(c.cols.map(function (col) { return { have: col.bricks.length, max: col.heights0 }; }), n);
    plan.forEach(function (ci, k) {
      var col = c.cols[ci], j = col.bricks.length, top = j ? col.bricks[j - 1].y : groundY;
      col.bricks.push({ hp: c.brickHp || BRICK_HP, y: Math.min(top - brickH, groundY - (j + 1) * brickH) - 60 - k * 30, vy: 0, flash: 0.3,
        v: j % 3, par: j % 2, top: j === col.heights0 - 1, deco: null });
    });
  }
  function drawBalloon(bl) {
    var x = bl.x, y = bl.y, sway = Math.sin(bl.t * 1.6) * 0.06;
    ctx.save(); ctx.translate(x, y); ctx.rotate(sway);
    var INK = '#1d1626';
    // dây + giỏ hàng
    ctx.strokeStyle = INK; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-8, 2); ctx.lineTo(-5, 16); ctx.moveTo(8, 2); ctx.lineTo(5, 16); ctx.stroke();
    ctx.fillStyle = INK; ctx.fillRect(-7, 15, 14, 10);
    ctx.fillStyle = '#b07840'; ctx.fillRect(-6, 16, 12, 8);
    ctx.fillStyle = '#7a4e26'; ctx.fillRect(-6, 19, 12, 1); ctx.fillRect(-1, 16, 1, 8);
    // bóng sọc
    ctx.beginPath(); ctx.ellipse(0, -10, 14, 16, 0, 0, 6.29); ctx.fillStyle = '#ff6b5b'; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#ffd24a'; ctx.fillRect(-14, -26, 7, 34); ctx.fillRect(1, -26, 7, 34);
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(-5, -17, 4, 7, -0.3, 0, 6.29); ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.6; ctx.strokeStyle = INK; ctx.beginPath(); ctx.ellipse(0, -10, 14, 16, 0, 0, 6.29); ctx.stroke();
    // nhãn quà
    ctx.beginPath(); ctx.arc(0, -10, 8, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
    ctx.font = '10px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(LOOT_IC[bl.loot], 0, -9.5);
    ctx.restore();
  }

  // shot: mã phát bắn — 3 viên đạn chùm của cùng một phát chỉ tăng combo 1 bậc.
  function scoreHit(x, y, destroyed, combos, shot) {
    if (!destroyed) return;
    if (combos) {
      if (shot == null || S.comboShot !== shot) { S.combo++; S.comboShot = shot; }
      S.comboTmr = COMBO_WINDOW;
    }
    var mult = combos ? clamp(S.combo, 1, 9) : 1;
    var pts = destroyed * 10 * mult;
    S.score += pts;
    floatText(x, y - 14, '+' + pts + (combos && S.combo >= 2 ? '  x' + S.combo : ''), '#fff3a0');
  }
  function resetCombo() { S.combo = 0; S.comboTmr = 0; }

  // ---------- input: press-drag-release aiming with live trajectory ----------
  function aimStart(x, y) {
    if (!S || !S.running || S.over) return;
    initAudio();
    S.aim = { x: x, y: y, ok: true };
  }
  function aimMove(x, y) { if (S && S.aim) { S.aim.x = x; S.aim.y = y; } }
  function aimEnd() {
    if (!S || !S.aim) return;
    var a = S.aim; S.aim = null;
    if (!S.running || S.over) return;
    if (S.cannonCd > 0) { flashHint('Đại bác đang hồi…'); return; }
    if (a.x < W * 0.4) { flashHint('Chạm/kéo phía địch (bên phải) để bắn 💥'); return; }
    if (S.online) { netSend('fire', { x: Math.round(netX(a.x) * 10) / 10, y: Math.round(a.y * 10) / 10 }); S.cannonCd = CANNON_CD; S.recoilL = 1; return; }
    fireCannon('L', a.x, a.y);
    S.cannonCd = cannonCd('L');
  }
  cv.addEventListener('pointerdown', function (e) { e.preventDefault(); var p = toWorld(e.clientX, e.clientY); aimStart(p.x, p.y); });
  cv.addEventListener('pointermove', function (e) { if (S && S.aim) { e.preventDefault(); var p = toWorld(e.clientX, e.clientY); aimMove(p.x, p.y); } });
  window.addEventListener('pointerup', function (e) { aimEnd(); });
  cv.addEventListener('pointercancel', function () { if (S) S.aim = null; });

  var hintEl = document.getElementById('hint'), hintTmr = 0;
  function flashHint(txt, secs) { hintEl.textContent = txt; hintEl.style.opacity = '1'; hintTmr = secs || 1.4; }

  // ---------- cards ----------
  function buildCards() {
    var host = document.getElementById('cards'); host.innerHTML = '';
    S.cardEls = {};
    cardOrder().forEach(function (key) {
      var t = UNIT_TYPES[key];
      var el = document.createElement('div'); el.className = 'card';
      el.innerHTML = (window.CastleSprites ? '<canvas class="ic spr" width="96" height="76"></canvas>' : '<div class="ic">' + t.ic + '</div>') +
        '<div class="nm">' + t.name + '</div><div class="cost">⚡' + t.cost + '</div><div class="cd"></div>';
      el._spr = el.querySelector('canvas.spr');
      el.addEventListener('pointerdown', function (e) { e.preventDefault(); tryDeploy(key); });
      host.appendChild(el);
      S.cardEls[key] = el;
    });
  }
  function tryDeploy(key) {
    if (!S.running || S.over) return;
    initAudio();
    var t = UNIT_TYPES[key];
    if (cardOrder().indexOf(key) < 0) return;                  // quân không có trong đội hình
    if (S.energy < t.cost) { flashHint('Chưa đủ năng lượng ⚡'); return; }
    S.energy -= t.cost;
    if (S.online) netSend('deploy', { k: key }); else spawnUnit('L', key);
    sfx('deploy');
    if (S.cardEls && S.cardEls[key]) S.cardEls[key].animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 200 });
  }

  // ---------- AI ----------
  function updateAI(dt) {
    var ai = S.ai, k = S.aiSkill, tune = S.aiTune; // tay nghề AI + thông số (rules.js aiTuning)
    ai.energy = Math.min(ENERGY_MAX, ai.energy + RULES.energyRate(S.time, S.overtime) * dt);
    ai.deployTmr -= dt; ai.fireTmr -= dt;
    if (ai.deployTmr <= 0) {
      // mối đe doạ = lính người chơi đi xa nhất (gần lâu đài AI nhất)
      var threat = null, tx0 = -1;
      for (var q = 0; q < S.units.length; q++) { var pu = S.units[q]; if (pu.side === 'L' && pu.hp > 0 && pu.x > tx0) { tx0 = pu.x; threat = pu.type; } }
      var costs = {}; CARD_ORDER.forEach(function (key) { costs[key] = UNIT_TYPES[key].cost; });
      // đặc công AI chỉ ra khi còn cột để phá và không quá 2 cái cùng lúc
      var nDig = 0; for (var q3 = 0; q3 < S.units.length; q3++) if (S.units[q3].side === 'R' && S.units[q3].ug) nDig++;
      var opts = (S.aiDeck || CARD_ORDER).filter(function (key) { return !(nDig >= 2 && key === 'sapper'); });
      var choice;
      if (ai.want && opts.indexOf(ai.want) >= 0) choice = costs[ai.want] <= ai.energy ? { pick: ai.want } : { wait: true, want: ai.want };
      else choice = RULES.aiPick(opts, ai.energy, threat, k, costs, null, tune.plan);
      ai.want = choice.want || null;
      if (choice.pick) { ai.energy -= UNIT_TYPES[choice.pick].cost; spawnUnit('R', choice.pick); }
      ai.deployTmr = choice.wait ? 0.4 : rand(tune.deploy[0], tune.deploy[1]);   // màn thấp: ra lính chậm, phí năng lượng ở trần
    }
    // Đặc công người chơi: mỗi cái AI quyết một lần có "săn" không (màn cao hay săn hơn) và
    // chỉ bắn MỘT phát xuống đất. Như người chơi, AI chỉ bắn được 60% sân phía mình
    // ⇒ đặc công đã luồn sang dưới đất địch thì an toàn. Mục tiêu: màn 1 ~10% bị sập, màn 20 ~50%.
    var dig = null;
    if (S.field) for (var q2 = 0; q2 < S.units.length; q2++) {
      var su = S.units[q2];
      if (su.side !== 'L' || !su.ug || su.hp <= 0) continue;
      if (!su.aiSeen) {
        su.aiSeen = true; su.aiHunt = rand(0, 1) < 0.2 + 0.45 * k;
        if (su.aiHunt) ai.fireTmr = Math.min(ai.fireTmr, rand(0.4, 1.5 - 0.8 * k));
      }
      if (su.aiHunt && !su.aiShot && su.x <= W * 0.6 && (!dig || su.x > dig.x)) dig = su;
    }
    // Khinh khí cầu: như người chơi, AI chỉ ngắm được 60% sân phía mình; mỗi quả quyết một lần có tranh không.
    var bl = S.balloon;
    if (bl && bl.aiTry == null) { bl.aiTry = rand(0, 1) < 0.2 + 0.5 * k; }
    if (ai.fireTmr <= 0) {
      var scatter = brickW * tune.scatter; // màn 1 bắn trượt nhiều, màn 20 gần như trúng
      var fi = frontColumn(S.left);
      if (bl && bl.aiTry && !bl.aiShot && bl.x > W * 0.05 && bl.x < W * 0.6) {
        bl.aiShot = true;
        var px = bl.x, Tb = 0.6;
        for (var it = 0; it < 3; it++) { Tb = clamp(Math.abs(px - S.cannonE.x) / 360, 0.55, 1.5); px = bl.x + bl.dir * RULES.BALLOON.speed * Tb; }
        var es = 30 * Math.max(0.15, 1.2 - k);
        fireCannon('R', px + rand(-es, es), bl.y - 6 + rand(-es, es) * 0.6);
      } else if (dig) {
        // bắn xuống đất ngay trên đầu hầm, đón đầu theo tốc độ đào
        dig.aiShot = true;
        var T = clamp(Math.abs(dig.x - S.cannonE.x) / 360, 0.55, 1.5);
        var lead = dig.ph === 'tunnel' ? dig.dir * dig.t.speed * T : 0;
        var ds = brickW * (3.2 - 1.4 * k);
        fireCannon('R', Math.min(W * 0.6, dig.x + lead + rand(-ds, ds)), groundY);
      } else if (S.outL && bricks(S.outL) > 0 && rand(0, 1) < tune.outpost) {
        var oc = S.outL.cols[frontColumn(S.outL)];
        fireCannon('R', oc.x + brickW / 2 + rand(-scatter, scatter), groundY - oc.bricks.length * brickH * rand(0.3, 1.05));
      } else if (fi >= 0) {
        var col = S.left.cols[fi];
        var tx = col.x + brickW / 2 + rand(-scatter, scatter);
        var ty = groundY - (col.bricks.length) * brickH * rand(0.35, 0.95);
        fireCannon('R', tx, ty);
      }
      ai.fireTmr = rand(tune.fire[0], tune.fire[1]);
    }
  }

  // ---------- update ----------
  function update(dt) {
    if (!S.running || S.over) return;
    S.time -= dt; if (S.time < 0) S.time = 0;
    S.energy = Math.min(ENERGY_MAX, S.energy + RULES.energyRate(S.time, S.overtime) * dt);
    if (!S.overtime && !S.finalRush && S.time <= RULES.FINAL_SECS) { S.finalRush = true; flashHint('⚡ x2 NĂNG LƯỢNG — 15 giây cuối!'); }
    S.cannonCd = Math.max(0, S.cannonCd - dt);
    if (S.comboTmr > 0) { S.comboTmr -= dt; if (S.comboTmr <= 0) S.combo = 0; }
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 24);
    updateAI(dt);
    updateBalloon(dt);
    settleBricks(dt);
    animUnits(dt);


    // ---- cannonballs ----
    for (var i = S.balls.length - 1; i >= 0; i--) {
      var ball = S.balls[i];
      var steps = 3; var sdt = dt / steps; var gone = false;
      for (var s = 0; s < steps && !gone; s++) {
        ball.vy += GRAV * sdt; ball.x += ball.vx * sdt; ball.y += ball.vy * sdt; ball.life -= sdt;
        var tside = other(ball.side);
        if (ball.kind === 'cannon' && S.balloon && hitBalloon(ball)) { gone = true; break; }
        if (S.field && !ball.gHit) hitGuardsByBall(ball, tside);
        // Chạm (bán kính nhỏ) rồi mới nổ (bán kính hr): đạn lớn / bom phá không nổ sớm khi sượt qua đỉnh tiền đồn.
        var contact = ball.r + brickW * (ball.kind === 'bomb' ? 0.5 : 0.6);
        if (ball.hr) contact = Math.min(contact, ball.hr);
        var res = touchForts(tside, ball.x, ball.y, contact) ? hitForts(tside, ball.x, ball.y, ball.dmg, Math.max(contact, ball.hr || 0)) : { touched: 0, destroyed: 0 };
        if (res.touched > 0) {
          var big = ball.kind !== 'bomb', boomR = ball.hr || 20;
          puff(ball.x, ball.y, '#ffd98a', big ? 16 : 10, 220); S.shake = Math.max(S.shake, ball.big ? 13 : big ? 9 : 5); sfx('boom');
          if (ball.hr && ball.hr > 26) shockwave(ball.x, ball.y, boomR);
          blastUnits(ball, tside);
          if (ball.side === 'L') scoreHit(ball.x, ball.y, res.destroyed, ball.kind === 'cannon', ball.shot);
          else floatText(ball.x, ball.y - 10, big ? 'BÙM!' : '💥', '#ffd34d');
          gone = true;
        } else if (ball.y >= groundY - 2) {
          var caved = S.field ? caveIn(ball.x, tside, ball.side) : 0;
          puff(ball.x, groundY, '#caa66a', 10, 120); S.shake = Math.max(S.shake, 4);
          if (ball.hr && ball.hr > 26) shockwave(ball.x, groundY - 4, ball.hr);
          var hitU = blastUnits(ball, tside);
          if (caved || hitU) sfx('boom');
          else if (ball.side === 'L' && ball.kind === 'cannon' && !ball.gHit) {
            // đạn chùm: chỉ mất combo khi cả 3 viên của phát đó đều trượt xuống đất
            if (ball.ammo !== 'scatter') resetCombo();
            else {
              if (S.missShot !== ball.shot) { S.missShot = ball.shot; S.missN = 0; }
              if (++S.missN >= RULES.AMMO.scatter.n) resetCombo();
            }
          }
          gone = true;
        }
        else if (ball.x < -30 || ball.x > W + 30 || ball.life <= 0) gone = true;
      }
      if (gone) S.balls.splice(i, 1);
    }

    // ---- units ----
    for (var u = S.units.length - 1; u >= 0; u--) {
      var un = S.units[u];
      if (un.hp <= 0) { killUnit(un); S.units.splice(u, 1); continue; }
      un.cd = Math.max(0, un.cd - dt); un.bob += dt * 8;
      if (un.t.kind === 'sapper') { updateSapper(un, dt); continue; }
      // tiền đồn còn đứng thì phải phá nó trước rồi mới tới lâu đài
      var enemyCastle = frontFort(other(un.side));

      // artillery (bomber): march to standoff range, then lob bombs at the castle
      if (un.t.kind === 'artillery') {
        var afi = frontColumn(enemyCastle);
        var acx = afi >= 0 ? (un.side === 'L' ? enemyCastle.cols[afi].x : enemyCastle.cols[afi].x + brickW) : (un.side === 'L' ? W : 0);
        if (Math.abs(acx - un.x) <= un.t.range && afi >= 0) {
          if (un.cd <= 0) {
            un.cd = un.t.atkCd; un.atkT = 0;
            var acol = enemyCastle.cols[afi];
            var ty2 = acol.bricks.length ? acol.bricks[acol.bricks.length - 1].y : groundY - brickH;
            lobBomb(un, acol.x + brickW / 2, ty2 + brickH / 2);
          }
        } else un.x += un.dir * un.t.speed * dt;
        continue;
      }

      // find nearest opposing unit ahead
      var foe = null, foeDist = 1e9;
      for (var v = 0; v < S.units.length; v++) {
        var o = S.units[v]; if (o.side === un.side || o.hp <= 0 || o.ug) continue;   // dưới hầm: không với tới
        var d = (o.x - un.x) * un.dir; // ahead if positive
        if (d >= -un.t.r && d < foeDist) { foeDist = d; foe = o; }
      }
      var reach = un.t.kind === 'ranged' ? un.t.range : (un.t.r + 14);

      if (foe && foeDist <= reach) {
        // engage foe
        if (un.cd <= 0) {
          un.cd = un.t.atkCd; un.atkT = 0;
          if (un.t.kind === 'ranged') shootArrow(un, foe.x, foe.y);
          else { foe.hp -= un.t.dmg; puff((un.x + foe.x) / 2, un.y, '#fff2', 4, 60); }
        }
      } else {
        // advance toward enemy castle
        var fi = frontColumn(enemyCastle);
        var castleFrontX = fi >= 0 ? (un.side === 'L' ? enemyCastle.cols[fi].x : enemyCastle.cols[fi].x + brickW) : (un.side === 'L' ? W : 0);
        var distCastle = (castleFrontX - un.x) * un.dir;
        if (distCastle <= reach && fi >= 0) {
          if (un.cd <= 0) {
            un.cd = un.t.atkCd; un.atkT = 0;
            if (un.t.kind === 'ranged') { var col = enemyCastle.cols[fi]; shootArrowAtCastle(un, col.x + brickW / 2, col.bricks.length ? col.bricks[col.bricks.length - 1].y + brickH / 2 : groundY); }
            else { damageColumnBase(enemyCastle, fi, un.t.dmg); puff(castleFrontX, groundY - brickH, '#fff3', 5, 70); }
          }
        } else {
          un.x += un.dir * un.t.speed * dt;
        }
      }
    }

    // ---- arrows ----
    for (var a = S.arrows.length - 1; a >= 0; a--) {
      var ar = S.arrows[a];
      ar.vy += GRAV * 0.35 * dt; ar.x += ar.vx * dt; ar.y += ar.vy * dt; ar.life -= dt;
      var hitUnit = false;
      if (ar.targetUnit) {
        for (var w = 0; w < S.units.length; w++) {
          var tu = S.units[w]; if (tu.side === ar.side || tu.hp <= 0 || tu.ug) continue;
          if (Math.abs(tu.x - ar.x) < tu.t.r && Math.abs(tu.y - ar.y) < tu.t.r) { tu.hp -= ar.dmg; puff(ar.x, ar.y, '#fff', 4, 60); hitUnit = true; break; }
        }
        // lính gác trên tháp (thân cao ~26px tính từ chân)
        if (!hitUnit && S.guards) for (var gi = 0; gi < S.guards.length; gi++) {
          var gg = S.guards[gi]; if (gg.side === ar.side || !gg.alive) continue;
          if (Math.abs(gg.x - ar.x) < 8 && ar.y > gg.y - 28 * GUARD_S && ar.y < gg.y + 2) {
            gg.hp -= ar.dmg; puff(ar.x, ar.y, '#fff', 4, 60); hitUnit = true;
            if (gg.hp <= 0 && ar.side === 'L') { S.score += 20; floatText(gg.x, gg.y - 34, 'HẠ LÍNH GÁC +20', '#fff3a0'); }
            break;
          }
        }
      } else {
        var ares = hitForts(other(ar.side), ar.x, ar.y, ar.dmg, brickW * 0.5);
        if (ares.touched > 0) { puff(ar.x, ar.y, '#ffd98a', 4, 80); if (ar.side === 'L' && ares.destroyed) S.score += ares.destroyed * 10; hitUnit = true; }
      }
      if (hitUnit || ar.y >= groundY || ar.x < -20 || ar.x > W + 20 || ar.life <= 0) S.arrows.splice(a, 1);
    }

    if (S.field) updateGuards(dt);
    stepFx(dt);

    // ---- win check ----
    var hpL = castleHP(S.left), hpR = castleHP(S.right);
    S.hpL = hpL; S.hpR = hpR;
    if (hpR <= 0.0001) endGame('win', true);
    else if (hpL <= 0.0001) endGame('lose', true);
    else if (S.overtime) {
      var bl = bricks(S.left), br = bricks(S.right);
      var r = RULES.resolveOvertime({ lostL: S.otStart.L - bl, lostR: S.otStart.R - br, bricksL: bl, bricksR: br,
        hpSumL: brickHpSum(S.left), hpSumR: brickHpSum(S.right), timeLeft: S.time });
      if (r) endGame(r, false);
    } else if (S.time <= 0) {
      var tr = RULES.resolveTimeUp(bricks(S.left), bricks(S.right));
      if (tr === 'overtime') {
        S.overtime = true; S.overtimeUsed = true; S.time = RULES.OT_SECS; S.bigL = S.bigR = 0;
        S.otStart = { L: bricks(S.left), R: bricks(S.right) };
        flashHint('⏱️ HIỆP PHỤ x3 ⚡ — mất gạch trước là thua!');
      } else endGame(tr, false);
    }
  }

  // ---- dùng chung cho đấu máy + online: gạch rơi, hạt, chữ nổi, hoạt ảnh lính ----
  function settleBricks(dt) {
    forts().forEach(function (c) {
      c.cols.forEach(function (col) {
        for (var j = 0; j < col.bricks.length; j++) {
          var b = col.bricks[j];
          var target = groundY - (j + 1) * brickH;
          if (b.y < target - 0.5) {
            b.vy += GRAV * dt; b.y += b.vy * dt;
            if (b.y >= target) { b.y = target; if (b.vy > 200) { puff(col.x + brickW / 2, target + brickH / 2, '#00000030', 3, 40); } b.vy = 0; }
          } else { b.y = target; b.vy = 0; }
          if (b.flash > 0) b.flash -= dt;
        }
      });
    });
  }
  function stepFx(dt) {
    for (var p = S.parts.length - 1; p >= 0; p--) {
      var pt = S.parts[p]; pt.life -= dt; if (pt.g) pt.vy += GRAV * 0.6 * dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; if (pt.rot != null) pt.rot += pt.vr * dt;
      // mảnh gạch nảy nhẹ trên mặt đất rồi nằm lại một lúc
      if (pt.chunk && pt.y > groundY - pt.s / 2) { pt.y = groundY - pt.s / 2; pt.vy *= -0.3; pt.vx *= 0.55; pt.vr *= 0.5; }
      if (pt.life <= 0) S.parts.splice(p, 1);
    }
    S.recoilL = Math.max(0, (S.recoilL || 0) - dt * 4); S.recoilR = Math.max(0, (S.recoilR || 0) - dt * 4);
    if (S.rings) for (var q = S.rings.length - 1; q >= 0; q--) { S.rings[q].life -= dt; if (S.rings[q].life <= 0) S.rings.splice(q, 1); }
    for (var f = S.floats.length - 1; f >= 0; f--) { var fl = S.floats[f]; fl.life -= dt; fl.y -= 30 * dt; if (fl.life <= 0) S.floats.splice(f, 1); }
    for (var d = S.dead.length - 1; d >= 0; d--) { S.dead[d].t += dt * 1.5; if (S.dead[d].t >= 1) S.dead.splice(d, 1); }
  }
  // Hoạt ảnh: pha bước chân, thời gian từ đòn gần nhất, nháy khi trúng đòn.
  // Đấu máy tự suy "đang đi"/"trúng đòn" từ vị trí và máu; online thì applyNet đặt sẵn.
  function animUnits(dt) {
    for (var i = 0; i < S.units.length; i++) {
      var un = S.units[i];
      if (!S.online) {
        un.moving = Math.abs(un.x - un.px) > 0.01; un.px = un.x;
        if (un.hp < un.lastHp - 1e-6) un.hurt = 1;
        un.lastHp = un.hp;
      }
      if (un.moving) un.walk += dt * (un.type === 'giant' ? 6.5 : un.type === 'rusher' ? 10 : 9);
      un.atkT += dt; un.born += dt;
      if (un.hurt > 0) un.hurt = Math.max(0, un.hurt - dt * 6);
    }
  }
  function killUnit(un) {
    if (un.ug) {                       // đặc công chết dưới hầm: nổ bộc phá xong hoặc bị chôn
      if (un.tun) un.tun.active = false;
      if (!un.blown) puff(un.x, laneY(un.lane), '#7a5230', 10, 90);
      return;
    }
    puff(un.x, groundY - un.t.r, un.t.col, 12, 170);
    S.dead.push({ type: un.type, side: un.side, x: un.x, dir: un.dir, s: unitScale(un), t: 0 });
  }

  function bricks(c) { var n = 0; for (var i = 0; i < c.cols.length; i++) n += c.cols[i].bricks.length; return n; }
  function brickHpSum(c) { var n = 0; for (var i = 0; i < c.cols.length; i++) for (var j = 0; j < c.cols[i].bricks.length; j++) n += c.cols[i].bricks[j].hp; return n; }

  function shootArrow(un, tx, ty) {
    var T = 0.5; var vx = (tx - un.x) / T; var vy = (ty - un.y - 0.5 * (GRAV * 0.35) * T * T) / T;
    S.arrows.push({ side: un.side, x: un.x, y: un.y - un.t.r, vx: vx, vy: vy, dmg: un.t.dmg, life: 1.5, targetUnit: true });
  }
  function shootArrowAtCastle(un, tx, ty) {
    var T = clamp(Math.abs(tx - un.x) / 300, 0.35, 1.1); var vx = (tx - un.x) / T; var vy = (ty - un.y - 0.5 * (GRAV * 0.35) * T * T) / T;
    S.arrows.push({ side: un.side, x: un.x, y: un.y - un.t.r, vx: vx, vy: vy, dmg: un.t.dmg, life: 2, targetUnit: false });
  }

  // ---------- render ----------
  function drawCastle(c, flagCol) {
    for (var i = 0; i < c.cols.length; i++) {
      var col = c.cols[i];
      for (var j = 0; j < col.bricks.length; j++) {
        var b = col.bricks[j];
        var x = col.x, y = b.y;
        var t = Math.min(1, b.hp / (c.brickHp || BRICK_HP));
        // base stone colour, darker when damaged
        var sk = c.side === 'L' ? SKIN : RULES.SKINS.default;
        var base = sk[c.side];
        var shade = 0.55 + 0.45 * t;
        ctx.fillStyle = 'rgb(' + Math.round(base[0] * shade) + ',' + Math.round(base[1] * shade) + ',' + Math.round(base[2] * shade) + ')';
        roundRect(x + 1, y + 1, brickW - 2, brickH - 2, 3); ctx.fill();
        // mortar highlight
        ctx.fillStyle = sk.mortar; ctx.fillRect(x + 2, y + 2, brickW - 4, 2);
        skinDetail(sk.pattern, x, y);
        if (b.flash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (b.flash / 0.12 * 0.6) + ')'; roundRect(x + 1, y + 1, brickW - 2, brickH - 2, 3); ctx.fill(); }
      }
      // flag on the middle (tallest) column — tiền đồn không cắm cờ (lính gác đứng trên đỉnh)
      if (!c.outpost && i === ((c.cols.length - 1) >> 1) && col.bricks.length) {
        var topY = col.bricks[col.bricks.length - 1].y;
        var fx = col.x + brickW / 2;
        ctx.strokeStyle = '#5b4636'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(fx, topY); ctx.lineTo(fx, topY - 20); ctx.stroke();
        ctx.fillStyle = flagCol; ctx.beginPath(); ctx.moveTo(fx, topY - 20); ctx.lineTo(fx + 14, topY - 16); ctx.lineTo(fx, topY - 12); ctx.closePath(); ctx.fill();
      }
    }
  }
  // Hoạ tiết skin: chỉ vẽ trong ô gạch, không đổi hitbox.
  function skinDetail(pat, x, y) {
    if (pat === 'ice') {
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(x + brickW * 0.25, y + 3); ctx.lineTo(x + brickW * 0.45, y + brickH * 0.6); ctx.lineTo(x + brickW * 0.7, y + brickH - 3); ctx.stroke();
    } else if (pat === 'redstone') {
      ctx.fillStyle = 'rgba(255,90,40,.55)'; ctx.fillRect(x + brickW * 0.3, y + brickH * 0.45, 3, 3); ctx.fillRect(x + brickW * 0.65, y + brickH * 0.25, 2, 2);
    } else if (pat === 'bamboo') {
      ctx.fillStyle = 'rgba(60,80,20,.45)'; ctx.fillRect(x + brickW * 0.33, y + 1, 1.5, brickH - 2); ctx.fillRect(x + brickW * 0.66, y + 1, 1.5, brickH - 2);
      ctx.fillRect(x + 1, y + brickH * 0.5, brickW - 2, 1);
    }
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  var SPR_H = { knight: 35, rusher: 41, archer: 33, bomber: 34, giant: 48 };
  // Một object tuỳ chọn dùng lại cho mọi lần CastleSprites.draw trong khung (draw đọc xong là thôi,
  // không giữ lại) — luật build.md: không cấp phát trong vòng render.
  var SPR = {};
  function spr(x, y, s, dir, team, walk, moving, atk, hurt, t, dead, lean) {
    SPR.x = x; SPR.y = y; SPR.s = s; SPR.dir = dir; SPR.team = team; SPR.walk = walk; SPR.moving = moving;
    SPR.atk = atk; SPR.hurt = hurt; SPR.t = t; SPR.dead = dead; SPR.lean = lean; return SPR;
  }
  function unitScale(un) { return un.t.r / 13; }
  function drawUnit(un) {
    if (window.CastleSprites) {
      var s = unitScale(un);
      // vừa ra quân: bật lên từ mặt đất
      var pop = un.born < 0.25 ? 0.6 + 0.4 * Math.sin(un.born / 0.25 * Math.PI / 2) : 1;
      CastleSprites.draw(ctx, un.type, spr(un.x, groundY, s * pop, un.dir, un.side, un.walk, un.moving, un.atkT, un.hurt, TNOW + un.bob, 0, 0));
      var bw = 13 * s + 6, top = groundY - SPR_H[un.type] * s - 7, hpf = clamp(un.hp / un.hpMax, 0, 1);
      ctx.fillStyle = '#0008'; ctx.fillRect(un.x - bw / 2 - 1, top - 1, bw + 2, 5);
      ctx.fillStyle = un.side === 'L' ? (hpf > 0.4 ? '#7fe08a' : '#ffce54') : (hpf > 0.4 ? '#ff7a6b' : '#ffb35c');
      ctx.fillRect(un.x - bw / 2, top, bw * hpf, 3);
      return;
    }
    var bobY = Math.sin(un.bob) * 2;
    var x = un.x, y = un.y + bobY, r = un.t.r;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(x, groundY + 2, r * 0.9, r * 0.35, 0, 0, 6.29); ctx.fill();
    // body
    ctx.fillStyle = un.side === 'L' ? un.t.col : shiftRed(un.t.col);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
    ctx.strokeStyle = un.side === 'L' ? '#2b6fae' : '#a83232'; ctx.lineWidth = 2.5; ctx.stroke();
    // icon
    ctx.font = (r * 1.25 | 0) + 'px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(un.t.ic, x, y + 1);
    // hp pip
    var hpw = r * 1.6, hp = un.hp / un.hpMax;
    ctx.fillStyle = '#0007'; ctx.fillRect(x - hpw / 2, y - r - 7, hpw, 4);
    ctx.fillStyle = hp > 0.4 ? '#7fe08a' : '#ff6b6b'; ctx.fillRect(x - hpw / 2, y - r - 7, hpw * hp, 4);
  }
  function shiftRed(hex) { return hex; }

  var FRAME_DT = 0.016;
  // Tuỳ chọn vẽ đất/lâu đài dùng lại mỗi khung. cache:true ⇒ castle-art nướng phần tĩnh của
  // lâu đài ra canvas phụ, chỉ vẽ lại khi gạch đổi (V2 trong wiki docs/castle-render-performance.md).
  var GO = { forts: [] }, FO = { cache: true };
  function drawFortOf(c, theme, team, night) {
    FO.theme = theme; FO.team = team; FO.bw = brickW; FO.bh = brickH; FO.groundY = groundY; FO.t = TNOW; FO.night = night; FO.k = DPR * VS;
    ART.drawFort(ctx, c, FO);
  }
  function render() {
    ctx.save();
    var arena = (S && S.arena) || 'meadow', night = ART && ART.ARENA[arena] && ART.ARENA[arena].night;
    // trời + phông nền (toạ độ màn hình; chân trời trùng mặt đất của thế giới)
    ART.drawSky(ctx, arena, SW, SH, VY + groundY * VS, TNOW, DPR);
    // rung màn hình: tổng sin mượt, không random từng khung (art/juice.md)
    if (S && S.shake > 0.3) ctx.translate(Math.sin(TNOW * 53) * S.shake * 0.75, Math.cos(TNOW * 41) * S.shake * 0.75);
    ctx.translate(VX, VY); ctx.scale(VS, VS);
    ART.setup(brickW, brickH, DPR * VS);
    GO.x0 = -VX / VS - 60; GO.x1 = (SW - VX) / VS + 60; GO.groundY = groundY; GO.UG = UG; GO.bw = brickW;
    GO.forts.length = 0; if (S && S.left) GO.forts.push(S.left, S.right);
    ART.drawGround(ctx, arena, GO);

    if (S) {
      if (S.field) drawTunnels();
      drawFortOf(S.left, S.themeL || 'default', 'L', night);
      drawFortOf(S.right, S.themeR || 'default', 'R', night);
      if (S.outL) { drawFortOf(S.outL, S.themeL || 'default', 'L', night); drawFortOf(S.outR, S.themeR || 'default', 'R', night); }
      if (S.field) for (var gi = 0; gi < S.guards.length; gi++) drawGuard(S.guards[gi]);
      // đại bác trên giàn gỗ (nòng người chơi bám theo tay ngắm / phát gần nhất)
      var pAng = S.aim ? Math.atan2(S.aim.y - S.cannonP.y, S.aim.x - S.cannonP.x) : (S.aimAngle != null ? S.aimAngle : -0.85);
      ART.drawCannon(ctx, S.cannonP, { team: 'L', angle: pAng, cdFrac: S.cannonCd > 0 ? clamp(S.cannonCd / (S.online ? CANNON_CD : cannonCd('L')), 0, 1) : 0,
        recoil: S.recoilL || 0, fort: S.left, bw: brickW, groundY: groundY, big: S.bigL > 0 });
      ART.drawCannon(ctx, S.cannonE, { team: 'R', angle: S.aimAngleE != null ? S.aimAngleE : -2.25, cdFrac: 0,
        recoil: S.recoilR || 0, fort: S.right, bw: brickW, groundY: groundY, big: S.bigR > 0 });
      if (S.bigL > 0) { ctx.font = '900 11px -apple-system,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd24a'; ctx.strokeStyle = '#1d1626'; ctx.lineWidth = 3;
        ctx.strokeText('💣x' + S.bigL, S.cannonP.x, S.cannonP.y - 22); ctx.fillText('💣x' + S.bigL, S.cannonP.x, S.cannonP.y - 22); }
      if (S.balloon) drawBalloon(S.balloon);
      for (var di = 0; di < S.dead.length; di++) {
        var d = S.dead[di];
        CastleSprites.draw(ctx, d.type, spr(d.x, d.y != null ? d.y : groundY, d.s, d.dir, d.side, 0, false, 9, 0, TNOW, d.t, 0));
      }
      for (var ui = 0; ui < S.units.length; ui++) if (!S.units[ui].ug) drawUnit(S.units[ui]);
      if (S.aim && S.running && !S.over) drawAimPreview();
      // arrows
      ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 2.5;
      for (var ai = 0; ai < S.arrows.length; ai++) {
        var ar = S.arrows[ai];
        ctx.save(); ctx.translate(ar.x, ar.y); ctx.rotate(Math.atan2(ar.vy, ar.vx)); ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(6, 0); ctx.stroke();
        ctx.fillStyle = '#3a2a1a'; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(2, -3); ctx.lineTo(2, 3); ctx.fill(); ctx.restore();
      }
      for (var bi = 0; bi < S.balls.length; bi++) drawBall(S.balls[bi]);
      // vòng sóng nổ
      if (S.rings) for (var ri = 0; ri < S.rings.length; ri++) {
        var r = S.rings[ri], k = 1 - r.life / r.max; ctx.globalAlpha = (1 - k) * 0.8; ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 3 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r + (r.R - r.r) * k, 0, 6.29); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // particles: mảnh gạch xoay có viền, bụi/khói là ô vuông mờ
      for (var pi = 0; pi < S.parts.length; pi++) {
        var p = S.parts[pi];
        ctx.globalAlpha = clamp(p.life * 2, 0, 1); ctx.fillStyle = p.col;
        if (p.rot != null) {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          if (p.chunk) { ctx.fillStyle = '#1d1626'; ctx.fillRect(-p.s / 2 - 1, -p.s * 0.35 - 1, p.s + 2, p.s * 0.7 + 2); ctx.fillStyle = p.col; }
          ctx.fillRect(-p.s / 2, -p.s * 0.35, p.s, p.s * 0.7); ctx.restore();
        } else ctx.fillRect(p.x, p.y, p.s, p.s);
      }
      ctx.globalAlpha = 1;
      ART.stepFx(ctx, FRAME_DT, groundY);
      // floats
      if (S.floats.length) { ctx.font = '900 17px -apple-system,sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3.5; }
      for (var fi = 0; fi < S.floats.length; fi++) {
        var f = S.floats[fi];
        ctx.globalAlpha = clamp(f.life, 0, 1);
        ctx.strokeStyle = 'rgba(29,22,38,.75)'; ctx.strokeText(f.txt, f.x, f.y); ctx.fillStyle = f.col; ctx.fillText(f.txt, f.x, f.y);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    ART.drawAmbient(ctx, arena, SW, SH, TNOW);
    drawHudText();
  }
  var GLOW = {}, LAMP = null;
  function glowOf(r) {
    var key = Math.round(r * 4);
    if (!GLOW[key]) { var g = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 2.2); g.addColorStop(0, 'rgba(255,170,60,.55)'); g.addColorStop(1, 'rgba(255,120,40,0)'); GLOW[key] = g; }
    return GLOW[key];
  }
  // Đạn: sắt có điểm sáng; đạn lớn rực cam; bom phá có ngòi cháy; bom của pháo thủ tím.
  function drawBall(b) {
    var isBomb = b.kind === 'bomb' || b.ammo === 'bomb';
    if (b.big) { ctx.save(); ctx.translate(b.x, b.y); ctx.fillStyle = glowOf(b.r); ctx.beginPath(); ctx.arc(0, 0, b.r * 2.2, 0, 6.29); ctx.fill(); ctx.restore(); }
    ctx.fillStyle = '#1d1626'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 1.2, 0, 6.29); ctx.fill();
    ctx.fillStyle = b.kind === 'bomb' ? '#33204d' : b.big ? '#5a2a1a' : '#2b2b33'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.29); ctx.fill();
    ctx.fillStyle = b.kind === 'bomb' ? '#7a52a8' : b.big ? '#ff9a4a' : '#6a6a7a'; ctx.beginPath(); ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.35, 0, 6.29); ctx.fill();
    if (isBomb) {
      ctx.strokeStyle = '#ffce54'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(b.x, b.y - b.r); ctx.lineTo(b.x + 3, b.y - b.r - 4); ctx.stroke();
      ctx.fillStyle = (TNOW * 12 | 0) % 2 ? '#fff3a0' : '#ff7a2f'; ctx.beginPath(); ctx.arc(b.x + 3, b.y - b.r - 4.5, 1.8, 0, 6.29); ctx.fill();
    }
  }
  // ---------- dải đất cắt lớp + hầm ----------
  // Sỏi đá cố định theo toạ độ (băm số) để không nhấp nháy giữa các khung hình.
  function hash(n) { var x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }
  function drawTunnels() {
    var th = tunH();
    for (var i = 0; i < S.tunnels.length; i++) {
      var t = S.tunnels[i], y = laneY(t.lane), a = Math.min(t.x0, t.x1), b = Math.max(t.x0, t.x1);
      ctx.fillStyle = t.active ? '#2e1d10' : 'rgba(46,29,16,.75)';
      ctx.fillRect(t.x0 - th * 0.42, groundY + 2, th * 0.84, y - groundY);           // giếng đào xuống
      roundRect(a - th * 0.45, y - th / 2, b - a + th * 0.9, th, th * 0.45); ctx.fill();
      // cột chống bằng gỗ
      ctx.fillStyle = '#a7743f';
      for (var x = a + 12; x < b - 4; x += 22) { ctx.fillRect(x, y - th / 2 + 1, 2, th - 2); ctx.fillRect(x - 3, y - th / 2 + 1, 8, 2); }
      // đoạn bị đạn làm sập: đất đá lấp kín
      for (var c = 0; c < t.caves.length; c++) {
        ctx.fillStyle = '#6b4626';
        for (var k = 0; k < 5; k++) { ctx.beginPath(); ctx.arc(t.caves[c] + (k - 2) * th * 0.35, y + hash(c * 7 + k) * 4 - 2, th * 0.38, 0, 6.29); ctx.fill(); }
      }
      if (t.blown) {   // hố bộc phá ở đầu hầm
        ctx.fillStyle = '#3a2412'; ctx.beginPath(); ctx.ellipse(t.x1, groundY + 3, brickW * 0.9, 6, 0, 0, Math.PI); ctx.fill();
      }
    }
    // đặc công đang dưới hầm
    for (var u = 0; u < S.units.length; u++) {
      var un = S.units[u]; if (!un.ug || un.hp <= 0) continue;
      var floor = laneY(un.lane) + th / 2 - 1;
      var fy = un.ph === 'dig' ? groundY + (floor - groundY) * un.depth : floor;
      // đèn pin trước mặt
      if (!LAMP) { LAMP = ctx.createRadialGradient(0, 0, 1, 0, 0, 22); LAMP.addColorStop(0, 'rgba(255,230,150,.45)'); LAMP.addColorStop(1, 'rgba(255,230,150,0)'); }
      ctx.save(); ctx.translate(un.x + un.dir * 10, fy - 7); ctx.fillStyle = LAMP; ctx.fillRect(-30 - un.dir * 10, -23, 60, 34); ctx.restore();
      if (window.CastleSprites) CastleSprites.draw(ctx, 'sapper', spr(un.x, fy, (th - 2) / 30, un.dir, un.side, un.walk, un.ph === 'tunnel',
        un.ph === 'tunnel' ? 9 : un.atkT, un.hurt, TNOW + un.bob, 0, un.ph === 'tunnel' ? 0.45 : 0));
      if (un.ph === 'plant') {   // bộc phá đang cháy ngòi
        var bl = (TNOW * 10 | 0) % 2 === 0;
        ctx.fillStyle = '#c0392b'; ctx.fillRect(un.x + un.dir * 6 - 3, fy - 8, 6, 8);
        ctx.fillStyle = bl ? '#ffde59' : '#ff7a2f'; ctx.beginPath(); ctx.arc(un.x + un.dir * 6, fy - 10, 2.2, 0, 6.29); ctx.fill();
      }
    }
  }
  function drawGuard(g) {
    if (!g.alive || !window.CastleSprites) return;
    var pop = g.born < 0.3 ? 0.5 + 0.5 * (g.born / 0.3) : 1;
    CastleSprites.draw(ctx, 'archer', spr(g.x, g.y, GUARD_S * pop, g.dir, g.side, 0, false, g.atkT, g.hurt, TNOW + g.ci * 0.7, 0, 0));
    if (g.hp < g.hpMax) {
      var bw = 16, top = g.y - 36 * GUARD_S, f = clamp(g.hp / g.hpMax, 0, 1);
      ctx.fillStyle = '#0008'; ctx.fillRect(g.x - bw / 2 - 1, top - 1, bw + 2, 4);
      ctx.fillStyle = g.side === 'L' ? '#7fe08a' : '#ff7a6b'; ctx.fillRect(g.x - bw / 2, top, bw * f, 2);
    }
  }
  function drawAimPreview() {
    var a = S.aim; if (a.x < W * 0.4) return;
    var src = S.cannonP;
    var tx = clamp(a.x, brickW, W - brickW), ty = clamp(a.y, 10, groundY);
    var T = clamp(Math.abs(tx - src.x) / 360, 0.55, 1.5);
    var vx = (tx - src.x) / T, vy = (ty - src.y - 0.5 * GRAV * T * T) / T;
    var x = src.x, y = src.y, dtp = 0.032;
    ctx.fillStyle = '#ffffff';
    for (var i = 0; i < 46; i++) {
      vy += GRAV * dtp; x += vx * dtp; y += vy * dtp;
      if (y >= groundY || x < 0 || x > W) break;
      if (i % 2 === 0) { ctx.globalAlpha = clamp(1 - i / 46, 0.12, 0.7); ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 6.29); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = S.cannonCd > 0 ? '#ff7a7a' : '#ffce54'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tx, ty, 11, 0, 6.29); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tx - 15, ty); ctx.lineTo(tx + 15, ty); ctx.moveTo(tx, ty - 15); ctx.lineTo(tx, ty + 15); ctx.stroke();
  }
  // Băng rôn đấu trường đầu trận: trượt vào (easeOutBack), giữ, mờ đi.
  function showArenaBanner() { S.intro = 2.2; }
  function drawArenaBanner() {
    var t = 2.2 - S.intro, inK = clamp(t / 0.35, 0, 1), outK = clamp(S.intro / 0.4, 0, 1);
    var e = 1 + 2.70158 * Math.pow(inK - 1, 3) + 1.70158 * Math.pow(inK - 1, 2);   // easeOutBack
    var y = SH * 0.3, x = SW / 2 + (1 - e) * -SW * 0.6;
    ctx.save(); ctx.globalAlpha = outK; ctx.translate(x, y);
    ctx.fillStyle = 'rgba(29,22,38,.82)'; ctx.beginPath(); ctx.moveTo(-150, -30); ctx.lineTo(150, -30); ctx.lineTo(136, 0); ctx.lineTo(150, 30); ctx.lineTo(-150, 30); ctx.lineTo(-136, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 11px -apple-system,sans-serif';
    var idx = RULES.ARENAS.map(function (a) { return a.id; }).indexOf(S.arena) + 1;
    ctx.fillText(S.mode === 'standard' ? 'ĐẤU CHUẨN · ĐẤU TRƯỜNG ' + idx : 'ĐẤU TRƯỜNG ' + idx + ' · ' + (RULES.isBoss(S.level) ? '👑 TRÙM MÀN ' : 'MÀN ') + S.level, 0, -13);
    ctx.fillStyle = '#fff'; ctx.font = '900 22px -apple-system,sans-serif'; ctx.fillText(String(S.arenaName || '').toUpperCase(), 0, 9);
    ctx.restore();
  }
  function drawHudText() {
    if (!S) return;
    if (S.intro > 0 && !S.online) drawArenaBanner();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.font = '900 16px -apple-system,sans-serif'; ctx.fillStyle = '#fff';
    var sTxt = '⭐ ' + S.score;
    if (S.online) { drawNetHud(); return; }
    ctx.strokeText(sTxt, SW / 2, 52); ctx.fillText(sTxt, SW / 2, 52);
    if (S.combo >= 2) { ctx.font = '900 13px -apple-system,sans-serif'; ctx.fillStyle = '#ffce54'; var cTxt = 'COMBO x' + S.combo + ' 🔥'; ctx.strokeText(cTxt, SW / 2, 73); ctx.fillText(cTxt, SW / 2, 73); }
    ctx.textAlign = 'left'; ctx.font = '800 12px -apple-system,sans-serif'; ctx.fillStyle = '#ffffffdd';
    ctx.strokeText('MÀN ' + S.level, 10, 52); ctx.fillText('MÀN ' + S.level, 10, 52);
  }

  // ---------- HUD sync ----------
  var hpPEl = document.getElementById('hpP'), hpEEl = document.getElementById('hpE'),
    timerEl = document.getElementById('timer'), energyEl = document.querySelector('#energy>i'),
    energyNumEl = document.getElementById('energyNum');
  // Chỉ ghi DOM khi giá trị hiển thị đổi — trước đây ghi 5 thuộc tính + 7 classList mỗi khung
  // ⇒ trình duyệt tính lại style mỗi khung (wiki docs/castle-render-performance.md, V5).
  var HUD = { hpL: -1, hpR: -1, tm: -1, warn: null, en: -1, enN: -1 };
  function syncHUD() {
    var q = Math.round(clamp(S.hpL, 0, 1) * 1000);
    if (q !== HUD.hpL) { HUD.hpL = q; hpPEl.style.width = (q / 10) + '%'; }
    q = Math.round(clamp(S.hpR, 0, 1) * 1000);
    if (q !== HUD.hpR) { HUD.hpR = q; hpEEl.style.width = (q / 10) + '%'; }
    var ss = Math.ceil(S.time); q = ss * 2 + (S.overtime ? 1 : 0);
    if (q !== HUD.tm) { HUD.tm = q; timerEl.textContent = (S.overtime ? 'HP ' : '') + Math.floor(ss / 60) + ':' + (ss % 60 < 10 ? '0' : '') + (ss % 60); }
    var warn = S.time <= 10;
    if (warn !== HUD.warn) { HUD.warn = warn; timerEl.classList.toggle('warn', warn); }
    q = Math.round(S.energy / ENERGY_MAX * 1000);
    if (q !== HUD.en) { HUD.en = q; energyEl.style.width = (q / 10) + '%'; }
    q = Math.floor(S.energy);
    if (q !== HUD.enN) { HUD.enN = q; energyNumEl.textContent = q + ' / ' + ENERGY_MAX; }
    for (var k in S.cardEls) {
      var el = S.cardEls[k], ready = S.energy >= UNIT_TYPES[k].cost;
      if (el._ready !== ready) { el._ready = ready; el.classList.toggle('disabled', !ready); }
    }
  }


  // ═════════════════════════ ĐẤU ONLINE 1v1 ═════════════════════════
  // Server (server/room.js, 30Hz) là nguồn chân lý. Client chỉ: gửi lệnh, áp state,
  // vẽ mượt. Mỗi người LUÔN thấy lâu đài mình bên trái: người ngồi ghế 'R' của
  // server được lật toạ độ x (x' = W - x) và đổi tên bên — nên toàn bộ phần vẽ
  // của chế độ đấu máy dùng lại nguyên vẹn, "L" ở client luôn là "tôi".
  var NET = null;   // { room, side, st, phase, units:{}, balls:{}, arrows:{}, searchT, gotEnd }
  var PVP_W = parseInt(lsGet('cb_pvp_w', '0'), 10) || 0, PVP_L = parseInt(lsGet('cb_pvp_l', '0'), 10) || 0;
  function netFlip() { return NET && NET.side === 'R'; }
  function netX(x) { return netFlip() ? SIM.WORLD.W - x : x; }               // server ⇄ client (tự nghịch đảo)
  function netSide(sd) { return netFlip() ? (sd === 'L' ? 'R' : 'L') : sd; }  // server → client
  function netSend(n, d) { if (NET && NET.room) NET.room.send(n, d); }
  function oppSide() { return NET.side === 'L' ? 'R' : 'L'; }
  var matchOv = document.getElementById('matchOv'), matchTxt = document.getElementById('matchTxt'),
    matchSub = document.getElementById('matchSub'), inviteRow = document.getElementById('inviteRow');
  function playerName() {
    var el = document.getElementById('nameIn');
    var n = (el && el.value || '').trim().slice(0, 16);
    if (n) lsSet('cb_name', n);
    return n || lsGet('cb_name', '') || ('Lính ' + (100 + Math.floor(Math.random() * 900)));
  }

  function newOnlineGame() {
    S = {
      online: true, running: false, over: false, time: RULES.ROUND, energy: RULES.START_ENERGY, overtime: false, finalRush: false,
      cannonCd: 0, shake: 0, left: buildCastle('L'), right: buildCastle('R'),
      units: [], balls: [], arrows: [], parts: [], floats: [], dead: [],
      field: false, outL: null, outR: null, guards: [], tunnels: [], sapperN: 0,   // online: luật cổ điển
      level: 'ONLINE', mode: 'online', lv: RULES.matchLevels('standard', null, 1),
      score: 0, combo: 0, comboTmr: 0, aim: null, aimAngle: null, hpL: 1, hpR: 1, cardEls: null, result: null,
      arena: 'meadow', themeL: SKIN_ID(), themeR: 'default', rings: [], recoilL: 0, recoilR: 0, bigL: 0, bigR: 0, shotN: 0, balloon: null
    };
    NET.units = {}; NET.balls = {}; NET.arrows = {}; NET.gotEnd = false;
    document.body.classList.add('online');
    resize();
    buildCards();
  }

  function startOnline(code) {
    if (!window.ArcadeGame || !ArcadeGame.rooms) {
      if (window.CastleEconomy) CastleEconomy.toast('Cần kết nối mạng để đấu online'); else flashHint('Cần kết nối mạng để đấu online');
      return;
    }
    initAudio();
    document.getElementById('startOv').classList.remove('show');
    document.getElementById('endOv').classList.remove('show');
    NET = { room: null, side: null, st: null, phase: 'connect', units: {}, balls: {}, arrows: {}, searchT: 0, code: code || null };
    showMatch(code ? 'ĐANG VÀO PHÒNG ' + code + '…' : 'ĐANG TÌM ĐỐI THỦ…', 'Kết nối máy chủ…');
    var my = NET, name = playerName();
    var p = code ? ArcadeGame.rooms.join(code, name) : ArcadeGame.rooms.quick('pvp', name);
    p.then(function (room) {
      if (NET !== my) { room.close(); return; }          // đã huỷ trong lúc nối
      my.room = room;
      room.onState(function (st) { if (NET === my) applyNet(st); });
      room.onEvent('fx', function (list) { if (NET === my) netFx(list); });
      room.onEvent('go', function () { if (NET === my) { flashHint('ĐÁNH! ⚔️'); sfx('fire'); } });
      room.onEvent('emote', function (d) { if (NET === my && S) floatText(netSide(d.s) === 'L' ? W * 0.25 : W * 0.75, groundY - 190, EMOTE[d.e] || '👋', '#fff'); });
      room.onStatus(function (s) { if (NET === my && s === 'reconnecting') flashHint('Mất mạng — đang nối lại…'); });
      room.onError(function (e) { if (NET === my && e.code !== 'RATE_LIMITED') netAbort('Lỗi kết nối: ' + e.code); });
      inviteRow.style.display = 'flex';
      document.getElementById('inviteCode').textContent = room.code;
      my.url = room.url;
      if (window.ArcadeGame.track) ArcadeGame.track('pvp_queue', { code: !!code });
    }).catch(function (e) {
      if (NET !== my) return;
      netAbort(String(e && e.message || e) === 'ROOM_NOT_FOUND' ? 'Phòng không còn — thử tìm trận mới' :
        String(e && e.message || e) === 'ROOM_FULL' || String(e && e.message || e) === 'ROOM_LOCKED' ? 'Phòng đã đủ người' : 'Không kết nối được máy chủ');
    });
  }
  function showMatch(title, sub) {
    matchTxt.textContent = title; matchSub.textContent = sub || '';
    inviteRow.style.display = 'none';
    matchOv.classList.add('show');
  }
  function leaveOnline() {
    var n = NET; NET = null;
    if (n && n.room) { try { n.room.close(); } catch (e) {} }
    matchOv.classList.remove('show');
    document.body.classList.remove('online');
    if (S && S.online) S = null;
    resize();
  }
  function netAbort(msg) {
    leaveOnline();
    refreshStartInfo(); document.getElementById('startOv').classList.add('show');
    if (window.CastleEconomy) CastleEconomy.toast(msg); else flashHint(msg);
  }

  var EMOTE = { gg: '🤝 GG', wow: '😮 WOW', lol: '😂', hi: '👋', angry: '😤' };

  // ---- áp state server ----
  function applyNet(st) {
    var me = NET.side;
    if (!me && st.id) { me = NET.side = st.id.L === NET.room.playerId ? 'L' : st.id.R === NET.room.playerId ? 'R' : null; }
    var prev = NET.phase;
    NET.st = st; NET.phase = st.ph;
    if (!me) return;
    var opp = oppSide();
    document.getElementById('nameP').textContent = (st.n && st.n[me]) || 'BẠN';
    document.getElementById('nameE').textContent = (st.n && st.n[opp]) || 'ĐỊCH';

    if (st.ph === 'wait') {
      if (S && S.online && prev === 'over') { /* đối thủ rời phòng sau trận */ endNetNote('Đối thủ đã rời phòng.'); }
      if (!S || !S.online) {
        matchTxt.textContent = NET.code ? 'ĐANG CHỜ BẠN BÈ…' : 'ĐANG TÌM ĐỐI THỦ…';
        matchSub.textContent = 'Phòng ' + NET.room.code + ' · gửi link cho bạn bè để đấu ngay';
      }
      return;
    }
    if (st.ph === 'count' && st.cnt !== NET.lastCnt) { NET.lastCnt = st.cnt; NET.cntAt = TNOW; tone(st.cnt > 0 ? 440 : 880, 0.12, 'square', 0.1); }
    if (st.ph === 'count' && prev !== 'count') {
      matchOv.classList.remove('show'); document.getElementById('endOv').classList.remove('show');
      newOnlineGame(); sfx('deploy');
      if (window.ArcadeGame && ArcadeGame.track) ArcadeGame.track('pvp_start', {});
    }
    if (!S || !S.online) newOnlineGame();
    S.running = st.ph === 'play';
    S.over = st.ph === 'over';
    if (typeof st.t === 'number') S.time = st.t;
    S.overtime = !!st.ot;
    if (st.e) S.energy = st.e[me];
    if (st.cd) S.cannonCd = Math.max(st.cd[me], S.cannonCd > st.cd[me] + 0.15 ? S.cannonCd : 0);
    if (st.c) { syncCastle(S.left, st.c[me]); syncCastle(S.right, st.c[opp]); }
    S.hpL = castleHP(S.left); S.hpR = castleHP(S.right);
    if (st.u) syncUnits(st.u);
    if (st.ph === 'play' && st.on && !st.on[opp]) flashHint('Đối thủ mất kết nối… (bỏ trận sau 15 giây)');
    if (st.ph === 'over' && st.res) { if (!NET.gotEnd) { NET.gotEnd = true; netEnd(st); } else netEndRematch(st); }
  }

  // Một cột: chuỗi máu từng viên từ dưới lên ("2212"). Gạch vỡ đã được sự kiện
  // 'brk' cắt đúng chỗ (để phần trên rơi xuống); đây chỉ đối chiếu cho chắc.
  function syncCastle(c, cols) {
    for (var i = 0; i < c.cols.length && i < cols.length; i++) {
      var col = c.cols[i], str = cols[i];
      while (col.bricks.length > str.length) { var b = col.bricks.pop(); debris(col.x + brickW / 2, b.y + brickH / 2, brickCol(c), 4); }
      while (col.bricks.length < str.length) col.bricks.push({ hp: BRICK_HP, y: groundY - (col.bricks.length + 1) * brickH, vy: 0, flash: 0 });
      for (var j = 0; j < str.length; j++) {
        var hp = +str.charAt(j);
        if (hp < col.bricks[j].hp) col.bricks[j].flash = 0.12;
        col.bricks[j].hp = hp;
      }
    }
  }
  function syncUnits(su) {
    var seen = {};
    for (var id in su) {
      var d = su[id], un = NET.units[id], x = netX(d.x);
      seen[id] = 1;
      if (!un) {
        var t = RULES.scaleUnit(UNIT_TYPES[d.k], RULES.STANDARD_LVL), side = netSide(d.s);
        un = { id: id, side: side, type: d.k, t: t, x: x, tx: x, y: groundY - t.r, hp: d.hp, hpMax: d.m, dir: side === 'L' ? 1 : -1,
          bob: rand(0, 6.28), walk: rand(0, 6.28), atkT: 9, hurt: 0, moving: true, mvT: 0, lastA: d.a, born: 0 };
        NET.units[id] = un; S.units.push(un);
        puff(x, groundY - 6, '#ffffffaa', 8, 90);
        continue;
      }
      if (x !== un.tx) { un.tx = x; un.mvT = 0; }
      if (d.hp < un.hp - 1e-6) un.hurt = 1;
      un.hp = d.hp; un.hpMax = d.m;
      if (d.a !== un.lastA) { un.lastA = d.a; un.atkT = 0; if (un.t.kind === 'melee') { puff(un.x + un.dir * (un.t.r + 6), groundY - un.t.r, '#fff8', 4, 60); sfx('hit'); } }
    }
    for (var k in NET.units) if (!seen[k]) {
      var gone = NET.units[k]; delete NET.units[k];
      var ix = S.units.indexOf(gone); if (ix >= 0) S.units.splice(ix, 1);
      killUnit(gone);
    }
  }

  // ---- sự kiện một tick: gạch vỡ, đạn bắn/nổ, tên ----
  function netFx(list) {
    if (!S || !S.online || !NET.side) return;
    for (var i = 0; i < list.length; i++) {
      var n = list[i][0], d = list[i][1];
      if (n === 'brk') {
        var c = d.s === NET.side ? S.left : S.right, col = c.cols[d.c];
        if (col && col.bricks[d.j]) {
          var b = col.bricks.splice(d.j, 1)[0];
          debris(col.x + brickW / 2, b.y + brickH / 2, brickCol(c), 8);
        }
      } else if (n === 'shot') {
        var side = netSide(d.s), vx = netFlip() ? -d.vx : d.vx;
        var ball = { id: d.id, side: side, kind: d.k, x: netX(d.x), y: d.y, vx: vx, vy: d.vy, r: d.r, life: 4.5 };
        NET.balls[d.id] = ball; S.balls.push(ball);
        if (d.k === 'cannon') {
          puff(ball.x, ball.y, '#ffe6a3', 8, 120); S.shake = Math.max(S.shake, 3);
          if (side === 'L') { S.aimAngle = Math.atan2(d.vy, vx); S.recoilL = 1; } else { S.aimAngleE = Math.atan2(d.vy, vx); S.recoilR = 1; }
          sfx('fire');
        }
      } else if (n === 'boom') {
        var bl = NET.balls[d.id]; delete NET.balls[d.id];
        if (bl) { var bi = S.balls.indexOf(bl); if (bi >= 0) S.balls.splice(bi, 1); }
        if (d.gone) continue;
        var bx = netX(d.x), big = !!d.big;
        if (d.hit) {
          puff(bx, d.y, '#ffd98a', big ? 16 : 10, 220); S.shake = Math.max(S.shake, big ? 9 : 5); sfx('boom');
          if (big) floatText(bx, d.y - 12, bl && bl.side === 'L' ? 'TRÚNG! 💥' : 'BÙM!', bl && bl.side === 'L' ? '#fff3a0' : '#ffd34d');
        } else { puff(bx, groundY, '#caa66a', 10, 120); S.shake = Math.max(S.shake, 4); }
      } else if (n === 'arw') {
        var ar = { id: d.id, side: netSide(d.s), x: netX(d.x), y: d.y, vx: netFlip() ? -d.vx : d.vx, vy: d.vy, life: 2.2 };
        NET.arrows[d.id] = ar; S.arrows.push(ar);
      } else if (n === 'arx') {
        var a = NET.arrows[d.id]; delete NET.arrows[d.id];
        if (a) { var ai = S.arrows.indexOf(a); if (ai >= 0) S.arrows.splice(ai, 1); }
        if (d.hit) puff(netX(d.x), d.y, '#fff', 4, 60);
      } else if (n === 'rush') { flashHint('⚡ x2 NĂNG LƯỢNG — 15 giây cuối!'); }
      else if (n === 'ot') { flashHint('⏱️ HIỆP PHỤ x3 ⚡ — mất gạch trước là thua!'); }
    }
  }

  // ---- mỗi khung hình (60fps) giữa hai bản state 30Hz ----
  function updateOnline(dt) {
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 24);
    if (S.running) {
      S.energy = Math.min(ENERGY_MAX, S.energy + RULES.energyRate(S.time, S.overtime) * dt);   // server sửa lại ở bản state sau
      S.cannonCd = Math.max(0, S.cannonCd - dt);
      S.time = Math.max(0, S.time - dt);
    }
    settleBricks(dt);
    for (var i = S.balls.length - 1; i >= 0; i--) {
      var b = S.balls[i]; b.vy += GRAV * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || b.y > groundY + 30) { delete NET.balls[b.id]; S.balls.splice(i, 1); }
    }
    for (var a = S.arrows.length - 1; a >= 0; a--) {
      var ar = S.arrows[a]; ar.vy += GRAV * 0.35 * dt; ar.x += ar.vx * dt; ar.y += ar.vy * dt; ar.life -= dt;
      if (ar.life <= 0 || ar.y > groundY + 10) { delete NET.arrows[ar.id]; S.arrows.splice(a, 1); }
    }
    for (var u = 0; u < S.units.length; u++) {
      var un = S.units[u];
      un.mvT += dt;
      un.x += (un.tx - un.x) * Math.min(1, dt * 14);
      un.moving = un.mvT < 0.12;
    }
    animUnits(dt);
    stepFx(dt);
  }

  // ---- HUD online: đếm ngược + nhãn ----
  function drawNetHud() {
    var st = NET && NET.st; if (!st) return;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (st.ph === 'count') {
      var n = Math.max(1, st.cnt | 0), k = Math.max(0, 1 - (TNOW - (NET.cntAt || 0)) * 2.5);
      ctx.font = '900 ' + Math.round(86 + 20 * k) + 'px -apple-system,sans-serif';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.fillStyle = '#ffd34d';
      ctx.strokeText(String(n), SW / 2, SH * 0.38); ctx.fillText(String(n), SW / 2, SH * 0.38);
      ctx.font = '900 18px -apple-system,sans-serif'; ctx.lineWidth = 4; ctx.fillStyle = '#fff';
      var vs = (st.n[NET.side] || 'Bạn') + '  ⚔️  ' + (st.n[oppSide()] || 'Đối thủ');
      ctx.strokeText(vs, SW / 2, SH * 0.38 + 70); ctx.fillText(vs, SW / 2, SH * 0.38 + 70);
    }
    ctx.textBaseline = 'top'; ctx.font = '900 12px -apple-system,sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.fillStyle = '#fff'; ctx.strokeText('⚔️ ONLINE', SW / 2, 52); ctx.fillText('⚔️ ONLINE', SW / 2, 52);
  }

  // ---- kết thúc ----
  function netEnd(st) {
    var me = NET.side, res = st.res, win = res.w === me, draw = res.w === 'draw';
    S.result = draw ? 'draw' : win ? 'win' : 'lose';
    if (!draw) { if (win) PVP_W++; else PVP_L++; lsSet('cb_pvp_w', String(PVP_W)); lsSet('cb_pvp_l', String(PVP_L)); }
    sfx(win ? 'win' : 'lose');
    var rt = document.getElementById('resultTxt');
    rt.className = 'result ' + (win ? 'win' : draw ? '' : 'lose');
    rt.textContent = draw ? 'HOÀ 🤝' : win ? 'THẮNG! 🎉' : 'THUA 💥';
    document.getElementById('endStat').innerHTML = 'Lâu đài bạn <b>' + Math.round(S.hpL * 100) + '%</b> · đối thủ <b>' + Math.round(S.hpR * 100) + '%</b>';
    var why = res.ff ? (res.ff === me ? 'Bạn đã rời trận' : 'Đối thủ bỏ trận') : res.ko ? 'Phá sập lâu đài!' : 'Hết giờ';
    document.getElementById('endScore').innerHTML = why + ' · Thành tích online: <b>' + PVP_W + '</b> thắng / <b>' + PVP_L + '</b> thua';
    document.getElementById('endReward').textContent = '';
    showUnlocks([]);
    var again = document.getElementById('againBtn');
    again.textContent = 'ĐẤU LẠI ↻'; again.disabled = false;
    document.getElementById('newMatchBtn').style.display = '';
    netEndRematch(st);
    if (window.ArcadeGame && ArcadeGame.track) ArcadeGame.track('pvp_end', { result: S.result, ko: !!res.ko, ff: !!res.ff });
    setTimeout(function () { if (S && S.online && S.over) document.getElementById('endOv').classList.add('show'); }, 900);
  }
  function netEndRematch(st) {
    var me = NET.side, opp = oppSide(), el = document.getElementById('endLevel');
    var oppHere = !!(st.id && st.id[opp]);
    if (!oppHere) el.textContent = 'Đối thủ đã rời phòng — tìm trận mới nhé';
    else if (st.rm[me] && !st.rm[opp]) el.textContent = '⏳ Đang chờ đối thủ đồng ý đấu lại…';
    else if (st.rm[opp] && !st.rm[me]) el.textContent = '🔥 Đối thủ muốn đấu lại!';
    else el.textContent = '';
    document.getElementById('againBtn').disabled = !oppHere || !!st.rm[me];
  }
  function endNetNote(t) { document.getElementById('endLevel').textContent = t; document.getElementById('againBtn').disabled = true; }

  // ---------- loop ----------
  // Logic đi từng bước ≤ 1/60s; khung dài (máy giật, tab vừa thức) được chạy bù bằng nhiều
  // bước nhỏ. Trước đây kẹp dt 0,05s ⇒ một khung 360ms chỉ cho thế giới đi 50ms: trận chạy
  // chậm lại đúng lúc giật. Tổng mỗi khung kẹp 0,25s như template canvas.ts (V3 trong wiki).
  var last = 0, STEP_MAX = 1 / 60, FRAME_MAX = 0.25, cardT = 1;
  function frame(now) {
    if (!last) last = now;
    var dt = (now - last) / 1000; last = now; if (dt > FRAME_MAX) dt = FRAME_MAX; else if (dt < 0) dt = 0;
    TNOW += dt; FRAME_DT = Math.min(dt, 0.05);
    if (S && S.intro > 0) S.intro -= dt;
    if (S && S.online) { updateOnline(Math.min(dt, 0.05)); syncHUD(); }   // online: server là chân lý, client chỉ nội suy
    else if (S && S.running && !S.over) {
      for (var rem = dt; rem > 1e-6 && S.running && !S.over; rem -= STEP_MAX) update(rem < STEP_MAX ? rem : STEP_MAX);
      syncHUD();
    }
    if (NET && matchOv.classList.contains('show')) {
      NET.searchT += dt;
      var sec = NET.searchT | 0;
      document.getElementById('matchTime').textContent = Math.floor(sec / 60) + ':' + (sec % 60 < 10 ? '0' : '') + (sec % 60);
    }
    // Thẻ bài: lính trên thẻ chạy 20 khung/s là đủ; thẻ đang xám (thiếu năng lượng) vẽ một lần
    // rồi đứng yên — CSS filter grayscale của nó khỏi phải lọc lại mỗi khung (V5).
    if (S && S.cardEls && window.CastleSprites && (cardT += dt) >= 0.05) {
      cardT = 0;
      for (var ck in S.cardEls) {
        var ce = S.cardEls[ck]; if (!ce._spr) continue;
        var rdy = ce._ready !== false;
        if (rdy || ce._drawn !== false) { CastleSprites.drawCard(ce._spr, ck, 'L', TNOW, rdy); ce._drawn = rdy; }
      }
    }
    if (hintTmr > 0) { hintTmr -= dt; if (hintTmr <= 0) hintEl.style.opacity = '0'; }
    render();
    requestAnimationFrame(frame);
  }

  // ---------- game lifecycle ----------
  // mode: 'campaign' (mặc định) | 'standard' (Đấu Chuẩn: mọi quân cấp 5, bảng 'standard').
  var MODE = 'campaign';
  var SKIN = RULES.SKINS.default;
  function SKIN_ID() { return window.CastleEconomy ? CastleEconomy.skin() : 'default'; }
  function ownedLevels() { return (window.CastleEconomy && CastleEconomy.unitLevels()) || {}; }
  // Trang bị đã lưu (loadout.js ghi cb_deck/cb_ammo) — luôn vá lại theo màn đã mở.
  function savedDeck() { var d = null; try { d = JSON.parse(lsGet('cb_deck', 'null')); } catch (e) {} return RULES.fixDeck(d, LEVEL); }
  function savedAmmo() { return RULES.fixAmmo(lsGet('cb_ammo', 'ball'), LEVEL); }
  function newGame(mode) {
    if (mode) MODE = mode;
    // Chiến dịch: màn + trùm + phong độ. Đấu Chuẩn: một mức cố định.
    var skill = MODE === 'standard' ? RULES.STANDARD_AI.skill : RULES.campaignSkill(LEVEL, FORM);
    SKIN = RULES.skinFor(SKIN_ID());
    // Đấu trường theo màn; Đấu Chuẩn bốc ngẫu nhiên một đấu trường chỉ để đổi cảnh; AI (tay nghề + đội hình)
    // cố định ở RULES.STANDARD_AI để điểm bảng Chuẩn so được với nhau.
    var arena = MODE === 'standard' ? RULES.ARENAS[Math.floor(Math.random() * RULES.ARENAS.length)] : RULES.arenaFor(LEVEL);
    S = {
      running: true, over: false, time: ROUND, energy: RULES.START_ENERGY, overtime: false, overtimeUsed: false, finalRush: false, otStart: null, result: null, cannonCd: 0, shake: 0,
      left: buildCastle('L'), right: buildCastle('R'),
      // chiến trường hầm: tiền đồn + lính gác + hầm của đặc công
      field: true, outL: buildOutpost('L'), outR: buildOutpost('R'), guards: [], tunnels: [], sapperN: 0,
      units: [], balls: [], arrows: [], parts: [], floats: [], dead: [],
      ai: { energy: RULES.START_ENERGY, deployTmr: rand(1.5, 2.5), fireTmr: rand(2, 3) },
      aiSkill: skill, aiTune: RULES.aiTuning(skill), level: LEVEL, mode: MODE, lv: RULES.matchLevels(MODE, ownedLevels(), LEVEL),
      matchId: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), startedAt: Date.now(),
      score: 0, combo: 0, comboTmr: 0, aim: null, aimAngle: null,
      hpL: 1, hpR: 1, cardEls: null,
      // đấu trường + trang bị + khinh khí cầu
      arena: arena.id, arenaName: arena.name, themeL: SKIN_ID(), themeR: arena.theme, aiDeck: MODE === 'standard' ? RULES.STANDARD_AI.deck.slice() : RULES.aiDeck(LEVEL),
      deck: savedDeck(), ammo: savedAmmo(), ammoE: 'ball', bigL: 0, bigR: 0, shotN: 0,
      balloon: null, balloonT: RULES.BALLOON.first, balloonN: 0, balloonTip: false, rings: [], recoilL: 0, recoilR: 0
    };
    buildGuards();
    resize();                     // trận trước có thể là online (thế giới cố định)
    buildCards();
    var tips = parseInt(lsGet('cb_tip_tunnel', '0'), 10) || 0;
    showArenaBanner();
    if (tips < 3 && S.deck.indexOf('sapper') >= 0) {   // 3 trận đầu có đặc công: giới thiệu hầm
      lsSet('cb_tip_tunnel', String(tips + 1));
      flashHint('MỚI ⛏️ Đặc công đào hầm sang phá lâu đài — bắn xuống đất để SẬP HẦM địch!', 4.2);
    } else flashHint((MODE === 'standard' ? 'ĐẤU CHUẨN (mọi quân cấp 5)' : (RULES.isBoss(LEVEL) ? '👑 TRÙM MÀN ' : 'MÀN ') + LEVEL) + ' — kéo phía địch để ngắm bắn 💥');
  }
  function endGame(result, ko) {
    if (S.over) return;
    S.over = true; S.running = false; S.aim = null; S.result = result;
    var baseScore = S.score;
    S.score = RULES.finalScore(baseScore, result, S.time, !!ko);
    if (S.score > BEST) { BEST = S.score; lsSet('cb_best', String(BEST)); }
    var reported = window.CastleEconomy
      ? CastleEconomy.reportMatch({ matchId: S.matchId, mode: S.mode, stage: LEVEL, won: result === 'win', durationMs: Date.now() - S.startedAt })
      : Promise.resolve(null);
    if (window.ArcadeGame) {
      var sc = S.score, md = S.mode, mid = S.matchId;
      var submitBoards = function () {
        RULES.boardsFor(md).forEach(function (b) {
          ArcadeGame.onScore(b, b === 'daily' ? RULES.dailyScore(sc, result) : sc, undefined, md === 'standard' ? { matchId: mid } : undefined);
        });
      };
      // Bảng Chuẩn: server chỉ nhận điểm khi trận standard đã được ghi ⇒ nộp SAU khi /v1/castle/match xong.
      if (md === 'standard') Promise.resolve(reported).then(submitBoards, submitBoards); else submitBoards();
      ArcadeGame.syncSave({ level: LEVEL, best: BEST });
    }
    var leveledUp = false, form0 = FORM;
    if (S.mode !== 'standard') { FORM = RULES.nextForm(FORM, result, S.hpL); lsSet('cb_form', String(FORM)); }
    if (S.mode === 'standard') { sfx(result === 'win' ? 'win' : 'lose'); }
    else if (result === 'win') { if (LEVEL < 20) { LEVEL++; leveledUp = true; } lsSet('cb_level', String(LEVEL)); sfx('win'); }
    else sfx('lose');
    var rt = document.getElementById('resultTxt'), st = document.getElementById('endStat');
    rt.className = 'result ' + (result === 'win' ? 'win' : 'lose');
    rt.textContent = result === 'win' ? 'THẮNG! 🎉' : 'THUA 💥';
    st.innerHTML = 'Lâu đài bạn <b>' + Math.round(clamp(S.hpL, 0, 1) * 100) + '%</b> · địch <b>' + Math.round(clamp(S.hpR, 0, 1) * 100) + '%</b>';
    var bonus = S.score - baseScore;
    document.getElementById('endScore').innerHTML = '⭐ Điểm: <b>' + S.score + '</b>' + (bonus ? ' (thưởng +' + bonus + ')' : '') +
      (result === 'lose' ? ' · daily tính ' + RULES.dailyScore(S.score, result) : '') + ' · Kỷ lục: <b>' + BEST + '</b>';
    document.getElementById('endLevel').textContent = S.mode === 'standard' ? 'Đấu Chuẩn — điểm vào bảng Chuẩn' : result === 'win'
      ? (leveledUp ? '⬆️ Lên Màn ' + LEVEL + '!' : 'Màn tối đa — Màn ' + LEVEL)
      : 'Vẫn ở Màn ' + LEVEL + ' — thử lại nhé';
    // Nói thẳng khi độ khó đổi — người chơi biết luật thì không nghi game ăn gian.
    if (S.mode !== 'standard' && FORM !== form0) document.getElementById('endLevel').textContent += FORM > form0
      ? (FORM > 0 ? ' · 🔥 Thắng đậm, địch sẽ gắt hơn' : '') : ' · 🤝 Trận sau địch nhẹ tay hơn';
    showUnlocks(leveledUp ? RULES.unlocksAt(LEVEL) : []);
    var nextBtn = document.getElementById('againBtn');
    nextBtn.textContent = S.mode === 'standard' ? 'ĐẤU LẠI ↻' : result === 'win' ? 'MÀN TIẾP ▶' : 'THỬ LẠI ↻';
    document.getElementById('endOv').classList.add('show');
  }

  // Màn kết: chúc mừng thứ vừa mở khoá (quân, đạn, giao diện, đấu trường mới).
  var UNLOCK_NAME = { rusher: '🐎 Kỵ binh', knight: '🛡️ Kiếm sĩ', archer: '🏹 Cung thủ', bomber: '💣 Pháo thủ', giant: '🪓 Khổng lồ', sapper: '⛏️ Đặc công' };
  function showUnlocks(list) {
    var el = document.getElementById('endUnlock'); if (!el) return;
    if (!list.length) { el.classList.remove('show'); el.innerHTML = ''; return; }
    var lines = list.map(function (u) {
      if (u.kind === 'unit') return '🔓 Quân mới: <b>' + UNLOCK_NAME[u.id] + '</b> — thêm vào đội hình ở ⚔️ Trang bị';
      if (u.kind === 'ammo') return '🔓 Đạn mới: <b>' + RULES.AMMO[u.id].ic + ' ' + RULES.AMMO[u.id].name + '</b> — ' + RULES.AMMO[u.id].desc;
      if (u.kind === 'skin') return '🔓 Giao diện lâu đài: <b>' + RULES.SKINS[u.id].name + '</b>';
      var a = RULES.ARENAS.filter(function (x) { return x.id === u.id; })[0];
      return '🗺️ Đấu trường mới: <b>' + a.name + '</b>';
    });
    el.innerHTML = lines.join('<br>'); el.classList.add('show');
    setTimeout(function () { sfx('pop'); }, 500);
  }
  function refreshStartInfo() {
    var el = document.getElementById('startLevel');
    if (el) el.innerHTML = 'MÀN <b>' + LEVEL + '</b> · Kỷ lục ⭐ <b>' + BEST + '</b>' +
      (PVP_W + PVP_L ? ' · Online <b>' + PVP_W + '</b>T/<b>' + PVP_L + '</b>B' : '');
    var ni = document.getElementById('nameIn'); if (ni && !ni.value) ni.value = lsGet('cb_name', '');
  }
  document.getElementById('playBtn').addEventListener('click', function () {
    initAudio();
    document.getElementById('startOv').classList.remove('show');
    newGame('campaign');
  });
  document.getElementById('againBtn').addEventListener('click', function () {
    initAudio();
    if (S && S.online) { netSend('rematch', {}); this.disabled = true; return; }
    document.getElementById('endOv').classList.remove('show');
    newGame();
  });
  document.getElementById('onlineBtn').addEventListener('click', function () { startOnline(null); });
  document.getElementById('newMatchBtn').addEventListener('click', function () { leaveOnline(); startOnline(null); });
  document.getElementById('matchCancel').addEventListener('click', function () {
    leaveOnline(); refreshStartInfo(); document.getElementById('startOv').classList.add('show');
  });
  document.getElementById('inviteCopy').addEventListener('click', function () {
    var url = NET && NET.url; if (!url) return;
    var done = function () { matchSub.textContent = 'Đã chép link mời — gửi cho bạn bè nhé!'; };
    if (navigator.share) navigator.share({ title: 'Castle Busters', text: 'Đấu Castle Busters với mình!', url: url }).then(done, function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () {});
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-emote]'), function (b) {
    b.addEventListener('click', function () { netSend('emote', { e: b.getAttribute('data-emote') }); });
  });

  var muteBtn = document.getElementById('muteBtn');
  function refreshMute() { if (muteBtn) muteBtn.textContent = muted ? '🔇' : '🔊'; }
  if (muteBtn) muteBtn.addEventListener('click', function (e) { e.preventDefault(); muted = !muted; lsSet('cb_mute', muted ? '1' : '0'); refreshMute(); });
  refreshMute();

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 200); });

  // debug hook
  // step/setLevel/deploy/fire: cho test/playtest.js chạy trận giả lập nhanh (không render).
  if (/[?&]debug=1/.test(location.search)) window.__cb = {
    get S() { return S; }, newGame: newGame, RULES: RULES, endGame: endGame, get level() { return LEVEL; },
    setLevel: function (n) { LEVEL = clamp(n | 0, 1, 20); },
    setForm: function (n) { FORM = n | 0; }, get form() { return FORM; },
    step: function (dt) { if (S && S.running && !S.over) update(dt); },
    deploy: function (k) { tryDeploy(k); },
    fire: function (x, y) { if (S.cannonCd <= 0) { fireCannon('L', x, y); S.cannonCd = cannonCd('L'); return true; } return false; },
    setLoadout: function (deck, ammo) { if (deck) S.deck = RULES.fixDeck(deck, LEVEL); if (ammo) S.ammo = RULES.fixAmmo(ammo, LEVEL); buildCards(); return { deck: S.deck, ammo: S.ammo }; },
    balloon: function (loot) { S.balloonT = 0; updateBalloon(0); if (S.balloon && loot) S.balloon.loot = loot; return S.balloon; },
    frontColumn: function (side) { var c = side === 'R' ? S.right : S.left; var i = frontColumn(c); return i < 0 ? null : { x: c.cols[i].x, n: c.cols[i].bricks.length }; },
    geo: function () { return { W: W, H: H, groundY: groundY, brickW: brickW, brickH: brickH, UG: UG, lanes: [laneY(0), laneY(1)] }; },
    spawn: function (side, k) { spawnUnit(side, k); },
    UNIT_TYPES: UNIT_TYPES, CARD_ORDER: CARD_ORDER
  };

  document.getElementById('menuBtn').addEventListener('click', function () {
    if (NET) leaveOnline();
    document.getElementById('newMatchBtn').style.display = 'none';
    document.getElementById('nameP').textContent = 'BẠN'; document.getElementById('nameE').textContent = 'ĐỊCH';
    document.getElementById('endOv').classList.remove('show');
    refreshStartInfo(); document.getElementById('startOv').classList.add('show');
  });
  var stdBtn = document.getElementById('stdBtn');
  if (stdBtn) stdBtn.addEventListener('click', function () {
    if (window.CastleEconomy && !CastleEconomy.canStandard()) { CastleEconomy.toast('Đấu Chuẩn mở ở cấp Lâu đài 3 (cần online)'); return; }
    initAudio(); document.getElementById('startOv').classList.remove('show'); newGame('standard');
  });
  window.__cbRefreshStart = refreshStartInfo;
  // Link mời (?room=XXXX): đợi platform sẵn sàng rồi vào thẳng phòng đó.
  (function () {
    var m = /[?&]room=([A-Za-z0-9]{4})/.exec(location.search); if (!m) return;
    var tries = 0, code = m[1].toUpperCase();
    (function wait() {
      if (window.ArcadeGame && ArcadeGame.rooms) return startOnline(code);
      if (++tries < 40) setTimeout(wait, 150);
    })();
  })();
  refreshStartInfo();
  resize();
  requestAnimationFrame(frame);
})();
