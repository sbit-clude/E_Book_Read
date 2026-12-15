'use strict';

/**
 * Window geometry / presentation, ported from
 * lib/src/platform_window_controller_desktop.dart.
 *
 * The reference app never persists window geometry: every launch is a centred
 * 760x308 window, and only the current font scale / line spacing decide the
 * height afterwards.
 */

const path = require('node:path');
const { BrowserWindow, nativeImage, screen } = require('electron');

const MINIMUM_WIDTH = 320;
const MINIMUM_MULTI_LINE_HEIGHT = 84;
const NORMAL_WIDTH = 760;
const NORMAL_HEIGHT = 308;
const CONTROL_PANEL_WIDTH = 760;
const CONTROL_PANEL_HEIGHT = 760;
const BASE_FONT_SIZE = 20;
const ABSOLUTE_MIN_ONE_LINE_HEIGHT = 28;

const DISGUISE_ICONS = {
  cheatReader: 'tray_icon.ico',
  codeEditor: 'disguise/code_editor.ico',
  devStudio: 'disguise/dev_studio.ico',
  terminal: 'disguise/terminal.ico',
  notes: 'disguise/notes.ico',
};

function disguiseDisplayName(preset) {
  switch (preset) {
    case 'codeEditor':
      return 'Code Editor';
    case 'devStudio':
      return 'Dev Studio';
    case 'terminal':
      return 'Terminal';
    case 'notes':
      return 'Notes';
    default:
      return 'E-Book-Read';
  }
}

function effectiveAppDisplayName(settings) {
  const custom = (settings.customAppDisplayName || '').trim();
  return custom || disguiseDisplayName(settings.appDisguisePreset);
}

function textHeightFor(fontScale, lineSpacing) {
  return BASE_FONT_SIZE * fontScale * lineSpacing;
}

function oneLineWindowHeight(fontScale, lineSpacing) {
  return Math.max(
    ABSOLUTE_MIN_ONE_LINE_HEIGHT,
    textHeightFor(fontScale, lineSpacing) + 6 * 2 + 6,
  );
}

function defaultMultiLineWindowHeight(fontScale, lineSpacing) {
  return Math.max(MINIMUM_MULTI_LINE_HEIGHT, textHeightFor(fontScale, lineSpacing) * 5 + 8);
}

function automaticSingleLineWidth(currentWidth, fontScale) {
  const normalized = Math.max(currentWidth, MINIMUM_WIDTH);
  const scaledPreferred = 560 * Math.min(1.35, Math.max(1.0, fontScale));
  const bounded = Math.min(normalized, 680);
  return Math.max(MINIMUM_WIDTH, Math.min(bounded, scaledPreferred));
}

class ReaderWindowController {
  constructor({ assetsDirectory, preloadPath, rendererPath }) {
    this.assetsDirectory = assetsDirectory;
    this.preloadPath = preloadPath;
    this.rendererPath = rendererPath;
    this.window = null;
    this.lastOneLineMode = null;
    this.rememberedMultiLineSize = null;
    this.rememberedOneLineWidth = null;
    this.controlPanelRestore = null;
    this.bossKeyHidden = false;
    this.lastIconPath = null;
    // Authoritative reader size. Windows rounds the window rect after every move,
    // so using getBounds() as the size for the next drag would grow the window a
    // pixel per drag; drags keep this exact size instead.
    this.canonicalSize = { width: NORMAL_WIDTH, height: NORMAL_HEIGHT };
  }

  create(settings) {
    const bounds = { width: NORMAL_WIDTH, height: NORMAL_HEIGHT };
    this.window = new BrowserWindow({
      width: bounds.width,
      height: bounds.height,
      center: true,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      skipTaskbar: Boolean(settings.hideTaskbarIcon),
      show: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: effectiveAppDisplayName(settings),
      icon: this.iconPathFor(settings),
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        spellcheck: false,
        webSecurity: true,
      },
    });

    this.window.setMenu(null);
    this.window.setMinimumSize(MINIMUM_WIDTH, MINIMUM_MULTI_LINE_HEIGHT);
    this.window.setAlwaysOnTop(Boolean(settings.alwaysOnTop));
    this.lastIconPath = this.iconPathFor(settings);

    this.window.once('ready-to-show', () => {
      this.window.show();
      this.window.focus();
    });

    this.window.on('closed', () => {
      this.window = null;
    });

