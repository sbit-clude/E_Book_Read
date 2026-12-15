'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  screen,
  nativeImage,
} = require('electron');

const store = require('./store');
const importers = require('./importers');
const m3 = require('./m3');
const { ReaderWindowController, effectiveAppDisplayName, disguiseDisplayName } =
  require('./window-controller');
const { ReaderTray } = require('./tray');
const { BossKeyHotkeys } = require('./hotkeys');

const ROOT = path.resolve(__dirname, '..', '..');
const ASSETS_DIRECTORY = path.join(ROOT, 'assets');
const PRELOAD_PATH = path.join(ROOT, 'src', 'preload', 'preload.js');
const RENDERER_PATH = path.join(ROOT, 'src', 'renderer', 'index.html');
const RELEASES_URL = 'https://github.com/sbit-clude/E_Book_Read/releases/latest';
const ISSUES_URL = 'https://github.com/sbit-clude/E_Book_Read/issues';
const LATEST_VERSION_ENDPOINT =
  'https://api.github.com/repos/sbit-clude/E_Book_Read/releases/latest';
const CRASH_LOG = path.join(ROOT, '_reference', 'crash.log');

function logCrash(label, error) {
  try {
    fs.mkdirSync(path.dirname(CRASH_LOG), { recursive: true });
    fs.appendFileSync(
      CRASH_LOG,
      `${new Date().toISOString()} [${label}] ${(error && error.stack) || error}\n`,
    );
  } catch {
    // ignore
  }
}

process.on('uncaughtException', (error) => logCrash('uncaughtException', error));
process.on('unhandledRejection', (error) => logCrash('unhandledRejection', error));

let settings = { ...store.DEFAULT_SETTINGS };
let bookshelf = [];
const staleBooks = new Set();
let windowController = null;
let tray = null;
let hotkeys = null;
let quitting = false;

function isResetDisplayRequested() {
  const args = new Set(process.argv.slice(1).map((arg) => arg.trim()));
  return args.has('--reset-display') || args.has('--safe-mode');
}

function applyLaunchOptions(currentSettings) {
  if (!isResetDisplayRequested()) return { settings: currentSettings, changed: false };
  return {
    changed: true,
    settings: {
      ...currentSettings,
      oneLineMode: false,
      hideTaskbarIcon: false,
      transparentModeEnabled: false,
      windowOpacity:
        currentSettings.windowOpacity < 0.94 ? 0.94 : currentSettings.windowOpacity,
      textColorMode: 'adaptive',
      textBrightnessFactor: 1,
    },
  };
}

// ---------------------------------------------------------------------------
// Translation for native surfaces (tray menu). The renderer owns the rest.
// ---------------------------------------------------------------------------

const NATIVE_STRINGS = {
  zh: { show: '显示 {appName}', exit: '退出' },
  en: { show: 'Show {appName}', exit: 'Exit' },
};

function systemLanguage() {
  const locale = String(app.getLocale() || 'en').toLowerCase();
  return locale.startsWith('zh') ? 'zh' : 'en';
}

function nativeLanguage() {
  if (settings.languageMode === 'simplifiedChinese') return 'zh';
  if (settings.languageMode === 'english') return 'en';
  return systemLanguage();
}

function nativeString(key, params) {
  const table = NATIVE_STRINGS[nativeLanguage()] || NATIVE_STRINGS.en;
  const template = table[key] || '';
  return template.replace(/\{(\w+)\}/g, (token, name) =>
    params && params[name] !== undefined ? String(params[name]) : token,
  );
}

// ---------------------------------------------------------------------------
// Bookshelf / import
// ---------------------------------------------------------------------------

