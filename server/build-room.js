#!/usr/bin/env node
/* Ghép rules.js + sim.js + server/room.part.js -> server/room.js
   Room module chạy trong sandbox của platform: không có require, không có window,
   nên luật + mô phỏng phải nằm cùng một file. Chạy lại mỗi khi sửa rules/sim:
     node server/build-room.js
   Sandbox CÓ biến `module` (CommonJS), nên mỗi file UMD được bọc trong một
   `module` giả riêng để không ghi đè module.exports của room module. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const wrap = (name, f) => `var ${name} = (function () { var module = { exports: {} }; var self = undefined;\n${read(f)}\nreturn module.exports; })();\n`;
const out = '/* TỰ SINH bởi server/build-room.js — đừng sửa tay. */\n' +
  wrap('CastleRules', 'rules.js') + wrap('CastleSim', 'sim.js') + read('server/room.part.js');
fs.writeFileSync(path.join(__dirname, 'room.js'), out);
console.log(`✓ server/room.js  ${(out.length / 1024).toFixed(1)}KB`);
