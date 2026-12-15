'use strict';

// Diagnostic: does moving a transparent frameless window with setPosition change
// its size on this Electron/Windows build?
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const output = path.join(__dirname, '..', '_reference', 'win-test.log');
const lines = [];

function log(line) {
  lines.push(line);
}

function runVariant(name, options, setup) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 760,
      height: 308,
      frame: false,
      transparent: true,
      hasShadow: false,
      show: true,
      backgroundColor: '#00000000',
      ...options,
    });
    setup?.(win);
    win.loadURL('data:text/html,<body style="margin:0"></body>');
    win.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        const before = win.getBounds();
        log(`[${name}] start ${JSON.stringify(before)}`);
        let x = before.x;
        let y = before.y;
        for (let round = 0; round < 5; round += 1) {
          x += 30;
          y += 15;
          win.setPosition(x, y);
          log(`[${name}] move${round + 1} ${JSON.stringify(win.getBounds())}`);
        }
        win.close();
        resolve();
      }, 400);
    });
  });
}

function runVariant(name, options, setup, move) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 760,
      height: 308,
      frame: false,
      transparent: true,
      hasShadow: false,
      show: true,
      backgroundColor: '#00000000',
      ...options,
    });
    setup?.(win);
    win.loadURL('data:text/html,<body style="margin:0"></body>');
    win.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        const before = win.getBounds();
        log(`[${name}] start ${JSON.stringify(before)}`);
        const fixedSize = { width: before.width, height: before.height };
        let x = before.x;
        let y = before.y;
        for (let round = 0; round < 5; round += 1) {
          x += 30;
          y += 15;
          if (move === 'setBounds') {
            win.setBounds({ x, y, ...fixedSize });
          } else {
            win.setPosition(x, y);
          }
          log(`[${name}] move${round + 1} ${JSON.stringify(win.getBounds())}`);
        }
        win.close();
        resolve();
      }, 400);
    });
  });
}

app.whenReady().then(async () => {
  try {
    await runVariant('thin-frame-setPosition', { resizable: false, thickFrame: false }, null);
    await runVariant('setBounds-explicit-size', { resizable: false }, null, 'setBounds');
    await runVariant('thin-frame-resizable-true', { resizable: true, thickFrame: false }, null);
  } catch (error) {
    log(`error ${error.stack || error}`);
  }
  fs.writeFileSync(output, lines.join('\n'), 'utf8');
  app.quit();
});
