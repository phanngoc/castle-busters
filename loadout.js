/* loadout.js — ⚔️ Trang bị của Castle Busters + diorama lâu đài ở màn bắt đầu.

   Trang bị = đội hình 4 trong 6 loại quân + 1 loại đạn pháo + giao diện (chất liệu) lâu đài.
   Quân/đạn/giao diện mở khoá theo màn chiến dịch (rules.js UNIT_UNLOCK, AMMO.unlock,
   SKINS.unlockLevel) hoặc mua (skin có sku). Lưu localStorage: cb_deck (JSON), cb_ammo, cb_skin.
   game.js luôn vá lại bằng R.fixDeck/R.fixAmmo lúc vào trận, nên dữ liệu lưu hỏng không làm kẹt game. */
(function () {
  'use strict';
  var R = window.CastleRules;
  var ROLE = {
    rusher: 'Lao nhanh, mở đường', knight: 'Cân bằng, chịu đòn tốt', archer: 'Bắn tên hạ lính từ xa',
    bomber: 'Ném bom phá gạch từ xa', giant: 'Trâu bò, đập tường cực mạnh', sapper: 'Đào hầm, gài bộc phá dưới thành'
  };
  var NAMES = { rusher: 'Kỵ binh', knight: 'Kiếm sĩ', archer: 'Cung thủ', bomber: 'Pháo thủ', giant: 'Khổng lồ', sapper: 'Đặc công' };
  var DPR = Math.min(window.devicePixelRatio || 1, 2);
  function $(id) { return document.getElementById(id); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function level() { return Math.max(1, Math.min(20, parseInt(lsGet('cb_level', '1'), 10) || 1)); }
  function savedDeck() { var d = null; try { d = JSON.parse(lsGet('cb_deck', 'null')); } catch (e) {} return R.fixDeck(d, level()); }
  function toast(m) { if (window.CastleEconomy) CastleEconomy.toast(m); }
  function entitlements() { var E = window.CastleEconomy, p = E && E.profile; return (p && p.entitlements) || []; }
  function unitLevel(u) { var E = window.CastleEconomy, l = E ? E.unitLevels()[u] : 1; return u === 'sapper' ? 1 : R.unitLevel(l); }

  var sel = null;   // đội hình đang chỉnh (có thể < 4 khi đang đổi quân)
  var fresh = [];   // id đồ mới mở chưa xem ('u:giant'…) — gắn nhãn MỚI trong lần mở sheet này
  function seen() { var s = null; try { s = JSON.parse(lsGet('cb_seen', '[]')); } catch (e) {} return Array.isArray(s) ? s : []; }
  function newTag(id) { return fresh.indexOf(id) >= 0 ? '<i class="lo-new">MỚI</i>' : ''; }

  // ---------- vẽ ----------
  function drawAmmoIcon(cv, id) {
    var c = cv.getContext('2d'), w = cv.width, h = cv.height;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.scale(w / 60, h / 60);
    function ball(x, y, r, body, hi) {
      c.beginPath(); c.arc(x, y, r + 1.6, 0, 6.3); c.fillStyle = '#1d1626'; c.fill();
      c.beginPath(); c.arc(x, y, r, 0, 6.3); c.fillStyle = body; c.fill();
      c.beginPath(); c.arc(x - r * 0.32, y - r * 0.32, r * 0.34, 0, 6.3); c.fillStyle = hi; c.fill();
    }
    if (id === 'ball') ball(30, 32, 13, '#2b2b33', '#7a7a8c');
    else if (id === 'scatter') { ball(19, 36, 8, '#3a2f2b', '#ff9a4a'); ball(41, 36, 8, '#3a2f2b', '#ff9a4a'); ball(30, 22, 8, '#3a2f2b', '#ff9a4a'); }
    else {
      ball(28, 34, 15, '#33204d', '#8a62b8');
      c.strokeStyle = '#c9a25a'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(36, 22); c.quadraticCurveTo(42, 14, 46, 13); c.stroke();
      c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(47, 12, 3.4, 0, 6.3); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(47, 12, 1.4, 0, 6.3); c.fill();
    }
  }
  // lâu đài giả (không vật lý) để xem trước chất liệu
  function fakeFort(side, groundY, bw, bh, heights) {
    var cols = (heights || R.CASTLE_HEIGHTS).map(function (n, i) {
      var bricks = []; for (var j = 0; j < n; j++) bricks.push({ hp: 2, y: groundY - (j + 1) * bh, vy: 0, flash: 0 });
      return { x: 0, bricks: bricks, heights0: n };
    });
    return { side: side, cols: cols, total: 0, brickHp: 2, outpost: false };
  }
  function placeFort(f, x0, bw, mirror) {
    var n = f.cols.length;
    for (var i = 0; i < n; i++) f.cols[i].x = mirror ? x0 - bw - i * bw : x0 + i * bw;
  }
  var PREV = {};
  function drawSkinPreview(cv, id, t) {
    var A = window.CastleArt; if (!A) return;
    var cur = A.current(), bw = cur.bw, bh = cur.bh;
    var c = cv.getContext('2d'), W = cv.width / DPR, H = cv.height / DPR;
    var s = Math.min((W - 16) / (5 * bw), (H - 14) / (8 * bh + 44)), gy = (H - 10) / s;
    var f = PREV[id] || (PREV[id] = fakeFort('L', gy, bw, bh));
    placeFort(f, (W / s - 5 * bw) / 2, bw, false);
    c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, W, H);
    c.save(); c.scale(s, s);
    A.drawGround(c, 'meadow', { x0: 0, x1: W / s, groundY: gy, UG: 0, bw: bw, forts: [] });
    A.drawFort(c, f, { theme: id, team: 'L', bw: bw, bh: bh, groundY: gy, t: t, night: id === 'obsidian' });
    c.restore();
  }
  function drawUnitCard(cv, u, t, on) {
    if (window.CastleSprites) CastleSprites.drawCard(cv, u, 'L', t, on);
  }

  // ---------- sheet Trang bị ----------
  function render() {
    var lv = level(), open = R.unlockedUnits(lv), ammo = R.fixAmmo(lsGet('cb_ammo', 'ball'), lv);
    var UT = window.CastleUnitTypes || {};
    var h = '<div class="lo-sec"><div class="lo-h"><b>🪖 Đội hình</b><span class="lo-count" id="loCount"></span></div>' +
      '<div class="lo-hint">Chạm để mang / bỏ quân · mang tối đa ' + R.DECK_SIZE + ' loại vào trận</div><div class="lo-grid">';
    R.ALL_UNITS.forEach(function (u) {
      var locked = open.indexOf(u) < 0, on = sel.indexOf(u) >= 0, t = UT[u] || {};
      var hp = t.hp ? Math.round(t.hp * R.statMult(unitLevel(u))) : '?', dmg = t.dmg ? Math.round(t.dmg * R.statMult(unitLevel(u)) * 10) / 10 : '?';
      h += '<button class="lo-card' + (on ? ' on' : '') + (locked ? ' locked' : '') + '" data-unit="' + u + '">' +
        '<canvas width="96" height="76"></canvas><span class="lo-name">' + NAMES[u] + '</span>' +
        '<span class="lo-meta"><i>⚡' + (t.cost || '?') + '</i>' + (u === 'sapper' ? '' : '<i>Cấp ' + unitLevel(u) + '</i>') + '</span>' +
        '<span class="lo-role">' + ROLE[u] + '</span>' +
        '<span class="lo-stat">❤️ ' + hp + ' · ⚔️ ' + dmg + '</span>' +
        (locked ? '<span class="lo-lock">🔒 Màn ' + R.UNIT_UNLOCK[u] + '</span>' : '') +
        (on ? '<span class="lo-tick">✓</span>' : '') + newTag('u:' + u) + '</button>';
    });
    h += '</div></div><div class="lo-sec"><div class="lo-h"><b>💥 Đạn pháo</b></div><div class="lo-ammo">';
    R.AMMO_ORDER.forEach(function (id) {
      var a = R.AMMO[id], locked = lv < a.unlock, on = ammo === id;
      h += '<button class="lo-am' + (on ? ' on' : '') + (locked ? ' locked' : '') + '" data-ammo="' + id + '">' +
        '<canvas width="120" height="120"></canvas><span><b>' + a.name + '</b><small>' + a.desc + '</small>' +
        '<small class="lo-cd">Hồi ' + a.cd + 's · ' + a.n + ' viên</small></span>' +
        (locked ? '<span class="lo-lock">🔒 Màn ' + a.unlock + '</span>' : '') + (on ? '<span class="lo-tick">✓</span>' : '') + newTag('a:' + id) + '</button>';
    });
    var owned = R.ownedSkins(entitlements(), lv), skin = lsGet('cb_skin', 'default');
    if (owned.indexOf(skin) < 0) skin = 'default';
    h += '</div></div><div class="lo-sec"><div class="lo-h"><b>🏰 Giao diện lâu đài</b></div>' +
      '<div class="lo-hint">Chỉ đổi vẻ ngoài — số gạch và độ bền giữ nguyên</div><div class="lo-skins">';
    Object.keys(R.SKINS).forEach(function (id) {
      var sk = R.SKINS[id], has = owned.indexOf(id) >= 0;
      var how = has ? '' : sk.unlockLevel ? '🔒 Tới Màn ' + sk.unlockLevel : '🛒 Cửa hàng';
      h += '<button class="lo-skin' + (skin === id ? ' on' : '') + (has ? '' : ' locked') + '" data-skinpick="' + id + '">' +
        '<canvas width="' + 104 * DPR + '" height="' + 92 * DPR + '"></canvas><span>' + sk.name + '</span>' +
        (how ? '<small>' + how + '</small>' : '') + (skin === id ? '<span class="lo-tick">✓</span>' : '') + newTag('s:' + id) + '</button>';
    });
    h += '</div></div>';
    $('loadoutBody').innerHTML = h;
    Array.prototype.forEach.call(document.querySelectorAll('.lo-am canvas'), function (cv) { drawAmmoIcon(cv, cv.parentNode.getAttribute('data-ammo')); });
    count();
  }
  function count() { var el = $('loCount'); if (el) { el.textContent = sel.length + '/' + R.DECK_SIZE; el.classList.toggle('short', sel.length < R.DECK_SIZE); } }
  function openSheet() {
    sel = savedDeck();
    // nhãn MỚI hiện trong lần mở này, rồi coi như đã xem (huy hiệu trên nút Trang bị tắt)
    var sn = seen(); fresh = R.unseenIds(level(), entitlements(), sn);
    if (fresh.length) lsSet('cb_seen', JSON.stringify(sn.concat(fresh)));
    render();
    $('loadoutOv').classList.add('show');
    document.body.classList.add('sheet-open');
    loop();
  }
  function closeSheet() {
    if (sel && sel.length < R.DECK_SIZE) toast('Đội hình thiếu quân — tự thêm quân mặc định cho đủ ' + R.DECK_SIZE);
    lsSet('cb_deck', JSON.stringify(R.fixDeck(sel, level())));
    $('loadoutOv').classList.remove('show');
    if (!document.querySelector('.overlay.sheet.show')) document.body.classList.remove('sheet-open');
    refreshStartLoadout();
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-unit],[data-ammo],[data-skinpick],[data-loadout]') : null;
    if (!t) return;
    if (t.dataset.loadout === 'open') { openSheet(); return; }
    if (t.dataset.loadout === 'close') { closeSheet(); return; }
    var lv = level();
    if (t.dataset.unit) {
      var u = t.dataset.unit;
      if (R.unlockedUnits(lv).indexOf(u) < 0) { toast('🔒 ' + NAMES[u] + ' mở khoá ở Màn ' + R.UNIT_UNLOCK[u]); return; }
      var i = sel.indexOf(u);
      if (i >= 0) sel.splice(i, 1);
      else if (sel.length >= R.DECK_SIZE) { toast('Đủ ' + R.DECK_SIZE + ' quân — chạm một quân đang mang để bỏ ra trước'); return; }
      else sel.push(u);
      sel = R.ALL_UNITS.filter(function (x) { return sel.indexOf(x) >= 0; });
      if (sel.length === R.DECK_SIZE) lsSet('cb_deck', JSON.stringify(sel));
      render();
    } else if (t.dataset.ammo) {
      var a = R.AMMO[t.dataset.ammo];
      if (lv < a.unlock) { toast('🔒 ' + a.name + ' mở khoá ở Màn ' + a.unlock); return; }
      lsSet('cb_ammo', t.dataset.ammo); render();
    } else if (t.dataset.skinpick) {
      var id = t.dataset.skinpick, sk = R.SKINS[id];
      if (R.ownedSkins(entitlements(), lv).indexOf(id) < 0) { toast(sk.unlockLevel ? '🔒 ' + sk.name + ': tới Màn ' + sk.unlockLevel + ' để mở' : '🛒 ' + sk.name + ' có trong Cửa hàng'); return; }
      lsSet('cb_skin', id); render(); refreshStartLoadout();
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('loadoutOv') && $('loadoutOv').classList.contains('show')) closeSheet(); });
  // chạm nền tối quanh sheet ⇒ đóng (giống cửa hàng)
  document.addEventListener('click', function (e) { if (e.target && e.target.id === 'loadoutOv') closeSheet(); });

  // ---------- vòng vẽ: thẻ lính chạy hoạt ảnh + diorama ----------
  var running = false, t0 = 0;
  function loop() {
    if (running) return;
    running = true; t0 = performance.now();
    (function tick(now) {
      var t = (now - t0) / 1000, sheet = $('loadoutOv').classList.contains('show'), start = $('startOv').classList.contains('show');
      if (sheet) {
        Array.prototype.forEach.call(document.querySelectorAll('.lo-card canvas'), function (cv) {
          var b = cv.parentNode; drawUnitCard(cv, b.getAttribute('data-unit'), t, !b.classList.contains('locked'));
        });
        Array.prototype.forEach.call(document.querySelectorAll('.lo-skin canvas'), function (cv) { drawSkinPreview(cv, cv.parentNode.getAttribute('data-skinpick'), t); });
      }
      if (start && !sheet) drawDiorama(t);
      if (sheet || start) requestAnimationFrame(tick); else running = false;
    })(t0);
  }

  // Diorama: lâu đài bạn (giao diện đang chọn) đối mặt lâu đài địch của đấu trường hiện tại.
  var DIO = null;
  function drawDiorama(t) {
    var cv = $('diorama'), A = window.CastleArt; if (!cv || !A) return;
    var W = cv.clientWidth || 340, H = cv.clientHeight || 150;
    if (cv.width !== Math.round(W * DPR)) { cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); DIO = null; }
    var c = cv.getContext('2d'), cur = A.current(), bw = cur.bw, bh = cur.bh;
    var arena = R.arenaFor(level()), skin = window.CastleEconomy ? CastleEconomy.skin() : 'default';
    var s = Math.min(0.72, (H - 30) / (8 * bh + 60)), gyS = H - 16, gy = gyS / s, Ww = W / s;
    if (!DIO || DIO.arena !== arena.id || DIO.bw !== bw) {
      DIO = { arena: arena.id, bw: bw, L: fakeFort('L', gy, bw, bh), R: fakeFort('R', gy, bw, bh) };
      placeFort(DIO.L, Ww * 0.05, bw, false); placeFort(DIO.R, Ww * 0.95, bw, true);
    }
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    A.drawSky(c, arena.id, W, H, gyS, t, DPR);
    c.save(); c.scale(s, s);
    A.drawGround(c, arena.id, { x0: -10, x1: Ww + 10, groundY: gy, UG: 0, bw: bw, forts: [] });
    var night = A.ARENA[arena.id].night;
    A.drawFort(c, DIO.L, { theme: skin, team: 'L', bw: bw, bh: bh, groundY: gy, t: t, night: night });
    A.drawFort(c, DIO.R, { theme: arena.theme, team: 'R', bw: bw, bh: bh, groundY: gy, t: t, night: night });
    var cpL = { x: DIO.L.cols[0].x + bw, y: gy - 8 * bh - 6 }, cpR = { x: DIO.R.cols[0].x, y: gy - 8 * bh - 6 };
    A.drawCannon(c, cpL, { team: 'L', angle: -0.75 + Math.sin(t * 0.8) * 0.12, cdFrac: 0, recoil: 0, fort: DIO.L, bw: bw, groundY: gy });
    A.drawCannon(c, cpR, { team: 'R', angle: -2.4 - Math.sin(t * 0.7) * 0.12, cdFrac: 0, recoil: 0, fort: DIO.R, bw: bw, groundY: gy });
    if (window.CastleSprites) {
      var mid = Ww / 2;
      CastleSprites.draw(c, 'knight', { x: mid - 26 + Math.sin(t * 2) * 3, y: gy, s: 1, dir: 1, team: 'L', walk: t * 9, moving: true, atk: (t % 1.4), hurt: 0, t: t });
      CastleSprites.draw(c, 'giant', { x: mid + 30 - Math.sin(t * 2) * 3, y: gy, s: 1.25, dir: -1, team: 'R', walk: t * 6, moving: true, atk: ((t + 0.6) % 1.8), hurt: 0, t: t });
    }
    c.restore();
    A.drawAmbient(c, arena.id, W, H, t);
  }

  // dòng tóm tắt trang bị ở màn bắt đầu
  function refreshStartLoadout() {
    var el = $('loadoutLine'); if (!el) return;
    var lv = level(), d = savedDeck(), a = R.AMMO[R.fixAmmo(lsGet('cb_ammo', 'ball'), lv)], ar = R.arenaFor(lv);
    var ic = { rusher: '🐎', knight: '🛡️', archer: '🏹', bomber: '💣', giant: '🪓', sapper: '⛏️' };
    el.innerHTML = '<b>' + d.map(function (u) { return ic[u]; }).join(' ') + '</b> · ' + a.ic + ' ' + a.name;
    var al = $('arenaLine');
    if (al) al.innerHTML = 'ĐẤU TRƯỜNG <b>' + (R.ARENAS.indexOf(ar) + 1) + '</b> · ' + ar.name.toUpperCase();
    var nb = $('loNew');
    if (nb) { var n = R.unseenIds(lv, entitlements(), seen()).length; nb.hidden = !n; nb.title = n ? n + ' món mới mở trong Trang bị' : ''; }
    if ($('startOv').classList.contains('show')) loop();
  }
  window.CastleLoadout = { open: openSheet, refresh: refreshStartLoadout, _render: function () { sel = savedDeck(); render(); } };
  refreshStartLoadout();
  // start overlay có thể hiện lại sau trận ⇒ theo dõi để chạy lại diorama
  new MutationObserver(function () { if ($('startOv').classList.contains('show')) { refreshStartLoadout(); } }).observe($('startOv'), { attributes: true, attributeFilter: ['class'] });
})();