function reloadBookshelf() {
  bookshelf = store.sortBookshelf(store.loadBookshelf());
  return bookshelf;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

async function importFromResolvedPath(resolvedPath, options) {
  const {
    storedBookPath = resolvedPath,
    existingStoredFilePath = null,
    persistManagedCopy = true,
    existingBookmark = null,
    existingRecordOverride = null,
  } = options || {};

  if (!importers.isSupportedTextFilePath(resolvedPath)) {
    return { error: 'importUnsupportedFormat' };
  }

  let file;
  try {
    file = await importers.openTextFile(resolvedPath);
  } catch {
    staleBooks.add(storedBookPath);
    return { error: 'importOpenFailure' };
  }

  const existingRecord =
    existingRecordOverride || bookshelf.find((book) => book.path === storedBookPath) || null;
  const displayName = existingRecord?.displayName || file.displayName;

  let storedFilePath = existingStoredFilePath;
  let assetsDirectory = null;
  if (persistManagedCopy) {
    try {
      const stored = store.saveImportedFile(
        file,
        existingStoredFilePath || existingRecord?.storedFilePath || null,
      );
      storedFilePath = stored.path;
      assetsDirectory = stored.assetsDirectory || null;
    } catch {
      storedFilePath = existingStoredFilePath || existingRecord?.storedFilePath || file.path;
    }
  } else if (storedFilePath) {
    const candidate = store.assetsDirectoryFor(storedFilePath);
    if (candidate && fs.existsSync(candidate)) assetsDirectory = candidate;
  }
  if (!storedFilePath) storedFilePath = file.path;

  const lineCount = file.content.length;
  const lastReadLineIndex = clamp(
    Math.trunc(existingRecord?.lastReadLineIndex ?? 0),
    0,
    Math.max(0, lineCount - 1),
  );

  const record = {
    path: storedBookPath,
    displayName,
    lastOpenedAt: new Date().toISOString(),
    lastReadLineIndex,
    burnedLineCount: 0,
    burnModeEnabled: false,
    storedFilePath,
    fileBookmark: existingBookmark ?? existingRecord?.fileBookmark ?? null,
  };

  const updated = await store.saveBook(record);
  bookshelf = store.sortBookshelf(updated);
  staleBooks.delete(storedBookPath);

  return {
    content: file.content,
    displayName,
    bookPath: storedBookPath,
    storedFilePath,
    assetsDirectory,
    readLineIndex: lastReadLineIndex,
  };
}

const IMAGE_CAPABLE_EXTENSIONS = new Set([
  '.epub',
  '.docx',
  '.html',
  '.htm',
  '.xhtml',
  '.md',
  '.markdown',
  '.fb2',
]);

async function openBookByPath(bookPath) {
  const record = bookshelf.find((book) => book.path === bookPath) || null;

  // One-time upgrade: books imported before image support have a text-only
  // managed copy. Re-extract from the original source once so embedded images
  // and heading markers show up, keeping the saved line position.
  if (record && record.storedFilePath && record.imageScanVersion !== 1) {
    const extension = path.extname(record.path || '').toLowerCase();
    let storedContent = null;
    try {
      storedContent = fs.readFileSync(record.storedFilePath, 'utf8');
    } catch {
      storedContent = null;
    }
    const needsReimport =
      IMAGE_CAPABLE_EXTENSIONS.has(extension) &&
      !(storedContent && storedContent.includes('\u0001IMG:')) &&
      fs.existsSync(record.path);

    if (needsReimport) {
      const refreshed = await importFromResolvedPath(record.path, {
        storedBookPath: record.path,
        existingStoredFilePath: record.storedFilePath,
        existingRecordOverride: record,
        persistManagedCopy: true,
      });
      if (!refreshed.error) {
        const updatedRecord = {
          ...(bookshelf.find((book) => book.path === record.path) || record),
          imageScanVersion: 1,
        };
        const saved = await store.saveBook(updatedRecord);
        bookshelf = store.sortBookshelf(saved);
        return refreshed;
      }
    }

    const markedRecord = {
      ...(bookshelf.find((book) => book.path === record.path) || record),
      imageScanVersion: 1,
    };
    const saved = await store.saveBook(markedRecord);
    bookshelf = store.sortBookshelf(saved);
    const marked = bookshelf.find((book) => book.path === record.path) || markedRecord;
    return openBookshelfRecord(marked, bookPath);
  }

  return openBookshelfRecord(record, bookPath);
}

async function openBookshelfRecord(record, fallbackPath) {
  if (record && record.storedFilePath) {
    const localResult = await importFromResolvedPath(record.storedFilePath, {
      storedBookPath: record.path,
      existingStoredFilePath: record.storedFilePath,
      persistManagedCopy: false,
      existingBookmark: record.fileBookmark,
      existingRecordOverride: record,
    });
    if (!localResult.error) return localResult;
  }

  const targetPath = record ? record.path : fallbackPath;
  return importFromResolvedPath(targetPath, {
    storedBookPath: targetPath,
    existingStoredFilePath: record?.storedFilePath ?? null,
    existingRecordOverride: record,
  });
}

// ---------------------------------------------------------------------------
// Tray / boss key
// ---------------------------------------------------------------------------

function shouldShowTray() {
  return Boolean(settings.hideTaskbarIcon || windowController?.bossKeyHidden);
}

function refreshTray() {
  if (!tray) return;
  if (!shouldShowTray()) {
    tray.destroy();
    return;
  }
  const appName = effectiveAppDisplayName(settings);
  tray.show(settings.appDisguisePreset, {
    appName,
    showLabel: nativeString('show', { appName }),
    exitLabel: nativeString('exit'),
  });
}

function applyBossKeyHotkey() {
  if (!hotkeys) return;
  hotkeys.apply(settings.shortcutBindings?.bossKey ?? 'controlShiftB');
}

function broadcast(channel, payload) {
  if (windowController?.isAlive) {
    windowController.window.webContents.send(channel, payload);
  }
}

/**
 * Development aid: `--screenshot=<file>` renders one frame and exits so the
 * window can be inspected without a human at the keyboard.
 */
function maybeCaptureScreenshot(window) {
  const argument = process.argv.find((value) => value.startsWith('--screenshot='));
  if (!argument) return;
  const targetPath = argument.slice('--screenshot='.length);
  const withPanel = process.argv.includes('--with-panel');
  const delay = Number.parseInt(
    (process.argv.find((value) => value.startsWith('--screenshot-delay=')) || '').split('=')[1],
    10,
  );
  const wait = Number.isFinite(delay) ? delay : 2200;

  setTimeout(async () => {
    try {
      if (withPanel) {
        window.webContents.send('debug:panel');
        await new Promise((resolve) => setTimeout(resolve, 1400));
      }
      const scrollArgument = process.argv.find((value) =>
        value.startsWith('--panel-scroll='),
      );
      if (scrollArgument) {
        const offset = Number.parseInt(scrollArgument.split('=')[1], 10);
        await window.webContents.executeJavaScript(
          `(() => { const node = document.querySelector('.panel-scroll'); if (node) node.scrollTop = ${Number.isFinite(offset) ? offset : 0}; })()`,
        );
        await new Promise((resolve) => setTimeout(resolve, 400));
      }

      const scriptArgument = process.argv.find((value) =>
        value.startsWith('--debug-script='),
      );
      if (scriptArgument) {
        const scriptPath = scriptArgument.slice('--debug-script='.length);
        try {
          const code = fs.readFileSync(scriptPath, 'utf8');
          const result = await window.webContents.executeJavaScript(code);
          fs.writeFileSync(
            `${targetPath}.result.txt`,
            typeof result === 'string' ? result : JSON.stringify(result, null, 2),
            'utf8',
          );
        } catch (error) {
          logCrash('debug-script', error);
        }
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      const image = await window.webContents.capturePage();
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, image.toPNG());
      try {
        const dump = await window.webContents.executeJavaScript(
          'window.__dumpLayout ? window.__dumpLayout() : "no layout helper"',
        );
        fs.writeFileSync(`${targetPath}.txt`, String(dump), 'utf8');
      } catch (error) {
        logCrash('dump', error);
      }
    } catch (error) {
      console.error(error);
    } finally {
      app.exit(0);
    }
  }, wait);
}

// ---------------------------------------------------------------------------
// Version check
// ---------------------------------------------------------------------------

function compareVersions(a, b) {
  const left = String(a).split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = String(b).split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    if (l !== r) return l > r ? 1 : -1;
  }
  return 0;
}

