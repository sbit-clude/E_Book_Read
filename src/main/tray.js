'use strict';

/**
 * System tray icon + menu, ported from the tray handling in reader_app.dart.
 * The tray only exists while the taskbar icon is hidden or the boss key is in
 * effect, which is what `shouldShowTrayIcon` expresses in the reference app.
 */

const path = require('node:path');
const { Tray, Menu, nativeImage } = require('electron');

const PNG_ICONS = {
  cheatReader: 'tray_icon.png',
  codeEditor: 'disguise/code_editor.png',
  devStudio: 'disguise/dev_studio.png',
  terminal: 'disguise/terminal.png',
  notes: 'disguise/notes.png',
};

class ReaderTray {
  constructor({ assetsDirectory, onShow, onExit }) {
    this.assetsDirectory = assetsDirectory;
    this.onShow = onShow;
    this.onExit = onExit;
    this.tray = null;
    this.currentPreset = null;
  }

  iconPathFor(preset) {
    return path.join(this.assetsDirectory, PNG_ICONS[preset] || PNG_ICONS.cheatReader);
  }

  show(preset, { appName, showLabel, exitLabel }) {
    if (this.tray && this.currentPreset === preset) {
      this.updateMenu({ appName, showLabel, exitLabel });
      return;
    }
    this.destroy();
    const image = nativeImage.createFromPath(this.iconPathFor(preset));
    this.tray = new Tray(image);
    this.currentPreset = preset;
    this.updateMenu({ appName, showLabel, exitLabel });
    this.tray.on('click', () => this.onShow());
    this.tray.on('right-click', () => this.tray.popUpContextMenu());
  }

  updateMenu({ appName, showLabel, exitLabel }) {
    if (!this.tray) return;
    this.tray.setToolTip(appName);
    const menu = Menu.buildFromTemplate([
      { label: showLabel, click: () => this.onShow() },
      { type: 'separator' },
      { label: exitLabel, click: () => this.onExit() },
    ]);
    this.tray.setContextMenu(menu);
  }

  destroy() {
    if (!this.tray) return;
    try {
      this.tray.destroy();
    } catch {
      // ignore
    }
    this.tray = null;
    this.currentPreset = null;
  }
}

module.exports = { ReaderTray };
