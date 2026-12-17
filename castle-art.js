/* castle-art.js — lâu đài, pháo, trời đất của Castle Busters, vẽ bằng code (không asset ngoài).

   Phong cách (art.json): flat-vector viền mực #1d1626 như sprites.js, sáng trên-trái, bóng
   dưới-phải, bóng tối xoay hue (không trộn đen). Chỉ VẼ — không đổi hitbox, số gạch hay luật.

   - Gạch: tile render MỘT lần ra canvas phụ theo (chất liệu, biến thể, hàng chẵn/lẻ, mức nứt,
     gia cố) rồi mỗi khung chỉ drawImage. Viền ngoài cả khối = vẽ mỗi viên một hình chữ nhật mực
     nở 1.5px TRƯỚC, rồi tile đè lên: hợp các hình chữ nhật chính là đường viền bóng.
   - Mỗi viên mang trang trí theo hàng gốc (cổng, cửa sổ, lỗ châu mai, cờ treo); viên nào vỡ thì
     trang trí vỡ theo, viên trên rơi xuống thì trang trí rơi theo.
   - Đỉnh cột: răng cưa khi viên đỉnh gốc còn; mất viên đỉnh thì mép vỡ lởm chởm. Tháp giữa có
     mái nhọn + cờ bay; mất đỉnh thì mái rơi xuống (hiệu ứng).
   - Nền trời theo đấu trường: cache ra canvas phụ, mây trôi + hạt môi trường tính theo thời gian
     (không giữ trạng thái). */
