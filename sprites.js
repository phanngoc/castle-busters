/* sprites.js — lính Castle Busters vẽ bằng code, có hoạt ảnh (không asset ngoài).
   Mỗi loại lính là một "rig" nhỏ: chân/tay/vũ khí xoay quanh khớp, nên cùng một
   hàm vẽ cho ra cả đi bộ, vung đòn, trúng đòn và ngã xuống.

   CastleSprites.draw(ctx, type, o)
     o.x, o.y   chân lính (điểm chạm đất)        o.s     tỉ lệ (1 = cao ~30px)
     o.dir      1 = quay phải, -1 = quay trái     o.team  'L' (xanh) | 'R' (đỏ)
     o.walk     pha bước chân (radian, tăng dần)  o.moving có đang đi không
     o.atk      giây kể từ đòn đánh gần nhất (Infinity = không đánh)
     o.hurt     0..1 nháy trắng khi trúng đòn     o.dead  0..1 ngã + mờ dần
     o.t        thời gian toàn cục (giây) cho chi tiết lấp lánh/thở
   CastleSprites.ATK_DUR[type] = thời lượng hoạt ảnh một đòn. */
(function (root) {
  'use strict';

  var TEAM = {
    L: { main: '#2f86e8', dark: '#1b4f99', light: '#8cc8ff', trim: '#ffd24a' },
    R: { main: '#e2473c', dark: '#97261f', light: '#ffa08f', trim: '#ffd24a' }
  };
  var INK = '#1d1626', SKIN = '#f6cfa4', SKIN_D = '#d9a578', STEEL = '#d5dde6', STEEL_D = '#8996a6',
    WOOD = '#8b5a2f', WOOD_D = '#5e3b1d', LEATHER = '#7a4a26';
  var ATK_DUR = { knight: 0.42, rusher: 0.34, archer: 0.6, bomber: 0.75, giant: 0.8, sapper: 0.5 };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  // ---- nét vẽ cơ bản (đều có viền mực cho ra chất "sprite") ----
  function E(c, x, y, rx, ry, fill, lw) {
    c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, 6.2832);
    c.fillStyle = fill; c.fill(); if (lw !== 0) { c.lineWidth = lw || 1.4; c.strokeStyle = INK; c.stroke(); }
  }
  function RR(c, x, y, w, h, r, fill, lw) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
    c.fillStyle = fill; c.fill(); if (lw !== 0) { c.lineWidth = lw || 1.4; c.strokeStyle = INK; c.stroke(); }
  }
  function L(c, x1, y1, x2, y2, w, col) {
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineWidth = w + 2.2; c.strokeStyle = INK; c.stroke();
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineWidth = w; c.strokeStyle = col; c.stroke();
  }
  function P(c, pts, fill, lw) {
    c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (var i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath(); c.fillStyle = fill; c.fill(); if (lw !== 0) { c.lineWidth = lw || 1.4; c.strokeStyle = INK; c.stroke(); }
  }
  // chi: vẽ đoạn từ khớp (x,y) theo góc a (0 = thẳng xuống), dài len
  function limb(c, x, y, a, len, w, col) {
    var ex = x + Math.sin(a) * len, ey = y + Math.cos(a) * len;
    L(c, x, y, ex, ey, w, col); return [ex, ey];
  }
  function eye(c, x, y, t) {
    var blink = (t % 3.2) < 0.12;
    c.fillStyle = INK;
    if (blink) c.fillRect(x - 1.2, y - 0.3, 2.4, 0.8);
    else { c.beginPath(); c.arc(x, y, 1.15, 0, 6.2832); c.fill(); c.fillStyle = '#fff'; c.fillRect(x - 0.1, y - 0.9, 0.7, 0.7); }
  }

  // ===== từng loại lính — hệ toạ độ: chân ở (0,0), mặt hướng +x, cao ~30 =====

  function knight(c, o, tm) {
    var w = o.moving ? o.walk : 0, sw = Math.sin(w), bob = o.moving ? Math.abs(Math.cos(w)) * 1.4 : Math.sin(o.t * 2) * 0.4;
    var p = clamp(o.atk / ATK_DUR.knight, 0, 1), atking = o.atk < ATK_DUR.knight;
    // tay kiếm: giơ ra sau (0→.35), chém xuống (.35→.6), thu về
    // góc kiếm: ~1.6 chĩa ngang ra trước, ~3.1 dựng đứng, >3.1 ngả ra sau
    var arm = !atking ? 2.4 + sw * 0.1 : p < 0.35 ? 2.4 + ease(p / 0.35) * 1.7 : p < 0.6 ? 4.1 - ease((p - 0.35) / 0.25) * 3.3 : 0.8 + ease((p - 0.6) / 0.4) * 1.6;
    var lean = atking && p > 0.35 && p < 0.7 ? 0.12 : 0;
    c.save(); c.rotate(lean);
    limb(c, -2.5, -10, sw * 0.55, 10, 3.4, tm.dark);              // chân sau
    limb(c, 2.5, -10, -sw * 0.55, 10, 3.4, tm.dark);              // chân trước
    c.translate(0, -bob);
    // tay cầm kiếm (sau thân)
    var hand = limb(c, -1, -19, Math.PI - arm, 7, 3, SKIN);
    c.save(); c.translate(hand[0], hand[1]); c.rotate(-arm + Math.PI);
    L(c, 0, 0, 0, -15, 2.6, STEEL); L(c, -3, 0, 3, 0, 2, tm.trim); c.fillStyle = '#fff8'; c.fillRect(-0.4, -13, 0.8, 11);
    c.restore();
    RR(c, -5.5, -21, 11, 12, 3.5, tm.main);                       // thân áo
    RR(c, -5.5, -12.5, 11, 2.6, 1, LEATHER, 1);                    // thắt lưng
    c.fillStyle = tm.trim; c.fillRect(-1, -12.4, 2, 2.4);
    E(c, 0.5, -26, 5.6, 5.4, SKIN);                                // đầu
    // mũ sắt + chùm lông
    c.beginPath(); c.arc(0.5, -26.5, 6, Math.PI, 0); c.lineTo(6.5, -25); c.lineTo(-5.5, -25); c.closePath();
    c.fillStyle = STEEL; c.fill(); c.lineWidth = 1.4; c.strokeStyle = INK; c.stroke();
    c.fillStyle = INK; c.fillRect(2, -27, 4.5, 1.2);
    var pl = Math.sin(o.t * 6 + o.walk) * 1.5;
    P(c, [-1, -32, -7 + pl, -35, -9 + pl, -30, -3, -31], tm.light, 1.2);
    eye(c, 3.4, -24.6, o.t);
    // khiên (trước thân)
    c.save(); c.translate(5.5, -16 + sw * 0.6);
    P(c, [-3.5, -6, 3.5, -6, 3.5, 1, 0, 6, -3.5, 1], tm.main, 1.5);
    c.fillStyle = tm.trim; c.fillRect(-0.7, -5, 1.4, 9); c.fillRect(-3, -2.6, 6, 1.4);
    c.restore();
    c.restore();
  }

  function rusher(c, o, tm) {
    var w = o.moving ? o.walk * 1.35 : 0, bob = o.moving ? Math.abs(Math.sin(w)) * 2.2 : Math.sin(o.t * 2) * 0.4;
    var p = clamp(o.atk / ATK_DUR.rusher, 0, 1), atking = o.atk < ATK_DUR.rusher;
    var thrust = atking ? Math.sin(p * Math.PI) * 7 : 0;
    var HORSE = '#b77a43', HORSE_D = '#7c4c24', MANE = '#3b2414';
    // 4 chân phi nước đại (lệch pha từng cặp)
    function leg(x, ph) { var a = o.moving ? Math.sin(w + ph) * 0.75 : 0; var k = limb(c, x, -12, a, 6, 2.8, HORSE_D); limb(c, k[0], k[1], a * 0.3 - (o.moving ? Math.max(0, Math.sin(w + ph)) * 0.8 : 0), 6, 2.4, HORSE_D); }
    leg(-7, 0); leg(6, 1.6);
    c.translate(0, -bob);
    var tail = Math.sin(o.t * 9 + w) * 0.5;
    L(c, -11, -16, -16, -11 + tail * 4, 2.6, MANE);
    E(c, 0, -16, 12, 6.2, HORSE);                                   // thân ngựa
    c.translate(0, bob); leg(-4, 3.2); leg(9, 4.7); c.translate(0, -bob);
    P(c, [7, -19, 14, -27, 18, -25, 12, -15], HORSE);               // cổ
    E(c, 17, -26, 4.6, 3.2, HORSE);                                 // đầu ngựa
    c.fillStyle = INK; c.beginPath(); c.arc(17.5, -27, 0.9, 0, 6.28); c.fill();
    L(c, 9, -20, 14, -28, 2.2, MANE);                               // bờm
    RR(c, -5, -23, 10, 6, 2, tm.main, 1.2);                         // chăn yên
    c.fillStyle = tm.trim; c.fillRect(-5, -18.6, 10, 1.4);
    // kỵ sĩ
    RR(c, -3.5, -32, 7, 10, 3, tm.main);
    E(c, 0.5, -36, 4.2, 4.2, SKIN);
    c.beginPath(); c.arc(0.5, -36.6, 4.6, Math.PI, 0); c.fillStyle = STEEL; c.fill(); c.lineWidth = 1.2; c.strokeStyle = INK; c.stroke();
    eye(c, 2.6, -35.6, o.t + 1.3);
    // thương
    var lx = 1 + thrust;
    L(c, lx - 8, -27 + (atking ? 0 : 2), lx + 16, -31 - (atking ? 0 : 4), 1.8, WOOD);
    P(c, [lx + 15, -33.5 - (atking ? 0 : 4), lx + 21, -31.5 - (atking ? 0 : 4.6), lx + 15, -29.5 - (atking ? 0 : 4)], STEEL, 1);
    L(c, -1, -27, lx + 2, -28, 2.4, SKIN);
    var fl = Math.sin(o.t * 10) * 1.2;
    P(c, [lx + 8, -30 - (atking ? 0 : 3), lx + 3, -33 + fl - (atking ? 0 : 3), lx + 8, -34 - (atking ? 0 : 3)], tm.light, 0.8);
  }

  function archer(c, o, tm) {
    var w = o.moving ? o.walk : 0, sw = Math.sin(w), bob = o.moving ? Math.abs(Math.cos(w)) * 1.2 : Math.sin(o.t * 2) * 0.4;
    var p = clamp(o.atk / ATK_DUR.archer, 0, 1), atking = o.atk < ATK_DUR.archer;
    var pull = atking ? (p < 0.6 ? ease(p / 0.6) * 6.5 : Math.max(0, 6.5 - (p - 0.6) * 60)) : 0;
    var aim = atking ? -0.35 : 0;
    limb(c, -2.3, -10, sw * 0.6, 10, 3, LEATHER);
    limb(c, 2.3, -10, -sw * 0.6, 10, 3, LEATHER);
    c.translate(0, -bob);
    // ống tên sau lưng
    c.save(); c.translate(-5, -18); c.rotate(-0.4);
    RR(c, -2, -5, 4, 10, 1.5, WOOD); c.fillStyle = '#fff'; c.fillRect(-1.6, -7.5, 1.2, 2.6); c.fillRect(0.4, -8, 1.2, 3);
    c.restore();
    RR(c, -5, -21, 10, 12, 3, '#6d8f3a');                           // áo da
    P(c, [-6, -21, 6, -21, 4, -15, -5, -14], tm.main, 1.2);         // áo choàng
    E(c, 0.5, -25.5, 5, 5, SKIN);
    // mũ trùm
    c.beginPath(); c.arc(0, -26, 6, Math.PI * 0.95, Math.PI * 0.05); c.lineTo(-5, -20); c.closePath();
    c.fillStyle = tm.main; c.fill(); c.lineWidth = 1.3; c.strokeStyle = INK; c.stroke();
    P(c, [-5.5, -28, -10, -24, -5, -23], tm.dark, 1);
    eye(c, 3.2, -24.8, o.t + 0.7);
    // cung
    c.save(); c.translate(6, -18); c.rotate(aim);
    c.beginPath(); c.arc(-3, 0, 9, -1.15, 1.15); c.lineWidth = 3.6; c.strokeStyle = INK; c.stroke();
    c.lineWidth = 2; c.strokeStyle = WOOD; c.stroke();
    var tx = -3 + Math.cos(1.15) * 9, ty = Math.sin(1.15) * 9;
    c.beginPath(); c.moveTo(tx, -ty); c.lineTo(tx - pull, 0); c.lineTo(tx, ty); c.lineWidth = 0.8; c.strokeStyle = '#eee'; c.stroke();
    if (atking && p < 0.62) { L(c, tx - pull, 0, tx - pull + 13, 0, 1.2, WOOD_D); P(c, [tx - pull + 13, -1.8, tx - pull + 16.5, 0, tx - pull + 13, 1.8], STEEL, 0.8); }
    L(c, -3, 0, 0, 0, 2.4, SKIN);
    c.restore();
    L(c, 0, -18, 6 + Math.cos(aim) * (tx - pull) * 0.5, -18 + Math.sin(aim) * 3, 2.4, SKIN);
  }

  function bomber(c, o, tm) {
    var w = o.moving ? o.walk * 0.9 : 0, sw = Math.sin(w), bob = o.moving ? Math.abs(Math.cos(w)) * 1.3 : Math.sin(o.t * 2) * 0.5;
    var p = clamp(o.atk / ATK_DUR.bomber, 0, 1), atking = o.atk < ATK_DUR.bomber;
    // vung tay: lấy đà ra sau (0→.4), ném qua đầu (.4→.55), bom bay đi, về tư thế
    var arm = !atking ? 2.6 : p < 0.4 ? 2.6 + ease(p / 0.4) * 0.9 : p < 0.55 ? 3.5 - ease((p - 0.4) / 0.15) * 3.6 : -1 + ease((p - 0.55) / 0.45) * 3.6;
    var hasBomb = !atking || p < 0.5 || p > 0.85;
    limb(c, -3, -10, sw * 0.5, 10, 4, '#4a3b2b');
    limb(c, 3, -10, -sw * 0.5, 10, 4, '#4a3b2b');
    c.translate(0, -bob);
    E(c, 0, -16, 8, 7.5, tm.main);                                   // thân tròn
    RR(c, -6, -17, 12, 3, 1, LEATHER, 1);
    c.fillStyle = tm.trim; c.beginPath(); c.arc(0, -15.5, 1.3, 0, 6.28); c.fill();
    E(c, 0.5, -26, 5.4, 5, SKIN);
    RR(c, -5, -31.5, 11, 3.6, 1.6, '#3b3b46', 1.1);                 // mũ len
    // kính bảo hộ
    L(c, -5, -26.6, 6, -26.6, 1.6, '#3b3b46');
    E(c, 3.6, -26.6, 2.3, 2, '#9fe3ff', 1.1);
    c.fillStyle = '#fff'; c.fillRect(2.8, -27.6, 1, 1);
    c.fillStyle = INK; c.fillRect(2, -22.5, 4, 1);                   // ria
    var hand = limb(c, 1, -19, arm, 8, 3.2, SKIN);
    if (hasBomb) {
      var bx = hand[0] + Math.sin(arm) * 3, by = hand[1] + Math.cos(arm) * 3;
      E(c, bx, by, 4.6, 4.6, '#2a2a33');
      c.fillStyle = '#5a5a66'; c.beginPath(); c.arc(bx - 1.5, by - 1.5, 1.4, 0, 6.28); c.fill();
      L(c, bx + 1.8, by - 3.8, bx + 3.4, by - 6, 1.1, '#c9a36b');
      if ((o.t * 14 | 0) % 2 === 0) { c.fillStyle = '#ffde59'; c.beginPath(); c.arc(bx + 3.6, by - 6.6, 1.6, 0, 6.28); c.fill(); c.fillStyle = '#ff7a2f'; c.fillRect(bx + 3, by - 7.4, 1.2, 1.2); }
    }
  }

  function giant(c, o, tm) {
    var w = o.moving ? o.walk * 0.7 : 0, sw = Math.sin(w), bob = o.moving ? Math.abs(Math.cos(w)) * 2 : Math.sin(o.t * 1.6) * 0.8;
    var p = clamp(o.atk / ATK_DUR.giant, 0, 1), atking = o.atk < ATK_DUR.giant;
    // bổ rìu: nhấc qua đầu (0→.5) chậm, bổ (.5→.65) mạnh, kéo lên
    var arm = !atking ? 2.3 + sw * 0.1 : p < 0.5 ? 2.3 + ease(p / 0.5) * 1.5 : p < 0.65 ? 3.8 - ease((p - 0.5) / 0.15) * 3.3 : 0.5 + ease((p - 0.65) / 0.35) * 1.8;
    var lean = atking ? (p < 0.5 ? -0.1 * ease(p / 0.5) : p < 0.75 ? 0.16 : 0.16 * (1 - (p - 0.75) / 0.25)) : 0;
    var OGRE = '#9cc46b', OGRE_D = '#6e9446';
    c.save(); c.rotate(lean);
    limb(c, -5, -13, sw * 0.35, 13, 6.5, OGRE_D);
    limb(c, 5, -13, -sw * 0.35, 13, 6.5, OGRE_D);
    c.translate(0, -bob);
    E(c, 0, -24, 13, 13, OGRE);                                      // thân to
    E(c, 2, -20, 8, 7, '#b7d88a', 0);                                // bụng
    P(c, [-12, -16, 12, -16, 9, -9, -10, -9], tm.main, 1.4);         // khố
    c.fillStyle = tm.trim; c.fillRect(-12, -16.5, 24, 2);
    E(c, -6, -34, 6, 4.2, tm.dark);                                  // giáp vai
    c.fillStyle = STEEL; c.beginPath(); c.arc(-6, -36.5, 1.4, 0, 6.28); c.fill();
    E(c, 4, -40, 7, 6.4, OGRE);                                      // đầu
    P(c, [6.5, -36, 8, -32.5, 9, -36.3], '#fffbe8', 0.8);             // nanh
    c.fillStyle = INK; c.fillRect(2.5, -43.6, 7, 1.4);               // lông mày
    eye(c, 7.5, -41, o.t + 2.1);
    // tay + rìu
    var hand = limb(c, 4, -31, arm, 13, 5.5, OGRE);
    c.save(); c.translate(hand[0], hand[1]); c.rotate(-arm + Math.PI);
    L(c, 0, 6, 0, -22, 3, WOOD);
    c.beginPath(); c.moveTo(0, -21); c.quadraticCurveTo(12, -26, 11, -13); c.quadraticCurveTo(6, -16, 0, -14); c.closePath();
    c.fillStyle = STEEL; c.fill(); c.lineWidth = 1.5; c.strokeStyle = INK; c.stroke();
    c.strokeStyle = '#fff9'; c.lineWidth = 1; c.beginPath(); c.moveTo(10.5, -23); c.quadraticCurveTo(11.5, -18, 10.5, -14); c.stroke();
    c.restore();
    c.restore();
  }

  // Đặc công: nón lá, ba lô bộc phá, xẻng. Đòn = một nhát xẻng (đào đất / gài bộc phá).
  function sapper(c, o, tm) {
    var w = o.moving ? o.walk : 0, sw = Math.sin(w), bob = o.moving ? Math.abs(Math.cos(w)) * 1.2 : Math.sin(o.t * 2) * 0.4;
    var p = clamp(o.atk / ATK_DUR.sapper, 0, 1), atking = o.atk < ATK_DUR.sapper;
    // góc tay (0 = thẳng xuống): cầm xẻng chéo trước; đào = đâm xuống trước rồi hất ngược lên
    var arm = !atking ? 1.15 + sw * 0.12 : p < 0.4 ? 1.15 - ease(p / 0.4) * 0.95 : 0.2 + ease((p - 0.4) / 0.6) * 1.6;
    limb(c, -2.4, -10, sw * 0.6, 10, 3.1, '#3f4a2c');
    limb(c, 2.4, -10, -sw * 0.6, 10, 3.1, '#3f4a2c');
    c.translate(0, -bob);
    // ba lô bộc phá: 3 thỏi đỏ buộc dây
    RR(c, -10, -22, 6, 11, 1.6, '#6b4a2a', 1.2);
    for (var k = 0; k < 3; k++) RR(c, -9.6 + k * 1.8, -24.5, 1.6, 4, 0.6, '#c0392b', 0.6);
    L(c, -10, -17, -4, -17, 0.9, '#d8c08a');
    RR(c, -5, -21, 10, 12, 3, tm.main);                           // áo
    RR(c, -5, -12.6, 10, 2.4, 1, LEATHER, 1);                      // thắt lưng
    c.fillStyle = tm.trim; c.fillRect(-1, -12.5, 2, 2.2);
    E(c, 0.5, -25, 4.8, 4.8, SKIN);                                // đầu
    // nón lá: tam giác bẹt, vành rộng, có quai
    P(c, [-8.5, -27.2, 9.5, -27.2, 0.6, -35], '#ecd79b', 1.2);
    c.strokeStyle = 'rgba(150,110,40,.55)'; c.lineWidth = 0.7; c.beginPath();
    c.moveTo(-4.3, -27.4); c.lineTo(-1.6, -31); c.moveTo(5.3, -27.4); c.lineTo(2.8, -31); c.stroke();
    L(c, -3, -26, 0, -21.2, 0.5, '#7a5a2a');
    eye(c, 3.2, -24.4, o.t + 0.4);
    // xẻng: cán gỗ theo hướng tay, lưỡi thép ở đầu
    var hand = limb(c, 1, -18.5, arm, 7, 2.6, SKIN);
    var dx = Math.sin(arm), dy = Math.cos(arm);
    L(c, hand[0] - dx * 7, hand[1] - dy * 7, hand[0] + dx * 9, hand[1] + dy * 9, 1.6, WOOD);
    c.save(); c.translate(hand[0] + dx * 11, hand[1] + dy * 11); c.rotate(-arm);
    P(c, [-2.6, -2.5, 2.6, -2.5, 2.2, 2.4, 0, 4.2, -2.2, 2.4], STEEL, 1);
    c.restore();
    if (atking && p > 0.45 && p < 0.9) {                           // đất văng
      c.fillStyle = '#9a6a3f';
      for (var d = 0; d < 3; d++) c.fillRect(hand[0] + dx * 12 - 2 + d * 2.5, hand[1] + dy * 12 - 4 - (p - 0.45) * 18 - d * 1.5, 1.8, 1.8);
    }
  }

  var RIG = { knight: knight, rusher: rusher, archer: archer, bomber: bomber, giant: giant, sapper: sapper };

  function draw(ctx, type, o) {
    var rig = RIG[type]; if (!rig) return;
    var tm = TEAM[o.team] || TEAM.L;
    var s = o.s || 1, dead = o.dead || 0;
    ctx.save();
    ctx.translate(o.x, o.y);
    // bóng đổ (không lật, không ngã)
    if (dead < 0.6) {
      ctx.fillStyle = dead ? 'rgba(0,0,0,' + (0.2 * (1 - dead)) + ')' : 'rgba(0,0,0,0.2)';
      ctx.beginPath(); ctx.ellipse(0, 1.5, 11 * s * (type === 'rusher' ? 1.6 : type === 'giant' ? 1.4 : 1), 3.4 * s, 0, 0, 6.2832); ctx.fill();
    }
    if (dead > 0) { ctx.globalAlpha *= clamp(1.2 - dead * 1.2, 0, 1); ctx.rotate(-o.dir * ease(clamp(dead * 1.6, 0, 1)) * 1.45); }
    // trúng đòn: giật lùi + nháy sáng
    var hurt = o.hurt || 0;
    if (hurt > 0) ctx.translate(-o.dir * hurt * 2.2, 0);
    if (o.lean) ctx.rotate((o.dir < 0 ? -1 : 1) * o.lean);   // khom người (bò trong hầm)
    ctx.scale(s * (o.dir < 0 ? -1 : 1), s);
    if (hurt > 0.05) flashed(ctx, rig, o, tm, hurt); else rig(ctx, o, tm);
    ctx.restore();
  }

  // Nháy sáng khi trúng đòn — tương đương brightness(1 + 1.6·hurt) cũ (màu × hệ số, mực đen vẫn
  // đen) nhưng KHÔNG dùng ctx.filter: trên Chrome filter đẩy từng nét vẽ qua bộ lọc riêng, giao
  // tranh 8v8 từng tụt khung p95 85ms, 18 lính cùng nháy còn 3fps (wiki ch_arcade
  // docs/castle-render-performance.md). Cách làm: vẽ lính vào MỘT canvas nháp dùng lại (cùng phép
  // biến đổi, cùng phần lẻ pixel), dán về canvas chính, rồi dán thêm 1–2 lần chế độ 'lighter'
  // (cộng màu) với độ mờ = phần sáng thêm.
  var FL = null, FLC = null, FL_N = 0;
  function flashed(ctx, rig, o, tm, hurt) {
    var m = ctx.getTransform(), k = Math.sqrt(m.a * m.a + m.b * m.b);
    // khung vuông quanh điểm (0,-20) của rig, nửa cạnh 40 đơn vị (giant + vũ khí vẫn lọt)
    var H = Math.ceil(40 * k) + 2, N = 2 * H;
    var ox = Math.floor(m.c * -20 + m.e) - H, oy = Math.floor(m.d * -20 + m.f) - H;
    if (!FL) { FL = document.createElement('canvas'); FLC = FL.getContext('2d'); }
    if (N > FL_N) { FL_N = N; FL.width = FL.height = N; }
    FLC.setTransform(1, 0, 0, 1, 0, 0); FLC.globalCompositeOperation = 'source-over'; FLC.globalAlpha = 1;
    FLC.clearRect(0, 0, N, N);
    FLC.setTransform(m.a, m.b, m.c, m.d, m.e - ox, m.f - oy);
    rig(FLC, o, tm);
    ctx.setTransform(1, 0, 0, 1, 0, 0);          // caller đang trong save()/restore(): trả lại transform/alpha/composite
    ctx.drawImage(FL, 0, 0, N, N, ox, oy, N, N);
    var ga = ctx.globalAlpha, extra = hurt * 1.6;
    ctx.globalCompositeOperation = 'lighter';
    for (; extra > 0.02; extra -= 1) { ctx.globalAlpha = ga * Math.min(1, extra); ctx.drawImage(FL, 0, 0, N, N, ox, oy, N, N); }
  }

  // Thẻ bài: lính đứng tại chỗ bước nhịp, cứ ~2,4s vung một đòn. Vẽ vào canvas nhỏ.
  var CARD_FIT = { knight: [0.92, 0.9], rusher: [0.66, 0.92], archer: [0.92, 0.9], bomber: [0.9, 0.9], giant: [0.6, 0.98], sapper: [0.88, 0.9] };
  function drawCard(cv, type, team, t, ready) {
    var c = cv.getContext('2d'), w = cv.width, h = cv.height;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h);
    var fit = CARD_FIT[type] || [0.9, 0.9];
    var s = h / 34 * fit[0];
    var cyc = (t + type.length * 0.37) % 2.4;
    var atk = ready ? cyc - 1.4 : Infinity;
    draw(c, type, { x: w / 2 - (type === 'rusher' ? 2 * s : 0), y: h * fit[1], s: s, dir: 1, team: team || 'L',
      walk: t * 7, moving: ready && atk < 0, atk: atk >= 0 ? atk : Infinity, t: t });
  }

  root.CastleSprites = { draw: draw, drawCard: drawCard, ATK_DUR: ATK_DUR, TEAM: TEAM };
})(typeof self !== 'undefined' ? self : this);
