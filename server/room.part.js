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