async function fetchLatestVersion() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(LATEST_VERSION_ENDPOINT, {
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'e-book-read',
      },
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const tag = String(payload.tag_name || payload.name || '').replace(/^v/i, '');
    return tag || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('app:bootstrap', () => {
    const bounds = windowController.getBounds();
    const display = screen.getDisplayMatching(bounds);
    return {
      settings,
      bookshelf,
      version: app.getVersion(),
      locale: app.getLocale(),
      language: nativeLanguage(),
      platform: process.platform,
      staleBooks: [...staleBooks],
      tokens: m3.buildTokens(),
      bounds,
      workArea: display.workArea,
      workAreaSize: display.workAreaSize,
      resetDisplay: isResetDisplayRequested(),
      bossKeyRegistered: Boolean(hotkeys?.registered),
    };
  });

  ipcMain.handle('settings:save', async (_event, nextSettings) => {
    const previous = settings;
    settings = nextSettings;
    store.saveSettings(settings);

    if (!windowController.controlPanelRestore) {
      windowController.syncPresentation(settings);
    } else {
      windowController.window.setTitle(effectiveAppDisplayName(settings));
      windowController.syncIcon(settings);
      windowController.window.setSkipTaskbar(Boolean(settings.hideTaskbarIcon));
      windowController.window.setAlwaysOnTop(Boolean(settings.alwaysOnTop));
    }

    if (
      previous.shortcutBindings?.bossKey !== settings.shortcutBindings?.bossKey ||
      previous.languageMode !== settings.languageMode ||
      previous.appDisguisePreset !== settings.appDisguisePreset
    ) {
      applyBossKeyHotkey();
      refreshTray();
    }
    refreshTray();
    return {
      settings,
      bounds: windowController.getBounds(),
      bossKeyRegistered: Boolean(hotkeys?.registered),
    };
  });

  ipcMain.handle('bookshelf:list', () => bookshelf);

  ipcMain.handle('book:open', async (_event, bookPath) => {
    const result = await openBookByPath(bookPath);
    if (!result.error) {
      broadcast('bookshelf:changed', bookshelf);
    } else {
      broadcast('bookshelf:stale', [...staleBooks]);
    }
    return { ...result, bookshelf };
  });

  ipcMain.handle('book:import-dialog', async () => {
    const result = await dialog.showOpenDialog(windowController.window, {
      title: 'ebook',
      properties: ['openFile'],
      filters: [
        {
          name: 'ebook',
          extensions: [
            'txt',
            'md',
            'markdown',
            'html',
            'htm',
            'xhtml',
            'fb2',
            'epub',
            'docx',
            'pdf',
          ],
        },
      ],
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    const opened = await openBookByPath(result.filePaths[0]);
    if (!opened.error) broadcast('bookshelf:changed', bookshelf);
    return { ...opened, bookshelf, canceled: false };
  });

  ipcMain.handle('book:remove', async (_event, bookPath) => {
    const record = bookshelf.find((book) => book.path === bookPath) || null;
    const updated = await store.removeBook(bookPath);
    bookshelf = store.sortBookshelf(updated);
    staleBooks.delete(bookPath);
    if (record?.storedFilePath) store.deleteStoredFile(record.storedFilePath);
    return { bookshelf };
  });

  ipcMain.handle('bookshelf:progress', async (_event, payload) => {
    const bookPath = payload?.path;
    const lineIndex = Math.trunc(payload?.lineIndex ?? 0);
    if (typeof bookPath !== 'string' || !bookPath) return { bookshelf };
    const record = bookshelf.find((book) => book.path === bookPath);
    if (!record) return { bookshelf };

    const nextRecord = {
      ...record,
      lastReadLineIndex: Math.max(0, lineIndex),
      burnedLineCount: 0,
      burnModeEnabled: false,
      lastOpenedAt: new Date().toISOString(),
    };
    const updated = await store.saveBook(nextRecord, { onlyIfPresent: true });
    bookshelf = store.sortBookshelf(updated);
    return { bookshelf };
  });

  ipcMain.handle('window:bounds', () => windowController.getBounds());

  ipcMain.handle('window:move-to', (_event, position) => {
    if (!position) return null;
    const bounds = windowController.getBounds();
    if (!bounds) return null;
    // Keep the drag-start size for the whole drag: letting setBounds() read the
    // current size back each time makes Windows round the window 1px larger per
    // move, so the window would grow a little on every drag.
    windowController.setBounds({
      x: position.x,
      y: position.y,
      width: windowController.canonicalSize.width,
      height: windowController.canonicalSize.height,
    });
    return null;
  });

  ipcMain.handle('window:set-bounds', (_event, bounds) => {
    if (!bounds) return null;
    windowController.setBounds(bounds);
    windowController.noteManualResize(settings, {
      width: Number.isFinite(bounds.width) ? bounds.width : windowController.getBounds().width,
      height: Number.isFinite(bounds.height) ? bounds.height : windowController.getBounds().height,
    });
    return null;
  });

  ipcMain.handle('window:control-panel-open', () => {
    windowController.prepareForControlPanel();
    const bounds = windowController.getBounds();
    const display = screen.getDisplayMatching(bounds);
    return { bounds, workArea: display.workArea, workAreaSize: display.workAreaSize };
  });

  ipcMain.handle('window:control-panel-close', () => {
    windowController.restoreAfterControlPanel(settings);
    return { bounds: windowController.getBounds() };
  });

  ipcMain.handle('window:close', () => {
    quitting = true;
    app.quit();
    return true;
  });

  ipcMain.handle('window:locate', () => {
    windowController.locateReader(settings);
    return true;
  });

  ipcMain.handle('window:boss-toggle', () => {
    const willHide = !windowController.bossKeyHidden;
    if (windowController.bossKeyHidden) {
      windowController.restoreFromBossKey(settings);
    } else {
      windowController.hideForBossKey();
    }
    refreshTray();
    return { hidden: windowController.bossKeyHidden, willHide };
  });

  ipcMain.handle('window:focus', () => {
    windowController.bringToForeground();
    return true;
  });

  ipcMain.handle('font:pick', async () => {
    const result = await dialog.showOpenDialog(windowController.window, {
      title: 'font',
      properties: ['openFile'],
      filters: [{ name: 'font', extensions: ['ttf', 'otf'] }],
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    const fontPath = result.filePaths[0];
    return {
      canceled: false,
      path: fontPath,
      name: path.basename(fontPath),
      url: pathToFileURL(fontPath).href,
    };
  });

  ipcMain.handle('about:check-latest', async () => {
    const current = app.getVersion();
    const latest = await fetchLatestVersion();
    if (!latest) return { status: 'checkFailed', current };
    if (compareVersions(latest, current) <= 0) return { status: 'latest', current, latest };
    return { status: 'newer', current, latest };
  });

  ipcMain.handle('shell:open-external', async (_event, url) => {
    try {
      await shell.openExternal(url);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:paths', () => ({
    releasesUrl: RELEASES_URL,
    issuesUrl: ISSUES_URL,
    assetsDirectory: ASSETS_DIRECTORY,
  }));
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (windowController?.isAlive) {
      windowController.bringToForeground();
    }
  });

  app.setAppUserModelId('com.example.cheatreader');

  app.whenReady().then(async () => {
    const stored = store.loadSettings();
    const applied = applyLaunchOptions(stored);
    settings = applied.settings;
    if (applied.changed) store.saveSettings(settings);
    reloadBookshelf();

    windowController = new ReaderWindowController({
      assetsDirectory: ASSETS_DIRECTORY,
      preloadPath: PRELOAD_PATH,
      rendererPath: RENDERER_PATH,
    });
    const window = windowController.create(settings);
    windowController.syncPresentation(settings);

    tray = new ReaderTray({
      assetsDirectory: ASSETS_DIRECTORY,
      onShow: () => {
        windowController.bringToForeground();
        broadcast('tray:show', null);
      },
      onExit: () => {
        quitting = true;
        app.quit();
      },
    });

    hotkeys = new BossKeyHotkeys({
      onTrigger: () => {
        const willHide = !windowController.bossKeyHidden;
        if (windowController.bossKeyHidden) {
          windowController.restoreFromBossKey(settings);
        } else {
          windowController.hideForBossKey();
        }
        refreshTray();
        broadcast('boss:changed', { hidden: windowController.bossKeyHidden, willHide });
      },
    });
    applyBossKeyHotkey();

    registerIpc();

    window.on('focus', () => {
      broadcast('window:focus', null);
    });

    window.webContents.on('did-finish-load', () => {
      refreshTray();
      maybeCaptureScreenshot(window);
    });

    window.on('close', () => {
      quitting = true;
    });

    app.on('window-all-closed', () => {
      app.quit();
    });

    app.on('will-quit', () => {
      hotkeys?.unregister();
      tray?.destroy();
    });
  });

  app.on('activate', () => {
    windowController?.bringToForeground();
  });
}