(function (root) {
  'use strict';
  var INK = '#1d1626';
  var TEAM = {
    L: { main: '#2f86e8', dark: '#1b4f99', light: '#8cc8ff', trim: '#ffd24a' },
    R: { main: '#e2473c', dark: '#97261f', light: '#ffa08f', trim: '#ffd24a' }
  };
  // Chất liệu lâu đài. id trùng R.SKINS (rules.js). shadow = bóng xoay về tím/xanh.
  var MAT = {
    default:   { body: '#a7afc2', light: '#dfe4ee', dark: '#6c6f92', mortar: '#46465f', pat: 'stone', moss: '#78a457' },
    redstone:  { body: '#c75a40', light: '#f39a6e', dark: '#87304c', mortar: '#52203a', pat: 'stone', ember: '#ffb347' },
    ice:       { body: '#a9e0f5', light: '#f2fdff', dark: '#5c95d4', mortar: '#3e6aa8', pat: 'ice' },
    bamboo:    { body: '#b9cc60', light: '#e6f09a', dark: '#6b8a3d', mortar: '#3f5226', pat: 'bamboo', rope: '#d6b46a' },
    sandstone: { body: '#e6b872', light: '#fadfa4', dark: '#ad7348', mortar: '#744a35', pat: 'sand' },
    obsidian:  { body: '#5f5780', light: '#9a92c0', dark: '#312a4e', mortar: '#15111d', pat: 'obsidian', ember: '#ff7a2f' }
  };
  // Đấu trường: bầu trời, núi xa, đồi, mặt đất, đất cắt lớp, hạt môi trường.
  var ARENA = {
    meadow:  { sky: ['#4fb0f2', '#a9defc', '#fdf1c8'], sun: '#fff6c8', far: '#9bbfdc', mid: '#94d07a', near: '#6fba5c',
      surf: '#7cca60', surfD: '#4f9a3e', soil: ['#9a6a3f', '#7a5230', '#5b3b22'], cloud: '#ffffff', amb: 'pollen', props: 'trees' },
    desert:  { sky: ['#f3955a', '#ffcf94', '#fff0c8'], sun: '#fff2bd', far: '#d38a5f', mid: '#e7ae6c', near: '#d99c58',
      surf: '#efc47c', surfD: '#c38e4c', soil: ['#c08a52', '#a06c3c', '#7a4e2a'], cloud: '#fff1dc', amb: 'dust', props: 'cactus' },
    snow:    { sky: ['#86aee3', '#cde1fa', '#f5f9ff'], sun: '#ffffff', far: '#aac2e3', cap: '#f6fbff', mid: '#dde8f6', near: '#c4d5ec',
      surf: '#f5f9ff', surfD: '#b4c7e3', soil: ['#8a7c76', '#6c5f5c', '#4d4244'], cloud: '#ffffff', amb: 'snow', props: 'pines' },
    bamboo:  { sky: ['#7ec8b2', '#c4ead6', '#f3fbe8'], sun: '#fffbe0', far: '#8ebda8', mid: '#74b08b', near: '#5a9c6c',
      surf: '#71c05e', surfD: '#488d3d', soil: ['#8a6a40', '#6c5030', '#4e3a22'], cloud: '#f4fff8', amb: 'leaves', props: 'bamboo', karst: true },
    volcano: { sky: ['#291b44', '#8a3a5c', '#ff9858'], sun: '#ffcf8a', far: '#3b2a4a', mid: '#4b3247', near: '#3a2834',
      surf: '#5d4549', surfD: '#3a2a30', soil: ['#4a3a3e', '#36292e', '#241b20'], cloud: '#6b5a70', amb: 'embers', props: 'rocks', night: true, volcano: true }
  };

  // ---------- tiện ích màu + ngẫu nhiên có hạt ----------
  var HEXC = {};
  function rgb(h) {
    if (HEXC[h]) return HEXC[h];
    var s = h.replace('#', '');
    return (HEXC[h] = [parseInt(s.substr(0, 2), 16), parseInt(s.substr(2, 2), 16), parseInt(s.substr(4, 2), 16)]);
  }
  function mix(a, b, t) {
    var A = rgb(a), B = rgb(b);
    return 'rgb(' + Math.round(A[0] + (B[0] - A[0]) * t) + ',' + Math.round(A[1] + (B[1] - A[1]) * t) + ',' + Math.round(A[2] + (B[2] - A[2]) * t) + ')';
  }
  function alpha(h, a) { var A = rgb(h); return 'rgba(' + A[0] + ',' + A[1] + ',' + A[2] + ',' + a + ')'; }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function mkCanvas(w, h) { var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.ceil(w)); cv.height = Math.max(1, Math.ceil(h)); return cv; }

  // ---------- tile gạch ----------
  var BW = 20, BH = 15, K = 2, TILES = {};
  function setup(bw, bh, k) {
    k = Math.max(1, Math.min(3, k || 1));
    if (bw === BW && bh === BH && k === K) return;
    BW = bw; BH = bh; K = k; TILES = {};
  }
  // một khối đá: thân gradient, sáng trên-trái, bóng dưới-phải
  function block(c, x, y, w, h, m, v) {
    var top = mix(m.body, m.light, 0.3 + 0.06 * v), bot = v === 2 ? mix(m.body, m.dark, 0.12) : m.body;
    var g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, top); g.addColorStop(1, bot);
    rr(c, x, y, w, h, 1.8); c.fillStyle = g; c.fill();
    c.fillStyle = alpha(m.dark, 0.6); c.fillRect(x + 1.2, y + h - 2, w - 1.6, 2); c.fillRect(x + w - 1.7, y + 1.2, 1.7, h - 2.4);
    c.fillStyle = alpha(m.light, 0.85); c.fillRect(x + 1.2, y + 0.9, w - 3, 1.3); c.fillRect(x + 0.9, y + 1.2, 1.2, h - 3.4);
  }
  function speckle(c, x, y, w, h, col, n, seed) {
    c.fillStyle = col;
    for (var i = 0; i < n; i++) { var px = x + 2 + hash(seed + i) * (w - 4), py = y + 2.5 + hash(seed + i + 9) * (h - 5); c.fillRect(px, py, 1.2, 1.2); }
  }
  function crack(c, x0, y0, segs, dir, m) {
    var x = x0, y = y0, pts = [[x, y]];
    for (var i = 0; i < segs.length; i++) { x += segs[i][0] * dir; y += segs[i][1]; pts.push([x, y]); }
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); pts.forEach(function (p, i) { if (i) c.lineTo(p[0] + 0.6, p[1] + 0.6); else c.moveTo(p[0] + 0.6, p[1] + 0.6); });
    c.strokeStyle = alpha(m.light, 0.7); c.lineWidth = 0.9; c.stroke();
    c.beginPath(); pts.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); });
    c.strokeStyle = m.mortar; c.lineWidth = 1.3; c.stroke();
  }
  function buildTile(theme, v, par, dmg, reinf) {
    var m = MAT[theme] || MAT.default, w = BW, h = BH;
    var cv = mkCanvas(w * K, h * K), c = cv.getContext('2d');
    c.scale(K, K);
    c.fillStyle = m.mortar; c.fillRect(0, 0, w, h);
    var g = 0.7;   // nửa mạch vữa
    if (m.pat === 'bamboo') {
      // 3 thân tre dựng đứng, mắt tre so le, dây buộc ở hàng lẻ
      var pw = w / 3;
      for (var i = 0; i < 3; i++) {
        var px = i * pw + 0.5, lg = c.createLinearGradient(px, 0, px + pw - 1, 0);
        lg.addColorStop(0, m.light); lg.addColorStop(0.45, m.body); lg.addColorStop(1, m.dark);
        rr(c, px, 0.4, pw - 1, h - 0.8, 2); c.fillStyle = lg; c.fill();
        var ny = h * (0.25 + 0.45 * hash(v * 7 + i + par * 3));
        c.fillStyle = m.dark; c.fillRect(px, ny, pw - 1, 1.4);
        c.fillStyle = alpha(m.light, 0.8); c.fillRect(px, ny + 1.4, pw - 1, 0.7);
      }
      if (par) { c.fillStyle = m.rope; c.fillRect(0, h * 0.42, w, 2.2); c.fillStyle = alpha(m.dark, 0.7); c.fillRect(0, h * 0.42 + 2.2, w, 0.7); }
    } else {
      // xây so le: hàng chẵn 1 viên nguyên, hàng lẻ 2 nửa viên ⇒ ghép cột ra mạch chữ công
      var parts = par ? [[g, w / 2 - g * 2], [w / 2 + g, w / 2 - g * 2]] : [[g, w - g * 2]];
      for (var p = 0; p < parts.length; p++) {
        var bx = parts[p][0], bw = parts[p][1];
        block(c, bx, g, bw, h - g * 2, m, (v + p) % 3);
        if (m.pat === 'ice') {
          c.fillStyle = 'rgba(255,255,255,.42)';
          c.beginPath(); c.moveTo(bx + bw * 0.18, h - 2); c.lineTo(bx + bw * 0.42, 2); c.lineTo(bx + bw * 0.56, 2); c.lineTo(bx + bw * 0.32, h - 2); c.fill();
          if (v === 1 && p === 0) { c.fillStyle = '#fff'; c.fillRect(bx + bw * 0.75, h * 0.3, 1, 3); c.fillRect(bx + bw * 0.75 - 1, h * 0.3 + 1, 3, 1); }
        } else if (m.pat === 'obsidian') {
          c.fillStyle = 'rgba(200,190,255,.18)';
          c.beginPath(); c.moveTo(bx + bw * 0.12, h - 2); c.lineTo(bx + bw * 0.3, 2); c.lineTo(bx + bw * 0.38, 2); c.lineTo(bx + bw * 0.2, h - 2); c.fill();
          if (v > 0 && p === 0) {   // khe dung nham phát sáng
            c.save(); c.shadowColor = m.ember; c.shadowBlur = 3; c.strokeStyle = m.ember; c.lineWidth = 1;
            c.beginPath(); c.moveTo(bx + bw * 0.55, h - 1.5); c.lineTo(bx + bw * 0.66, h * 0.55); c.lineTo(bx + bw * 0.6, h * 0.35); c.stroke(); c.restore();
          }
        } else {
          speckle(c, bx, g, bw, h - g * 2, alpha(m.dark, 0.55), 2, v * 13 + p * 5 + par);
          if (m.pat === 'sand') { c.fillStyle = alpha(m.light, 0.55); c.fillRect(bx + 1.5, h * 0.56, bw - 3, 0.9); }
          if (m.moss && v === 2 && p === 0) {
            c.fillStyle = m.moss;
            c.beginPath(); c.ellipse(bx + 3, h - 2.2, 3, 1.8, 0, 0, 6.3); c.ellipse(bx + 6, h - 1.8, 2.2, 1.4, 0, 0, 6.3); c.fill();
          }
          if (m.ember && v === 1 && p === 0) { c.fillStyle = m.ember; c.fillRect(bx + bw * 0.7, h * 0.4, 1.6, 1.6); }
        }
      }
    }
    if (reinf) {
      // tiền đồn: gạch gia cố — nẹp sắt hai góc trên + đinh tán
      c.fillStyle = '#3c3a4c';
      c.fillRect(0.6, 0.6, 4.2, 1.6); c.fillRect(0.6, 0.6, 1.6, 4.2);
      c.fillRect(w - 4.8, 0.6, 4.2, 1.6); c.fillRect(w - 2.2, 0.6, 1.6, 4.2);
      c.fillStyle = '#a9a6bd'; c.fillRect(2.4, 2.4, 1, 1); c.fillRect(w - 3.4, 2.4, 1, 1);
    }
    if (dmg >= 1) crack(c, w * (0.28 + 0.18 * (v % 2)), 1.2, [[2, 3], [-1.5, 3], [2.5, 3.5], [-1, 3]], 1, m);
    if (dmg >= 2) {
      crack(c, w - 2, h - 1.5, [[-3, -2.5], [-1.5, -3], [-3, -1.5]], 1, m);
      c.fillStyle = m.mortar; c.beginPath(); c.moveTo(w, 0); c.lineTo(w - 5, 0); c.lineTo(w, 4); c.fill();   // mẻ góc
      c.fillStyle = alpha(m.dark, 0.25); c.fillRect(0, 0, w, h);
    }
    return cv;
  }
  function tile(theme, v, par, dmg, reinf) {
    var key = theme + v + par + dmg + (reinf ? 'r' : '');
    return TILES[key] || (TILES[key] = buildTile(theme, v, par, dmg, reinf));
  }

  // ---------- trang trí theo viên ----------
  // cols[0] = cột NGOÀI cùng, cols[n-1] = cột sát giữa sân (cổng ra quân).
  function assignDeco(fort) {
    var n = fort.cols.length, keep = (n - 1) >> 1;
    for (var i = 0; i < n; i++) {
      var col = fort.cols[i], h0 = col.heights0 || col.bricks.length;
      for (var j = 0; j < col.bricks.length; j++) {
        var b = col.bricks[j];
        if (b.v != null) continue;
        b.v = Math.floor(hash(i * 31 + j * 7 + (fort.side === 'R' ? 101 : 0)) * 3);
        b.par = j % 2;
        b.top = j === h0 - 1;
        b.deco = null;
        if (fort.outpost) { if (j === h0 - 3) b.deco = 'slit'; continue; }
        if (i === n - 1 && j === 0) b.deco = 'gate';
        else if (i === keep) b.deco = j === 2 ? 'window' : j === h0 - 3 ? 'banner' : j === h0 - 2 ? 'window2' : null;
        else if (j === Math.max(1, h0 - 3)) b.deco = 'slit';
      }
    }
    fort._artInit = true;
  }
  function drawGate(c, x, y, w, h, tm) {
    var gx = x + w * 0.17, gw = w * 0.66, top = y - h * 0.28, bot = y + h;
    c.beginPath(); c.moveTo(gx, bot); c.lineTo(gx, top + gw / 2); c.arc(gx + gw / 2, top + gw / 2, gw / 2, Math.PI, 0); c.lineTo(gx + gw, bot); c.closePath();
    c.fillStyle = INK; c.fill();
    var ix = gx + 1.3, iw = gw - 2.6;
    c.beginPath(); c.moveTo(ix, bot); c.lineTo(ix, top + gw / 2 + 0.6); c.arc(ix + iw / 2, top + gw / 2 + 0.6, iw / 2, Math.PI, 0); c.lineTo(ix + iw, bot); c.closePath();
    c.fillStyle = '#8b5a2f'; c.fill();
    c.fillStyle = '#5e3b1d'; c.fillRect(ix + iw * 0.33, top + 2, 0.9, bot - top - 2); c.fillRect(ix + iw * 0.66, top + 2, 0.9, bot - top - 2);
    c.fillStyle = '#3c3a4c'; c.fillRect(ix, top + (bot - top) * 0.45, iw, 1.6); c.fillRect(ix, top + (bot - top) * 0.78, iw, 1.6);
    c.fillStyle = tm.trim; c.beginPath(); c.arc(ix + iw * 0.8, top + (bot - top) * 0.62, 0.9, 0, 6.3); c.fill();
  }
  function drawWindow(c, x, y, w, h, night, t, small) {
    var ww = w * (small ? 0.26 : 0.32), wh = h * (small ? 0.5 : 0.62), wx = x + (w - ww) / 2, wy = y + (h - wh) / 2 + 0.5;
    c.beginPath(); c.moveTo(wx, wy + wh); c.lineTo(wx, wy + ww / 2); c.arc(wx + ww / 2, wy + ww / 2, ww / 2, Math.PI, 0); c.lineTo(wx + ww, wy + wh); c.closePath();
    c.fillStyle = INK; c.fill();
    if (night) { c.fillStyle = 'rgba(255,200,90,' + (0.75 + 0.2 * Math.sin(t * 7 + x)) + ')'; c.fill(); }
    c.fillStyle = night ? 'rgba(120,60,10,.6)' : 'rgba(255,255,255,.25)'; c.fillRect(wx + ww / 2 - 0.4, wy + 1, 0.8, wh - 1);
  }
  function drawSlit(c, x, y, w, h) {
    c.fillStyle = INK;
    c.fillRect(x + w / 2 - 0.9, y + h * 0.2, 1.8, h * 0.6); c.fillRect(x + w / 2 - 2.4, y + h * 0.42, 4.8, 1.5);
  }
  function drawBanner(c, x, y, w, h, tm, t) {
    var bw = w * 0.6, bx = x + (w - bw) / 2, by = y + 2, bh = h * 1.75, wave = Math.sin(t * 2.6 + x * 0.05) * 0.9;
    c.fillStyle = '#5e3b1d'; c.fillRect(x + w * 0.1, by - 1.2, w * 0.8, 1.8);
    c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + bw, by);
    c.lineTo(bx + bw + wave, by + bh); c.lineTo(bx + bw / 2 + wave * 0.5, by + bh - 3.5); c.lineTo(bx + wave, by + bh); c.closePath();
    c.fillStyle = tm.main; c.fill(); c.lineWidth = 1; c.strokeStyle = INK; c.stroke();
    c.fillStyle = tm.dark; c.fillRect(bx + bw * 0.62, by + 0.5, bw * 0.38 - 0.5, bh * 0.82);
    c.fillStyle = tm.trim; c.fillRect(bx + 0.5, by + 2, bw - 1, 1);
    // biểu tượng: vương miện nhỏ
    var cx = bx + bw / 2 + wave * 0.3, cy = by + bh * 0.42;
    c.beginPath(); c.moveTo(cx - 2.6, cy + 1.6); c.lineTo(cx - 2.6, cy - 1.4); c.lineTo(cx - 1.2, cy); c.lineTo(cx, cy - 2); c.lineTo(cx + 1.2, cy); c.lineTo(cx + 2.6, cy - 1.4); c.lineTo(cx + 2.6, cy + 1.6); c.closePath();
    c.fillStyle = tm.trim; c.fill();
  }
  function merlon(c, x, y, w, h, m) {
    c.fillStyle = INK; c.fillRect(x - 1.3, y - 1.3, w + 2.6, h + 1.3);
    block(c, x, y, w, h, m, 0);
  }
  function brokenTop(c, x, y, w, m, seed) {
    var n = 5, pts = [];
    for (var i = 0; i <= n; i++) pts.push([x + w * i / n, y - (hash(seed + i) * 4.2 + (i % 2 ? 0.5 : 2))]);
    c.beginPath(); c.moveTo(x, y + 1);
    pts.forEach(function (p) { c.lineTo(p[0], p[1]); });
    c.lineTo(x + w, y + 1); c.closePath();
    c.fillStyle = m.body; c.fill(); c.lineWidth = 1.3; c.strokeStyle = INK; c.stroke();
    c.fillStyle = alpha(m.dark, 0.5); c.fillRect(x + 1, y - 1, w - 2, 1.5);
  }
  function drawRoof(c, cx, y, w, h, tm, t) {
    var ow = w / 2 + 3.5;
    c.beginPath(); c.moveTo(cx - ow, y + 1); c.quadraticCurveTo(cx - ow * 0.35, y - h * 0.35, cx, y - h); c.quadraticCurveTo(cx + ow * 0.35, y - h * 0.35, cx + ow, y + 1); c.closePath();
    c.fillStyle = tm.main; c.fill();
    c.save(); c.clip();
    c.fillStyle = tm.dark; c.fillRect(cx + 1, y - h, ow, h + 2);                       // nửa phải trong bóng
    c.strokeStyle = alpha(tm.dark, 0.9); c.lineWidth = 1;
    for (var k = 1; k <= 3; k++) { var yy = y - h + h * k / 4; c.beginPath(); c.moveTo(cx - ow, yy); c.quadraticCurveTo(cx, yy + 2.5, cx + ow, yy); c.stroke(); }
    c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(cx - ow, y - h, ow * 0.55, h);
    c.restore();
    c.lineWidth = 1.4; c.strokeStyle = INK;
    c.beginPath(); c.moveTo(cx - ow, y + 1); c.quadraticCurveTo(cx - ow * 0.35, y - h * 0.35, cx, y - h); c.quadraticCurveTo(cx + ow * 0.35, y - h * 0.35, cx + ow, y + 1); c.closePath(); c.stroke();
    // cột cờ + cờ bay
    var py = y - h, ph = h * 0.9;
    c.strokeStyle = INK; c.lineWidth = 2.6; c.beginPath(); c.moveTo(cx, py); c.lineTo(cx, py - ph); c.stroke();
    c.strokeStyle = '#d9c9a8'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(cx, py); c.lineTo(cx, py - ph); c.stroke();
    var fw = w * 0.85, fh = h * 0.42, dir = 1, fy = py - ph + 1;
    c.beginPath(); c.moveTo(cx, fy);
    for (var s = 1; s <= 6; s++) { var fx = cx + dir * fw * s / 6; c.lineTo(fx, fy + Math.sin(t * 6 - s * 0.9) * 1.6 * s / 6); }
    for (var s2 = 6; s2 >= 0; s2--) { var fx2 = cx + dir * fw * s2 / 6; c.lineTo(fx2, fy + fh * (s2 === 6 ? 0.5 : 1) + Math.sin(t * 6 - s2 * 0.9) * 1.6 * s2 / 6); }
    c.closePath(); c.fillStyle = tm.main; c.fill(); c.lineWidth = 1.1; c.strokeStyle = INK; c.stroke();
    c.fillStyle = tm.trim; c.beginPath(); c.arc(cx, py - ph - 1, 1.8, 0, 6.3); c.fill();
  }

  // mái rơi + mảnh lớn: hiệu ứng riêng của module (cập nhật bằng dt khi vẽ)
  var FX = [];
  function stepFx(c, dt, groundY) {
    for (var i = FX.length - 1; i >= 0; i--) {
      var f = FX[i];
      f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.vr * dt; f.life -= dt;
      if (f.y > groundY - 4) { f.y = groundY - 4; f.vy *= -0.25; f.vx *= 0.6; f.vr *= 0.5; }
      if (f.life <= 0) { FX.splice(i, 1); continue; }
      c.save(); c.globalAlpha = Math.min(1, f.life * 2); c.translate(f.x, f.y); c.rotate(f.rot);
      if (f.kind === 'roof') drawRoof(c, 0, f.h * 0.5, f.w, f.h, f.tm, 0);
      c.restore();
    }
  }

  // ---------- lâu đài ----------
  // o: { theme, team:'L'|'R', bw, bh, groundY, t, night, field, cache, k }
  // o.cache (trận đấu): phần TĨNH (bóng, viền, gạch, cổng, lỗ châu mai, răng cưa, đổ nát, cửa sổ
  // ban ngày) nướng ra canvas phụ theo tỉ lệ thiết bị o.k, chỉ vẽ lại khi gạch đổi; mỗi khung
  // chỉ còn 1 drawImage + phần ĐỘNG (gạch nháy, cờ, mái + cờ mái, cửa sổ đêm). Không có o.cache
  // (diorama, xem trước) thì vẽ thẳng như cũ. Sân trống từng tốn 653 lệnh vẽ/khung (V2 trong wiki).
  var ST = 1, DYN = 2;
  function drawFort(c, fort, o) {
    if (!fort._artInit) assignDeco(fort);
    if (!o.cache) { fortPass(c, fort, o, ST | DYN); return; }
    var fc = fortCache(fort, o);
    if (fc.w > 0) {
      // dán đúng lưới pixel thiết bị (online VX lẻ, rung màn hình) để ảnh nướng không bị nội suy nhoè
      var m = c.getTransform();
      if (m.b === 0 && m.c === 0 && Math.abs(m.a - o.k) < 1e-6 && Math.abs(m.d - o.k) < 1e-6) {
        c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
        c.drawImage(fc.cv, 0, 0, fc.pw, fc.ph, Math.round(fc.x * m.a + m.e), Math.round(fc.y * m.d + m.f), fc.pw, fc.ph);
        c.restore();
      } else c.drawImage(fc.cv, 0, 0, fc.pw, fc.ph, fc.x, fc.y, fc.w, fc.h);
    }
    fortPass(c, fort, o, DYN);
  }
  // Chữ ký mọi thứ lớp tĩnh phụ thuộc: vị trí cột, số gạch, toạ độ + mức hư của từng viên,
  // kích thước gạch, mặt đất, tỉ lệ thiết bị, chất liệu, ngày/đêm.
  function fortSig(fort, o) {
    var full = fort.brickHp || 2, h = (Math.round(o.k * 100) * 31 + o.bw * 7 + o.bh * 13 + Math.round(o.groundY * 4) + (o.night ? 5 : 0)) | 0;
    for (var i = 0; i < fort.cols.length; i++) {
      var col = fort.cols[i];
      h = (h * 31 + Math.round(col.x * 4)) | 0; h = (h * 31 + col.bricks.length + 1) | 0;
      for (var j = 0; j < col.bricks.length; j++) {
        var b = col.bricks[j], hpf = b.hp / full;
        h = (h * 31 + Math.round(b.y * 4)) | 0; h = (h * 31 + (hpf >= 0.999 ? 0 : hpf > 0.4 ? 1 : 2)) | 0;
      }
    }
    return h;
  }
  function fortCache(fort, o) {
    var fc = fort._fc || (fort._fc = { cv: mkCanvas(1, 1), sig: null, theme: null, x: 0, y: 0, w: 0, h: 0, pw: 0, ph: 0 });
    var sig = fortSig(fort, o);
    if (sig === fc.sig && fc.theme === o.theme) return fc;
    fc.sig = sig; fc.theme = o.theme;
    var k = o.k, bw = o.bw, bh = o.bh, x0 = 1e9, x1 = -1e9, top = o.groundY;
    for (var i = 0; i < fort.cols.length; i++) {
      var col = fort.cols[i]; x0 = Math.min(x0, col.x); x1 = Math.max(x1, col.x + bw);
      for (var j = 0; j < col.bricks.length; j++) top = Math.min(top, col.bricks[j].y);
    }
    if (x0 > x1) { fc.w = 0; return fc; }
    // lề: bóng đổ nở 8px, đổ nát nở 3px, lan can tiền đồn / răng cưa / đỉnh vỡ cao ≤ 9px
    var pad = 14, ax = Math.floor((x0 - pad) * k) / k, ay = Math.floor((top - bh - pad) * k) / k;
    var pw = Math.ceil((x1 + pad - ax) * k), ph = Math.ceil((o.groundY + 12 - ay) * k);
    if (fc.cv.width < pw || fc.cv.height < ph) { fc.cv.width = Math.max(fc.cv.width, pw); fc.cv.height = Math.max(fc.cv.height, ph); }
    var g = fc.cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, fc.cv.width, fc.cv.height);
    g.setTransform(k, 0, 0, k, -ax * k, -ay * k);
    fortPass(g, fort, o, ST);
    fc.x = ax; fc.y = ay; fc.pw = pw; fc.ph = ph; fc.w = pw / k; fc.h = ph / k;
    return fc;
  }
  function fortPass(c, fort, o, pass) {
    var st = pass & ST, dyn = pass & DYN;
    var m = MAT[o.theme] || MAT.default, tm = TEAM[o.team], bw = o.bw, bh = o.bh, n = fort.cols.length, keep = (n - 1) >> 1;
    var full = fort.brickHp || 2, i, j, col, b;
    if (st) {
      // 1) bóng đổ trên đất + đường viền bóng (hình chữ nhật mực nở 1.5px)
      c.fillStyle = 'rgba(20,10,30,.16)';
      var x0 = 1e9, x1 = -1e9; for (i = 0; i < n; i++) { x0 = Math.min(x0, fort.cols[i].x); x1 = Math.max(x1, fort.cols[i].x + bw); }
      c.beginPath(); c.ellipse((x0 + x1) / 2, o.groundY + 2, (x1 - x0) / 2 + 8, 4, 0, 0, 6.3); c.fill();
      c.fillStyle = INK;
      for (i = 0; i < n; i++) { col = fort.cols[i]; for (j = 0; j < col.bricks.length; j++) { b = col.bricks[j]; c.fillRect(col.x - 1.5, b.y - 1.5, bw + 3, bh + 3); } }
    }
    // 2) gạch (+ nháy trắng khi trúng: phần động)
    for (i = 0; i < n; i++) {
      col = fort.cols[i];
      for (j = 0; j < col.bricks.length; j++) {
        b = col.bricks[j];
        if (b.v == null) { b.v = j % 3; b.par = j % 2; }
        if (st) {
          var hpf = b.hp / full, dmg = hpf >= 0.999 ? 0 : hpf > 0.4 ? 1 : 2;
          c.drawImage(tile(o.theme, b.v, b.par, dmg, fort.outpost), col.x, b.y, bw, bh);
        }
        if (dyn && b.flash > 0) { c.fillStyle = 'rgba(255,255,255,' + Math.min(0.7, b.flash / 0.12 * 0.7) + ')'; c.fillRect(col.x, b.y, bw, bh); }
      }
    }
    // 3) trang trí + đỉnh cột
    for (i = 0; i < n; i++) {
      col = fort.cols[i];
      var len = col.bricks.length, h0 = col.heights0 || len;
      // cửa sổ ban ngày đứng yên (lớp tĩnh); ban đêm đèn chập chờn theo t (lớp động)
      var winPass = o.night ? dyn : st;
      for (j = 0; j < len; j++) {
        b = col.bricks[j];
        if (!b.deco) continue;
        if (b.deco === 'gate') { if (st) drawGate(c, col.x, b.y, bw, bh, tm); }
        else if (b.deco === 'window') { if (winPass) drawWindow(c, col.x, b.y, bw, bh, o.night, o.t, false); }
        else if (b.deco === 'window2') { if (winPass) drawWindow(c, col.x, b.y, bw, bh, o.night, o.t + 1, true); }
        else if (b.deco === 'slit') { if (st) drawSlit(c, col.x, b.y, bw, bh); }
      }
      // cờ treo vẽ sau cùng để phủ qua mạch gạch bên dưới (bay theo t: lớp động)
      if (dyn) for (j = 0; j < len; j++) if (col.bricks[j].deco === 'banner') drawBanner(c, col.x, col.bricks[j].y, bw, bh, tm, o.t);
      if (!len) continue;
      var tb = col.bricks[len - 1], ty = tb.y;
      if (fort.outpost) {
        if (!st) continue;
        if (tb.top) {   // sàn gỗ + lan can cho lính gác
          c.fillStyle = INK; c.fillRect(col.x - 4, ty - 3.5, bw + 8, 4.5);
          c.fillStyle = '#9a6634'; c.fillRect(col.x - 3, ty - 2.6, bw + 6, 2.6);
          c.fillStyle = INK; c.fillRect(col.x - 3.5, ty - 9, 2, 6.5); c.fillRect(col.x + bw + 1.5, ty - 9, 2, 6.5);
          c.fillStyle = '#b27a40'; c.fillRect(col.x - 3, ty - 8.5, 1, 5.5); c.fillRect(col.x + bw + 2, ty - 8.5, 1, 5.5);
        } else brokenTop(c, col.x, ty, bw, m, i * 17 + 5);
        continue;
      }
      if (i === keep) {
        if (tb.top && len >= 3) { if (dyn) { drawRoof(c, col.x + bw / 2, ty, bw, bh * 1.75, tm, o.t); fort._roofGone = false; fort._roofSeen = true; } }
        else {
          if (dyn && !fort._roofGone && fort._roofSeen) {
            fort._roofGone = true;
            FX.push({ kind: 'roof', x: col.x + bw / 2, y: ty - bh, vx: (fort.side === 'L' ? -1 : 1) * (60 + Math.random() * 60), vy: -220, rot: 0, vr: (fort.side === 'L' ? -1 : 1) * 4, life: 1.6, w: bw, h: bh * 1.75, tm: tm });
          }
          if (st) brokenTop(c, col.x, ty, bw, m, i * 17 + 3);
        }
      } else if (!st) continue;
      else if (tb.top) {
        var mw = bw * 0.3, mh = bh * 0.42;
        merlon(c, col.x + 0.5, ty - mh, mw, mh, m);
        merlon(c, col.x + bw - mw - 0.5, ty - mh, mw, mh, m);
      } else brokenTop(c, col.x, ty, bw, m, i * 17 + 1);
      // đống đổ nát dưới chân cột đã mất gạch — thế giới nhớ trận đánh
      var lost = h0 - len;
      if (st && lost > 0) rubble(c, col.x, bw, o.groundY, lost, m, i * 13 + (fort.side === 'R' ? 50 : 0));
    }
    if (st) for (i = 0; i < n; i++) if (!fort.cols[i].bricks.length) rubble(c, fort.cols[i].x, bw, o.groundY, fort.cols[i].heights0 || 4, m, i * 13 + 7);
  }
  function rubble(c, x, bw, gy, lost, m, seed) {
    var k = Math.min(7, 2 + lost);
    for (var i = 0; i < k; i++) {
      var r = 2 + hash(seed + i) * 2.6, px = x - 3 + hash(seed + i + 20) * (bw + 6), py = gy - r * 0.55;
      c.beginPath(); c.ellipse(px, py, r * 1.25, r, hash(seed + i + 40) * 3, 0, 6.3);
      c.fillStyle = i % 3 ? m.body : m.dark; c.fill(); c.lineWidth = 0.9; c.strokeStyle = INK; c.stroke();
    }
  }

  // ---------- đại bác trên giàn gỗ ----------
  // o: { team, angle, cdFrac (0 = sẵn sàng), recoil 0..1, fort, bw, groundY, big }
  function drawCannon(c, pos, o) {
    var tm = TEAM[o.team], dir = Math.cos(o.angle) >= 0 ? 1 : -1;
    // giàn: 2 chân đứng xuống tới đỉnh gạch / mặt đất ngay dưới
    var legs = [pos.x - 11, pos.x + 11], deckY = pos.y + 9, foot = [];
    for (var l = 0; l < 2; l++) {
      var lx = legs[l], fy = o.groundY;
      if (o.fort) for (var i = 0; i < o.fort.cols.length; i++) {
        var col = o.fort.cols[i];
        if (lx >= col.x - 1 && lx <= col.x + o.bw + 1 && col.bricks.length) fy = Math.min(fy, col.bricks[col.bricks.length - 1].y);
      }
      foot.push(fy);
    }
    c.lineCap = 'butt';
    for (var k = 0; k < 2; k++) {
      if (foot[k] <= deckY + 1) continue;
      c.fillStyle = INK; c.fillRect(legs[k] - 2.4, deckY, 4.8, foot[k] - deckY);
      c.fillStyle = '#a16a36'; c.fillRect(legs[k] - 1.3, deckY, 2.6, foot[k] - deckY);
    }
    var lo = Math.min(foot[0], foot[1]);
    if (lo - deckY > 10) {   // giằng chéo
      c.strokeStyle = INK; c.lineWidth = 3.2;
      c.beginPath(); c.moveTo(legs[0], deckY + 2); c.lineTo(legs[1], lo - 2); c.moveTo(legs[1], deckY + 2); c.lineTo(legs[0], lo - 2); c.stroke();
      c.strokeStyle = '#8a5a2c'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(legs[0], deckY + 2); c.lineTo(legs[1], lo - 2); c.moveTo(legs[1], deckY + 2); c.lineTo(legs[0], lo - 2); c.stroke();
    }
    c.fillStyle = INK; rr(c, pos.x - 17, deckY - 1, 34, 5.5, 1.5); c.fill();
    c.fillStyle = '#b07840'; c.fillRect(pos.x - 16, deckY, 32, 3.2);
    c.fillStyle = '#7a4e26'; for (var p = -12; p <= 12; p += 8) c.fillRect(pos.x + p, deckY, 0.8, 3.2);

    c.save(); c.translate(pos.x, pos.y);
    // nòng (sau bánh xe), giật lùi khi bắn
    c.save(); c.rotate(o.angle); c.translate(-o.recoil * 6, 0);
    var L = o.big ? 28 : 25, r0 = o.big ? 6.5 : 5.6, r1 = o.big ? 5.2 : 4.4;
    c.beginPath(); c.moveTo(-7, -r0); c.lineTo(L, -r1); c.lineTo(L, r1); c.lineTo(-7, r0); c.arc(-7, 0, r0, Math.PI / 2, -Math.PI / 2); c.closePath();
    var bg = c.createLinearGradient(0, -r0, 0, r0); bg.addColorStop(0, '#6f6d86'); bg.addColorStop(0.45, '#3d3b50'); bg.addColorStop(1, '#25222f');
    c.fillStyle = bg; c.fill(); c.lineWidth = 1.4; c.strokeStyle = INK; c.stroke();
    c.fillStyle = '#87849f'; c.fillRect(4, -r0 + 0.6, 2.2, r0 * 2 - 1.2); c.fillRect(15, -r1 - 0.2, 2, r1 * 2 + 0.4);
    rr(c, L - 2.5, -r1 - 1.6, 5, r1 * 2 + 3.2, 1.5); c.fillStyle = '#4b4960'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = INK; c.stroke();
    c.fillStyle = INK; c.beginPath(); c.ellipse(L + 2.4, 0, 1.3, r1 * 0.75, 0, 0, 6.3); c.fill();
    if (o.recoil > 0.5) {   // lửa đầu nòng
      var fl = (o.recoil - 0.5) * 2;
      c.fillStyle = 'rgba(255,210,90,' + fl + ')'; c.beginPath(); c.moveTo(L + 3, -4 * fl - 2); c.lineTo(L + 3 + 14 * fl, 0); c.lineTo(L + 3, 4 * fl + 2); c.fill();
      c.fillStyle = 'rgba(255,255,220,' + fl + ')'; c.beginPath(); c.arc(L + 4, 0, 3 * fl + 1, 0, 6.3); c.fill();
    }
    c.restore();
    // bệ pháo gỗ + bánh xe (lật theo hướng bắn)
    c.save(); c.scale(dir, 1);
    c.beginPath(); c.moveTo(-12, 8); c.lineTo(-8, -3); c.lineTo(5, -3); c.lineTo(10, 8); c.closePath();
    c.fillStyle = '#a5703b'; c.fill(); c.lineWidth = 1.4; c.strokeStyle = INK; c.stroke();
    c.fillStyle = tm.main; c.fillRect(-9.5, 1, 17, 2.6); c.fillStyle = tm.trim; c.fillRect(-1.5, 1, 2, 2.6);
    c.beginPath(); c.arc(-2, 6.5, 5.2, 0, 6.3); c.fillStyle = '#6b4423'; c.fill(); c.lineWidth = 1.4; c.strokeStyle = INK; c.stroke();
    c.strokeStyle = '#c99a62'; c.lineWidth = 1;
    for (var s = 0; s < 3; s++) { var a = s * Math.PI / 3 + o.recoil * 1.2; c.beginPath(); c.moveTo(-2 - Math.cos(a) * 4, 6.5 - Math.sin(a) * 4); c.lineTo(-2 + Math.cos(a) * 4, 6.5 + Math.sin(a) * 4); c.stroke(); }
    c.fillStyle = INK; c.beginPath(); c.arc(-2, 6.5, 1.3, 0, 6.3); c.fill();
    c.restore();
    // vòng nạp đạn: cung vàng chạy quanh khi đang hồi
    if (o.cdFrac > 0) {
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(0, -1, 15, 0, 6.3); c.stroke();
      c.strokeStyle = '#ffd24a'; c.beginPath(); c.arc(0, -1, 15, -Math.PI / 2, -Math.PI / 2 + (1 - o.cdFrac) * 6.283); c.stroke();
    }
    c.restore();
  }

  // ---------- trời + phông nền (toạ độ màn hình) ----------
  var BD = {}, BD_KEYS = [], CLOUDS = {};   // cache nhiều kích thước (trận + diorama màn đầu), giữ 4 cái gần nhất
  function backdrop(arenaId, sw, sh, hy, k) {
    var key = arenaId + sw + 'x' + sh + '@' + Math.round(hy) + '/' + k;
    if (BD[key]) return BD[key];
    var A = ARENA[arenaId] || ARENA.meadow, cv = mkCanvas(sw * k, sh * k), c = cv.getContext('2d'), R = rng(arenaId.length * 977 + 13);
    c.scale(k, k);
    var g = c.createLinearGradient(0, 0, 0, hy);
    g.addColorStop(0, A.sky[0]); g.addColorStop(0.62, A.sky[1]); g.addColorStop(1, A.sky[2]);
    c.fillStyle = g; c.fillRect(0, 0, sw, sh);
    // mặt trời: quầng + đĩa (núi lửa: mặt trời đỏ thấp)
    var sx = sw * 0.78, sy = A.night ? hy - sh * 0.2 : sh * 0.2, sr = A.night ? 34 : 24;
    var sg = c.createRadialGradient(sx, sy, sr * 0.6, sx, sy, sr * 4.5);
    sg.addColorStop(0, alpha(A.sun, 0.55)); sg.addColorStop(1, alpha(A.sun, 0));
    c.fillStyle = sg; c.fillRect(0, 0, sw, hy);
    c.fillStyle = A.sun; c.beginPath(); c.arc(sx, sy, sr, 0, 6.3); c.fill();
    // núi xa: một dãy mờ phía sau (nhạt về màu trời) + dãy chính
    var base = hy - 6;
    if (!A.karst) {
      var R2 = rng(arenaId.length * 31 + 5), xb = -30;
      c.fillStyle = mix(A.far, A.sky[1], 0.55); c.beginPath(); c.moveTo(0, base);
      while (xb < sw + 60) { var w2 = 110 + R2() * 120; c.lineTo(xb + w2 * 0.5, base - sh * (0.1 + R2() * 0.08)); xb += w2; c.lineTo(xb, base - sh * 0.04); }
      c.lineTo(sw, base + 10); c.lineTo(0, base + 10); c.closePath(); c.fill();
    }
    c.fillStyle = A.far;
    c.beginPath(); c.moveTo(0, base);
    var x = 0, peaks = [];
    while (x < sw + 40) {
      var pw = A.karst ? 50 + R() * 70 : 90 + R() * 90, ph = sh * (A.karst ? 0.13 + R() * 0.12 : 0.06 + R() * 0.07);
      if (A.karst) { c.lineTo(x + pw * 0.15, base - ph * 0.85); c.quadraticCurveTo(x + pw * 0.3, base - ph * 1.08, x + pw * 0.5, base - ph); c.lineTo(x + pw * 0.62, base - ph * 0.7); }
      else { c.lineTo(x + pw * 0.42, base - ph * 0.9); c.lineTo(x + pw * 0.5, base - ph); c.lineTo(x + pw * 0.6, base - ph * 0.86); peaks.push([x + pw * 0.5, base - ph, pw]); }
      x += pw; c.lineTo(x, base - sh * 0.03 * R());
    }
    c.lineTo(sw, base + 10); c.lineTo(0, base + 10); c.closePath(); c.fill();
    if (A.cap) {   // tuyết phủ đỉnh
      c.fillStyle = A.cap;
      peaks.forEach(function (p) { c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(p[0] - p[2] * 0.13, p[1] + 12); c.lineTo(p[0] - p[2] * 0.03, p[1] + 9); c.lineTo(p[0] + p[2] * 0.05, p[1] + 13); c.lineTo(p[0] + p[2] * 0.14, p[1] + 11); c.closePath(); c.fill(); });
    }
    if (A.volcano) {   // núi lửa: miệng phát sáng + cột khói
      var vx = sw * 0.3, vy = hy - sh * 0.26;
      c.fillStyle = mix(A.far, '#000000', 0.15);
      c.beginPath(); c.moveTo(vx - sw * 0.32, base + 4); c.lineTo(vx - 16, vy); c.lineTo(vx + 16, vy); c.lineTo(vx + sw * 0.3, base + 4); c.closePath(); c.fill();
      var vg = c.createRadialGradient(vx, vy, 2, vx, vy, 60); vg.addColorStop(0, 'rgba(255,140,60,.9)'); vg.addColorStop(1, 'rgba(255,90,40,0)');
      c.fillStyle = vg; c.fillRect(vx - 60, vy - 60, 120, 120);
      c.strokeStyle = 'rgba(255,120,50,.55)'; c.lineWidth = 2.5;
      c.beginPath(); c.moveTo(vx - 4, vy + 2); c.quadraticCurveTo(vx - 12, vy + 40, vx - 30, vy + 80); c.stroke();
      c.beginPath(); c.moveTo(vx + 6, vy + 2); c.quadraticCurveTo(vx + 14, vy + 30, vx + 24, vy + 62); c.stroke();
    }
    // lâu đài xa trên đồi (bóng mờ, kể chuyện vùng đất)
    var cx0 = sw * 0.12, cy0 = base - sh * 0.035;
    c.fillStyle = mix(A.far, A.mid, 0.35);
    c.fillRect(cx0, cy0 - 18, 30, 18); c.fillRect(cx0 - 6, cy0 - 26, 10, 26); c.fillRect(cx0 + 26, cy0 - 24, 10, 24); c.fillRect(cx0 + 10, cy0 - 32, 10, 14);
    c.beginPath(); c.moveTo(cx0 - 7, cy0 - 26); c.lineTo(cx0 - 1, cy0 - 36); c.lineTo(cx0 + 5, cy0 - 26); c.fill();
    c.beginPath(); c.moveTo(cx0 + 25, cy0 - 24); c.lineTo(cx0 + 31, cy0 - 34); c.lineTo(cx0 + 37, cy0 - 24); c.fill();
    // đồi giữa + đồi gần
    function hills(col, amp, y0, seed) {
      var r = rng(seed); c.fillStyle = col; c.beginPath(); c.moveTo(0, sh);
      for (var xx = 0; xx <= sw + 20; xx += 20) c.lineTo(xx, y0 - amp * (0.5 + 0.5 * Math.sin(xx * 0.012 + seed) * Math.sin(xx * 0.005 + r() * 2)));
      c.lineTo(sw, sh); c.closePath(); c.fill();
    }
    hills(A.mid, sh * 0.06, hy - sh * 0.01, 3);
    // đạo cụ gần: cây / xương rồng / thông / tre / đá
    var pr = rng(41);
    for (var q = 0; q < 9; q++) {
      var px = pr() * sw, py = hy - sh * 0.012 - pr() * sh * 0.02, s = 0.7 + pr() * 0.6;
      prop(c, A, px, py, s, pr);
    }
    hills(A.near, sh * 0.03, hy + 2, 7);
    BD[key] = cv; BD_KEYS.push(key);
    while (BD_KEYS.length > 4) delete BD[BD_KEYS.shift()];
    return cv;
  }
  function prop(c, A, x, y, s, r) {
    if (A.props === 'trees') {
      c.fillStyle = mix(A.near, '#2d5a2a', 0.45); c.fillRect(x - 1.5 * s, y - 8 * s, 3 * s, 9 * s);
      c.fillStyle = mix(A.near, '#2d6a3a', 0.25);
      c.beginPath(); c.arc(x, y - 12 * s, 8 * s, 0, 6.3); c.arc(x - 6 * s, y - 8 * s, 6 * s, 0, 6.3); c.arc(x + 6 * s, y - 8 * s, 6 * s, 0, 6.3); c.fill();
      c.fillStyle = 'rgba(255,255,255,.14)'; c.beginPath(); c.arc(x - 3 * s, y - 15 * s, 4 * s, 0, 6.3); c.fill();
    } else if (A.props === 'cactus') {
      c.fillStyle = mix(A.near, '#3d6b2a', 0.55);
      rr(c, x - 2.5 * s, y - 20 * s, 5 * s, 21 * s, 2.5 * s); c.fill();
      rr(c, x - 9 * s, y - 13 * s, 4 * s, 9 * s, 2 * s); c.fill(); c.fillRect(x - 9 * s, y - 6 * s, 8 * s, 3 * s);
      rr(c, x + 5 * s, y - 16 * s, 4 * s, 8 * s, 2 * s); c.fill(); c.fillRect(x + 1 * s, y - 10 * s, 8 * s, 3 * s);
    } else if (A.props === 'pines') {
      c.fillStyle = '#5f7f8f'; c.fillRect(x - 1.2 * s, y - 4 * s, 2.4 * s, 5 * s);
      for (var t = 0; t < 3; t++) {
        var w = (10 - t * 2.6) * s, yy = y - 4 * s - t * 6 * s;
        c.fillStyle = '#4f7f86'; c.beginPath(); c.moveTo(x - w, yy); c.lineTo(x, yy - 10 * s); c.lineTo(x + w, yy); c.fill();
        c.fillStyle = '#f2f8ff'; c.beginPath(); c.moveTo(x - w * 0.45, yy - 5.5 * s); c.lineTo(x, yy - 10 * s); c.lineTo(x + w * 0.45, yy - 5.5 * s); c.fill();
      }
    } else if (A.props === 'bamboo') {
      for (var b = 0; b < 3; b++) {
        var bx = x + (b - 1) * 4 * s, bh = (26 + r() * 16) * s;
        c.fillStyle = mix(A.near, '#2f6a3a', 0.35); c.fillRect(bx - 1.2 * s, y - bh, 2.4 * s, bh);
        c.fillStyle = mix(A.near, '#1f4a2a', 0.4); for (var n2 = 1; n2 < 4; n2++) c.fillRect(bx - 1.6 * s, y - bh * n2 / 4, 3.2 * s, 1);
        c.fillStyle = mix(A.near, '#3f8a4a', 0.2);
        c.beginPath(); c.ellipse(bx + 5 * s, y - bh + 4 * s, 6 * s, 1.8 * s, -0.5, 0, 6.3); c.ellipse(bx - 5 * s, y - bh + 8 * s, 6 * s, 1.8 * s, 0.5, 0, 6.3); c.fill();
      }
    } else {
      c.fillStyle = mix(A.near, '#000000', 0.2);
      c.beginPath(); c.moveTo(x - 9 * s, y); c.lineTo(x - 5 * s, y - 9 * s); c.lineTo(x + 3 * s, y - 11 * s); c.lineTo(x + 9 * s, y); c.fill();
      c.fillStyle = 'rgba(255,120,50,.35)'; c.fillRect(x - 1 * s, y - 6 * s, 1.5 * s, 6 * s);
    }
  }
  function cloud(arenaId, i) {
    var key = arenaId + i;
    if (CLOUDS[key]) return CLOUDS[key];
    var A = ARENA[arenaId] || ARENA.meadow, r = rng(i * 91 + 7), w = 70 + r() * 60, h = 30, cv = mkCanvas(w * 2, h * 2), c = cv.getContext('2d');
    c.scale(2, 2);
    var puffs = [];
    for (var k = 0; k < 5; k++) puffs.push([10 + (w - 20) * k / 4, h * 0.62 - Math.sin(k / 4 * Math.PI) * h * 0.25 * (0.7 + r() * 0.5), 8 + Math.sin(k / 4 * Math.PI) * 9 + r() * 3]);
    c.fillStyle = mix(A.cloud, A.sky[0], 0.28);
    puffs.forEach(function (p) { c.beginPath(); c.arc(p[0], p[1] + 2.5, p[2], 0, 6.3); c.fill(); });
    c.fillStyle = A.cloud;
    puffs.forEach(function (p) { c.beginPath(); c.arc(p[0], p[1], p[2], 0, 6.3); c.fill(); });
    c.fillRect(10, h * 0.62, w - 20, h * 0.25);
    return (CLOUDS[key] = { cv: cv, w: w, h: h });
  }
  // nền trời + mây trôi. hy = đường chân trời (mặt đất) trên màn hình.
  function drawSky(c, arenaId, sw, sh, hy, t, k) {
    c.drawImage(backdrop(arenaId, sw, sh, hy, k), 0, 0, sw, sh);
    var A = ARENA[arenaId] || ARENA.meadow, n = A.props === 'cactus' ? 3 : 5;
    for (var i = 0; i < n; i++) {
      var cl = cloud(arenaId, i), sp = 5 + hash(i + 3) * 9, span = sw + cl.w + 40;
      var x = ((hash(i) * span + t * sp) % span) - cl.w - 20, y = sh * 0.11 + hash(i + 11) * Math.max(20, hy - sh * 0.42);
      c.globalAlpha = A.night ? 0.55 : 0.92; c.drawImage(cl.cv, x, y, cl.w, cl.h); c.globalAlpha = 1;
    }
  }
  // hạt môi trường (toạ độ màn hình, không trạng thái): tuyết, lá tre, tàn lửa, phấn hoa, bụi cát
  var EMBER = [];
  function drawAmbient(c, arenaId, sw, sh, t) {
    var A = ARENA[arenaId] || ARENA.meadow, kind = A.amb; if (!kind) return;
    var N = kind === 'snow' ? 46 : kind === 'embers' ? 30 : kind === 'leaves' ? 10 : 14;
    for (var i = 0; i < N; i++) {
      var h1 = hash(i * 3 + 1), h2 = hash(i * 3 + 2), h3 = hash(i * 3 + 3), x, y;
      if (kind === 'embers') {
        y = sh - ((h2 * sh + t * (25 + h3 * 30)) % sh); x = h1 * sw + Math.sin(t * 1.3 + i) * 10;
        var e = EMBER[i] || (EMBER[i] = 'rgb(255,' + (120 + (h3 * 90 | 0)) + ',60)');
        c.fillStyle = e; c.globalAlpha = 0.4 + 0.5 * Math.sin(t * 4 + i) * Math.sin(t * 4 + i);
        c.fillRect(x, y, 2, 2); c.globalAlpha = 1;
      } else if (kind === 'snow') {
        y = (h2 * sh + t * (22 + h3 * 26)) % sh; x = (h1 * sw + Math.sin(t * 0.9 + i) * 14 + t * 6) % sw;
        c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.arc(x, y, 1 + h3 * 1.6, 0, 6.3); c.fill();
      } else if (kind === 'leaves') {
        y = (h2 * sh + t * (20 + h3 * 16)) % sh; x = (h1 * sw + Math.sin(t * 1.1 + i) * 22 + t * 10) % sw;
        c.save(); c.translate(x, y); c.rotate(t * 2 + i); c.fillStyle = i % 2 ? '#8cc56a' : '#c9d76a';
        c.beginPath(); c.ellipse(0, 0, 4, 1.6, 0, 0, 6.3); c.fill(); c.restore();
      } else if (kind === 'pollen') {
        y = sh * 0.25 + h2 * sh * 0.5 + Math.sin(t * 0.8 + i) * 12; x = (h1 * sw + t * (6 + h3 * 6)) % sw;
        c.fillStyle = '#fffac8'; c.globalAlpha = Math.max(0, 0.35 + 0.35 * Math.sin(t * 2 + i)); c.fillRect(x, y, 1.8, 1.8); c.globalAlpha = 1;
      } else if (kind === 'dust') {
        y = sh * 0.45 + h2 * sh * 0.3; x = (h1 * sw + t * (30 + h3 * 30)) % (sw + 40) - 20;
        c.fillStyle = 'rgba(255,230,180,.28)'; c.fillRect(x, y, 6 + h3 * 8, 1.2);
      }
    }
  }

  // ---------- mặt đất + dải đất cắt lớp (toạ độ thế giới) ----------
  var GRASS = {};
  function grassPattern(c, A, arenaId) {
    if (GRASS[arenaId]) return GRASS[arenaId];
    var cv = mkCanvas(64, 14), g = cv.getContext('2d');
    g.fillStyle = A.surf; g.fillRect(0, 4, 64, 10);
    g.fillStyle = A.surfD; g.fillRect(0, 11, 64, 3);
    var r = rng(5);
    g.fillStyle = A.surf;
    for (var i = 0; i < 18; i++) { var x = r() * 64, h = 2 + r() * 4; g.beginPath(); g.moveTo(x - 1.6, 5); g.lineTo(x, 5 - h); g.lineTo(x + 1.6, 5); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(0, 4, 64, 1.2);
    return (GRASS[arenaId] = c.createPattern(cv, 'repeat-x'));
  }
  // o: { x0, x1, groundY, UG, forts:[...], bw }
  function drawGround(c, arenaId, o) {
    var A = ARENA[arenaId] || ARENA.meadow, gy = o.groundY;
    // gradient đất dựng lại chỉ khi đổi đấu trường / mặt đất (gắn theo từng context: trận ≠ diorama)
    var gk = arenaId + gy + '/' + (o.UG || 40), gc = c.__soil;
    if (!gc || gc.key !== gk) {
      var g = c.createLinearGradient(0, gy, 0, gy + (o.UG || 40) + 80);
      g.addColorStop(0, A.soil[0]); g.addColorStop(0.55, A.soil[1]); g.addColorStop(1, A.soil[2]);
      gc = c.__soil = { key: gk, g: g };
    }
    c.fillStyle = gc.g; c.fillRect(o.x0, gy + 4, o.x1 - o.x0, 4000);
    if (o.UG) {
      c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(o.x0, gy + o.UG * 0.55, o.x1 - o.x0, 2);
      var w = o.x1 - o.x0;
      for (var i = 0; i < 46; i++) {
        var px = o.x0 + hash(i) * w, py = gy + 10 + hash(i + 99) * (o.UG + 50), r = 1.5 + hash(i + 7) * 2.8;
        c.fillStyle = hash(i + 3) > 0.5 ? 'rgba(40,22,10,.4)' : 'rgba(255,230,190,.18)';
        c.beginPath(); c.ellipse(px, py, r * 1.3, r, 0, 0, 6.29); c.fill();
      }
      var fs = o.forts || [];
      for (var fi = 0; fi < fs.length; fi++) {   // móng đá dưới hai lâu đài
        var a = 1e9, b = -1e9, cols = fs[fi].cols;
        for (var ci = 0; ci < cols.length; ci++) { a = Math.min(a, cols[ci].x); b = Math.max(b, cols[ci].x + o.bw); }
        c.fillStyle = 'rgba(40,36,56,.45)'; rr(c, a - 3, gy + 3, b - a + 6, 9, 3); c.fill();
      }
    }
    c.save(); c.translate(0, gy - 4);
    c.fillStyle = grassPattern(c, A, arenaId); c.fillRect(o.x0, 0, o.x1 - o.x0, 14);
    c.restore();
  }

  // màu mảnh vỡ theo chất liệu
  function debrisColors(theme) { var m = MAT[theme] || MAT.default; return [m.body, m.dark, m.light]; }

  root.CastleArt = {
    MAT: MAT, ARENA: ARENA, TEAM: TEAM, INK: INK,
    setup: setup, drawFort: drawFort, drawCannon: drawCannon, drawSky: drawSky, drawAmbient: drawAmbient,
    drawGround: drawGround, stepFx: stepFx, debrisColors: debrisColors, tile: tile, mix: mix,
    current: function () { return { bw: BW, bh: BH, k: K }; },
    _fx: FX
  };
})(typeof self !== 'undefined' ? self : this);
