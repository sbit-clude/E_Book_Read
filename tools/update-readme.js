'use strict';
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '..', 'README.md');
let s = fs.readFileSync(file, 'utf8');
const pairs = [
  ['# CheatReader（复刻版）', '# E-Book-Read（CheatReader 复刻版）'],
  [
    '- `dist/cheatreader-0.1.35-windows-x64.exe`：便携版，双击即用（首次启动解压约 30 秒）',
    '- `dist/E-Book-Read.exe`：便携版（免安装），双击即用（首次启动解压约 15 秒）',
  ],
  ['- `dist/cheatreader-0.1.35-setup-x64.exe`：安装版（可选安装目录）\n', ''],
  ['- `dist/win-unpacked/cheatreader.exe`：免安装目录版', '- `dist/win-unpacked/E-Book-Read.exe`：免安装目录版（未压缩）'],
  [
    '依赖已安装（`node_modules`）。',
    '> 当前交付版：**E-Book-Read 1.0.0**，便携单文件 `dist/E-Book-Read.exe`，书本图标；桌面已放置 `C:\\Users\\MapleLeaf\\Desktop\\E-Book-Read.exe`。\n\n依赖已安装（`node_modules`）。',
  ],
];
for (const [a, b] of pairs) s = s.split(a).join(b);
fs.writeFileSync(file, s, 'utf8');
console.log('readme updated');