    this.window.loadFile(this.rendererPath);
    return this.window;
  }

  iconPathFor(settings) {
    const relative = DISGUISE_ICONS[settings.appDisguisePreset] || DISGUISE_ICONS.cheatReader;
    return path.join(this.assetsDirectory, relative);
  }

  get isAlive() {
    return Boolean(this.window && !this.window.isDestroyed());
  }

  getBounds() {
    return this.isAlive ? this.window.getBounds() : null;
  }

  setBounds(bounds) {
    if (!this.isAlive) return;
    const current = this.window.getBounds();

    // Always pass an explicit size when moving. Electron on Windows grows a
    // transparent frameless window by a pixel on every (x, y)-only move, so a
    // position-only setPosition() would make the window bigger with each drag.
    const next = {
      x: bounds.x === undefined ? current.x : Math.round(bounds.x),
      y: bounds.y === undefined ? current.y : Math.round(bounds.y),
      width: Math.round(bounds.width === undefined ? current.width : bounds.width),
      height: Math.round(bounds.height === undefined ? current.height : bounds.height),
    };
    if (
      next.x === current.x &&
      next.y === current.y &&
      next.width === current.width &&
      next.height === current.height
    ) {
      return;
    }
    this.window.setBounds(next);
  }

  setSize(width, height) {
    this.setBounds({ width, height });
  }

  noteManualResize(settings, boundsOverride) {
    if (!this.isAlive) return;
    const bounds = boundsOverride || this.getBounds();
    if (!bounds) return;
    this.canonicalSize = { width: Math.round(bounds.width), height: Math.round(bounds.height) };
    if (settings.oneLineMode) {
      this.rememberedOneLineWidth = Math.max(bounds.width, MINIMUM_WIDTH);
    } else {
      this.rememberedMultiLineSize = {
        width: Math.max(bounds.width, MINIMUM_WIDTH),
        height: Math.max(bounds.height, MINIMUM_MULTI_LINE_HEIGHT),
      };
    }
  }

  syncPresentation(settings) {
    if (!this.isAlive || this.bossKeyHidden) return;

    this.window.setTitle(effectiveAppDisplayName(settings));
    this.syncIcon(settings);
    this.window.setAlwaysOnTop(Boolean(settings.alwaysOnTop));
    this.window.setSkipTaskbar(Boolean(settings.hideTaskbarIcon));

    if (this.controlPanelRestore) return;

    const current = this.getBounds();
    const currentSize = { width: current.width, height: current.height };
    if (this.lastOneLineMode === true) {
      this.rememberedOneLineWidth = Math.max(currentSize.width, MINIMUM_WIDTH);
    } else {
      this.rememberedMultiLineSize = {
        width: Math.max(currentSize.width, MINIMUM_WIDTH),
        height: Math.max(currentSize.height, MINIMUM_MULTI_LINE_HEIGHT),
      };
    }

    const target = this.targetReaderSize(currentSize, settings);
    this.lastOneLineMode = settings.oneLineMode;
    this.window.setMinimumSize(MINIMUM_WIDTH, this.minimumHeightFor(settings));
    this.canonicalSize = { width: target.width, height: target.height };
    this.setBounds(target);
  }

  minimumHeightFor(settings) {
    return settings.oneLineMode
      ? oneLineWindowHeight(settings.fontScale, settings.lineSpacing)
      : MINIMUM_MULTI_LINE_HEIGHT;
  }

  targetReaderSize(currentSize, settings) {
    const oneLineHeight = oneLineWindowHeight(settings.fontScale, settings.lineSpacing);
    const multiLineHeight = defaultMultiLineWindowHeight(
      settings.fontScale,
      settings.lineSpacing,
    );
    const width = Math.max(currentSize.width, MINIMUM_WIDTH);

    if (this.lastOneLineMode === null) {
      return settings.oneLineMode
        ? {
            width: this.targetOneLineWidth(width, settings),
            height: oneLineHeight,
          }
        : (this.rememberedMultiLineSize ?? { width, height: multiLineHeight });
    }

    if (this.lastOneLineMode === settings.oneLineMode) {
      const minimumHeight = settings.oneLineMode
        ? oneLineHeight
        : MINIMUM_MULTI_LINE_HEIGHT;
      const targetWidth = settings.oneLineMode
        ? Math.max(currentSize.width, MINIMUM_WIDTH)
        : width;
      return {
        width: targetWidth,
        height: Math.max(currentSize.height, minimumHeight),
      };
    }

    if (settings.oneLineMode) {
      this.rememberedMultiLineSize = {
        width: Math.max(currentSize.width, MINIMUM_WIDTH),
        height: Math.max(currentSize.height, MINIMUM_MULTI_LINE_HEIGHT),
      };
      return {
        width: this.targetOneLineWidth(width, settings),
        height: oneLineHeight,
      };
    }

    this.rememberedOneLineWidth = Math.max(currentSize.width, MINIMUM_WIDTH);
    return this.rememberedMultiLineSize ?? { width, height: multiLineHeight };
  }

  targetOneLineWidth(currentWidth, settings) {
    if (this.rememberedOneLineWidth !== null) {
      return Math.max(this.rememberedOneLineWidth, MINIMUM_WIDTH);
    }
    return automaticSingleLineWidth(currentWidth, settings.fontScale);
  }

  syncIcon(settings) {
    const iconPath = this.iconPathFor(settings);
    if (iconPath === this.lastIconPath) return;
    try {
      this.window.setIcon(nativeImage.createFromPath(iconPath));
      this.lastIconPath = iconPath;
    } catch {
      // Keep presentation sync best effort, matching the reference behaviour.
    }
  }

  prepareForControlPanel() {
    if (!this.isAlive) return null;
    const display = screen.getDisplayMatching(this.window.getBounds());
    const screenSize = display.workAreaSize;
    const current = this.getBounds();

    if (!this.controlPanelRestore) {
      this.controlPanelRestore = {
        x: current.x,
        y: current.y,
        width: current.width,
        height: current.height,
      };
    }
    const restore = this.controlPanelRestore;

    if (this.lastOneLineMode === true) {
      this.rememberedOneLineWidth = Math.max(current.width, MINIMUM_WIDTH);
    } else {
      this.rememberedMultiLineSize = {
        width: Math.max(current.width, MINIMUM_WIDTH),
        height: Math.max(current.height, MINIMUM_MULTI_LINE_HEIGHT),
      };
    }

    const workArea = display.workArea;
    const maxX = Math.max(0, screenSize.width - CONTROL_PANEL_WIDTH);
    const maxY = Math.max(0, screenSize.height - CONTROL_PANEL_HEIGHT);
    const availableBelow = screenSize.height - (restore.y + current.height);
    const expandsDown =
      availableBelow >= CONTROL_PANEL_HEIGHT - current.height ||
      restore.y < screenSize.height / 2;

    const targetX = Math.min(Math.max(restore.x, 0), maxX);
    const targetY = expandsDown
      ? Math.min(Math.max(restore.y, 0), maxY)
      : Math.min(Math.max(restore.y + current.height - CONTROL_PANEL_HEIGHT, 0), maxY);

    this.window.setMinimumSize(MINIMUM_WIDTH, MINIMUM_MULTI_LINE_HEIGHT);
    this.canonicalSize = { width: CONTROL_PANEL_WIDTH, height: CONTROL_PANEL_HEIGHT };
    this.setBounds({
      x: workArea.x + targetX,
      y: workArea.y + targetY,
      width: CONTROL_PANEL_WIDTH,
      height: CONTROL_PANEL_HEIGHT,
    });
    this.window.focus();
    return { width: CONTROL_PANEL_WIDTH, height: CONTROL_PANEL_HEIGHT };
  }

  restoreAfterControlPanel(settings) {
    if (!this.isAlive) return;
    const restore = this.controlPanelRestore;
    this.controlPanelRestore = null;

    this.window.setTitle(effectiveAppDisplayName(settings));
    this.syncIcon(settings);
    this.window.setAlwaysOnTop(Boolean(settings.alwaysOnTop));
    this.window.setSkipTaskbar(Boolean(settings.hideTaskbarIcon));

    const current = restore ?? this.getBounds();
    const currentSize = { width: current.width, height: current.height };
    if (this.lastOneLineMode === true) {
      this.rememberedOneLineWidth = Math.max(currentSize.width, MINIMUM_WIDTH);
    } else {
      this.rememberedMultiLineSize = {
        width: Math.max(currentSize.width, MINIMUM_WIDTH),
        height: Math.max(currentSize.height, MINIMUM_MULTI_LINE_HEIGHT),
      };
    }

    const target = this.targetReaderSize(currentSize, settings);
    this.lastOneLineMode = settings.oneLineMode;
    this.window.setMinimumSize(MINIMUM_WIDTH, this.minimumHeightFor(settings));
    this.canonicalSize = { width: target.width, height: target.height };
    this.setBounds({
      x: current.x,
      y: current.y,
      width: target.width,
      height: target.height,
    });
  }

  hideForBossKey() {
    if (!this.isAlive || this.bossKeyHidden) return;
    this.bossKeyHidden = true;
    this.window.setSkipTaskbar(true);
    this.window.setIgnoreMouseEvents(true);
    this.window.hide();
  }

  restoreFromBossKey(settings) {
    if (!this.isAlive || !this.bossKeyHidden) return;
    this.bossKeyHidden = false;
    this.window.setIgnoreMouseEvents(false);
    this.syncPresentation(settings);
    this.window.show();
    this.window.focus();
  }

  locateReader(settings) {
    if (!this.isAlive) return;
    if (this.bossKeyHidden) {
      this.bossKeyHidden = false;
      this.window.setIgnoreMouseEvents(false);
      this.syncPresentation(settings);
    }
    if (this.controlPanelRestore) {
      this.window.focus();
      return;
    }
    if (!this.window.isVisible()) this.window.show();
    this.window.setAlwaysOnTop(true);
    try {
      this.window.center();
      this.window.focus();
    } finally {
      this.window.setAlwaysOnTop(Boolean(settings.alwaysOnTop));
    }
  }

  bringToForeground() {
    if (!this.isAlive || this.bossKeyHidden || this.controlPanelRestore) return;
    if (!this.window.isVisible()) this.window.show();
    if (!this.window.isFocused()) this.window.focus();
  }
}

module.exports = {
  ReaderWindowController,
  effectiveAppDisplayName,
  disguiseDisplayName,
  oneLineWindowHeight,
  defaultMultiLineWindowHeight,
  automaticSingleLineWidth,
  MINIMUM_WIDTH,
  MINIMUM_MULTI_LINE_HEIGHT,
  BASE_FONT_SIZE,
};
