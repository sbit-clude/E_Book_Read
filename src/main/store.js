'use strict';

/**
 * Persistence layer.
 *
 * The reference app stores settings through shared_preferences (which prefixes
 * every key with "flutter.") and keeps the bookshelf plus managed text copies
 * under %APPDATA%\CheatReader\library. We use exactly the same files and keys so
 * an existing CheatReader installation is picked up unchanged.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP_DATA =
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

const PREFS_DIRECTORY =
  process.env.CHEATREADER_PREFS_DIR || path.join(APP_DATA, 'com.example', 'cheatreader');
const PREFS_FILE = path.join(PREFS_DIRECTORY, 'shared_preferences.json');
const LIBRARY_DIRECTORY =
  process.env.CHEATREADER_LIBRARY_DIR || path.join(APP_DATA, 'CheatReader', 'library');
const BOOKSHELF_FILE = path.join(LIBRARY_DIRECTORY, 'bookshelf.json');

const PREFIX = 'flutter.';

const SETTINGS_KEYS = {
  textSelectionEnabled: 'reader.textSelectionEnabled',
  oneLineMode: 'reader.oneLineMode',
  modeToggleTrigger: 'reader.modeToggleTrigger',
  languageMode: 'reader.languageMode',
  appDisguisePreset: 'reader.appDisguisePreset',
  customAppDisplayName: 'reader.customAppDisplayName',
  alwaysOnTop: 'reader.alwaysOnTop',
  hideTaskbarIcon: 'reader.hideTaskbarIcon',
  locatorHighlightEnabled: 'reader.locatorHighlightEnabled',
  readingAnimationEnabled: 'reader.readingAnimationEnabled',
  readerBackground: 'reader.background',
  lightSettingsPanel: 'reader.lightSettingsPanel',
  preferPunctuationLineBreaks: 'reader.preferPunctuationLineBreaks',
  fontScale: 'reader.fontScale',
  lineSpacing: 'reader.lineSpacing',
  readingWidthFactor: 'reader.readingWidthFactor',
  windowOpacity: 'reader.windowOpacity',
  fontFamilyPreset: 'reader.fontFamilyPreset',
  customFontPath: 'reader.customFontPath',
  customFontDisplayName: 'reader.customFontDisplayName',
  transparentModeEnabled: 'reader.transparentModeEnabled',
  transparentTextShadowEnabled: 'reader.transparentTextShadowEnabled',
  textColorMode: 'reader.textColorMode',
  customTextColorValue: 'reader.customTextColorValue',
  textBrightnessFactor: 'reader.textBrightnessFactor',
  shortcutBindings: 'reader.shortcutBindings',
  autoPageEnabled: 'reader.autoPageEnabled',
  autoPageIntervalSeconds: 'reader.autoPageIntervalSeconds',
  autoPageGranularity: 'reader.autoPageGranularity',
  pageOverlapLineCount: 'reader.pageOverlapLineCount',
  bookshelf: 'reader.bookshelf',
};

const LIMITS = {
  minTextBrightnessFactor: 0.35,
  maxTextBrightnessFactor: 1.0,
  minFontScale: 0.5,
  maxFontScale: 1.4,
  minLineSpacing: 1.2,
  maxLineSpacing: 2.0,
  minReadingWidthFactor: 0.55,
  maxReadingWidthFactor: 1.0,
  minWindowOpacity: 0.0,
  maxWindowOpacity: 1.0,
  minAutoPageIntervalSeconds: 1,
  maxAutoPageIntervalSeconds: 60,
  minPageOverlapLineCount: 0,
  maxPageOverlapLineCount: 5,
};

const DEFAULT_CUSTOM_TEXT_COLOR = 0xfff4f4f0;

const DEFAULT_SHORTCUTS = {
  nextLine: 'arrowDown',
  previousLine: 'arrowUp',
  nextPage: 'pageDown',
  previousPage: 'pageUp',
  toggleMode: 'keyM',
  bossKey: 'controlShiftB',
  locateReader: 'controlShiftF',
  autoPage: 'keyA',
};

const DEFAULT_SETTINGS = {
  oneLineMode: false,
  modeToggleTrigger: 'doubleClick',
  languageMode: 'system',
  appDisguisePreset: 'cheatReader',
  customAppDisplayName: null,
  alwaysOnTop: false,
  hideTaskbarIcon: false,
  locatorHighlightEnabled: true,
  readingAnimationEnabled: false,
  readerBackground: 'automatic',
  lightSettingsPanel: false,
  textSelectionEnabled: false,
  preferPunctuationLineBreaks: true,
  fontScale: 1.0,
  lineSpacing: 1.5,
  readingWidthFactor: 1.0,
  windowOpacity: 0.94,
  fontFamilyPreset: 'system',
  customFontPath: null,
  customFontDisplayName: null,
  transparentModeEnabled: false,
  transparentTextShadowEnabled: true,
  textColorMode: 'adaptive',
  customTextColorValue: DEFAULT_CUSTOM_TEXT_COLOR,
  textBrightnessFactor: 1.0,
  shortcutBindings: { ...DEFAULT_SHORTCUTS },
  autoPageEnabled: false,
  autoPageIntervalSeconds: 5,
  autoPageGranularity: 'page',
  pageOverlapLineCount: 1,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeNumber(value, fallback, min, max) {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return clamp(value, min, max);
}

function normalizeOpaqueColor(value) {
  const numeric = typeof value === 'number' ? value : Number.parseInt(value, 10);
  if (!Number.isFinite(numeric)) return DEFAULT_CUSTOM_TEXT_COLOR;
  return (0xff000000 | (numeric & 0x00ffffff)) >>> 0;
}

function readJsonFileSync(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

let preferenceCache = null;

function readPreferences() {
  if (preferenceCache) return preferenceCache;
  const parsed = readJsonFileSync(PREFS_FILE, {});
  preferenceCache = parsed && typeof parsed === 'object' ? parsed : {};
  return preferenceCache;
}

function writePreferences() {
  const payload = JSON.stringify(preferenceCache || {});
  try {
    fs.mkdirSync(PREFS_DIRECTORY, { recursive: true });
    const temporary = `${PREFS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, payload, 'utf8');
    fs.renameSync(temporary, PREFS_FILE);
  } catch (error) {
    // Settings are best effort: a read-only profile must not break reading.
    console.warn('[store] could not persist settings:', error.message);
  }
}

function getPref(key) {
  return readPreferences()[PREFIX + key];
}

function setPref(key, value) {
  const preferences = readPreferences();
  if (value === null || value === undefined) {
    delete preferences[PREFIX + key];
  } else {
    preferences[PREFIX + key] = value;
  }
  writePreferences();
}

function removePref(key) {
  setPref(key, null);
}

function enumOrDefault(value, allowed, fallback) {
  return typeof value === 'string' && allowed.includes(value) ? value : fallback;
}

function loadShortcutBindings() {
  const raw = getPref(SETTINGS_KEYS.shortcutBindings);
  if (typeof raw !== 'string' || !raw) return { ...DEFAULT_SHORTCUTS };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SHORTCUTS };
    const bindings = { ...DEFAULT_SHORTCUTS };
    for (const key of Object.keys(DEFAULT_SHORTCUTS)) {
      if (typeof parsed[key] === 'string' && parsed[key]) bindings[key] = parsed[key];
    }
    // Legacy migration: a bare "keyB" boss key means the old Ctrl-less binding.
    if (parsed.bossKey === 'keyB') bindings.bossKey = 'controlShiftB';
    return bindings;
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

function loadSettings() {
  return {
    oneLineMode: Boolean(getPref(SETTINGS_KEYS.oneLineMode) ?? DEFAULT_SETTINGS.oneLineMode),
    modeToggleTrigger: enumOrDefault(
      getPref(SETTINGS_KEYS.modeToggleTrigger),
      ['doubleClick', 'middleClick', 'keyboardShortcut'],
      DEFAULT_SETTINGS.modeToggleTrigger,
    ),
    languageMode: enumOrDefault(
      getPref(SETTINGS_KEYS.languageMode),
      ['system', 'simplifiedChinese', 'english'],
      DEFAULT_SETTINGS.languageMode,
    ),
    appDisguisePreset: enumOrDefault(
      getPref(SETTINGS_KEYS.appDisguisePreset),
      ['cheatReader', 'codeEditor', 'devStudio', 'terminal', 'notes'],
      DEFAULT_SETTINGS.appDisguisePreset,
    ),
    customAppDisplayName: normalizeOptionalString(getPref(SETTINGS_KEYS.customAppDisplayName)),
    alwaysOnTop: Boolean(getPref(SETTINGS_KEYS.alwaysOnTop) ?? DEFAULT_SETTINGS.alwaysOnTop),
    hideTaskbarIcon: Boolean(
      getPref(SETTINGS_KEYS.hideTaskbarIcon) ?? DEFAULT_SETTINGS.hideTaskbarIcon,
    ),
    locatorHighlightEnabled: Boolean(
      getPref(SETTINGS_KEYS.locatorHighlightEnabled) ?? DEFAULT_SETTINGS.locatorHighlightEnabled,
    ),
    readingAnimationEnabled: Boolean(
      getPref(SETTINGS_KEYS.readingAnimationEnabled) ?? DEFAULT_SETTINGS.readingAnimationEnabled,
    ),
    readerBackground: enumOrDefault(
      getPref(SETTINGS_KEYS.readerBackground),
      ['automatic', 'white', 'black'],
      DEFAULT_SETTINGS.readerBackground,
    ),
    lightSettingsPanel: Boolean(
      getPref(SETTINGS_KEYS.lightSettingsPanel) ?? DEFAULT_SETTINGS.lightSettingsPanel,
    ),
    textSelectionEnabled: Boolean(
      getPref(SETTINGS_KEYS.textSelectionEnabled) ?? DEFAULT_SETTINGS.textSelectionEnabled,
    ),
    preferPunctuationLineBreaks: Boolean(
      getPref(SETTINGS_KEYS.preferPunctuationLineBreaks) ??
        DEFAULT_SETTINGS.preferPunctuationLineBreaks,
    ),
    fontScale: normalizeNumber(
      getPref(SETTINGS_KEYS.fontScale),
      DEFAULT_SETTINGS.fontScale,
      LIMITS.minFontScale,
      LIMITS.maxFontScale,
    ),
    lineSpacing: normalizeNumber(
      getPref(SETTINGS_KEYS.lineSpacing),
      DEFAULT_SETTINGS.lineSpacing,
      LIMITS.minLineSpacing,
      LIMITS.maxLineSpacing,
    ),
    readingWidthFactor: normalizeNumber(
      getPref(SETTINGS_KEYS.readingWidthFactor),
      DEFAULT_SETTINGS.readingWidthFactor,
      LIMITS.minReadingWidthFactor,
      LIMITS.maxReadingWidthFactor,
    ),
    windowOpacity: normalizeNumber(
      getPref(SETTINGS_KEYS.windowOpacity),
      DEFAULT_SETTINGS.windowOpacity,
      LIMITS.minWindowOpacity,
      LIMITS.maxWindowOpacity,
    ),
    fontFamilyPreset: enumOrDefault(
      getPref(SETTINGS_KEYS.fontFamilyPreset),
      ['system', 'serif', 'monospace', 'custom'],
      DEFAULT_SETTINGS.fontFamilyPreset,
    ),
    customFontPath: normalizeOptionalString(getPref(SETTINGS_KEYS.customFontPath)),
    customFontDisplayName: normalizeOptionalString(getPref(SETTINGS_KEYS.customFontDisplayName)),
    transparentModeEnabled: Boolean(
      getPref(SETTINGS_KEYS.transparentModeEnabled) ?? DEFAULT_SETTINGS.transparentModeEnabled,
    ),
    transparentTextShadowEnabled: Boolean(
      getPref(SETTINGS_KEYS.transparentTextShadowEnabled) ??
        DEFAULT_SETTINGS.transparentTextShadowEnabled,
    ),
    textColorMode: enumOrDefault(
      getPref(SETTINGS_KEYS.textColorMode),
      ['adaptive', 'custom'],
      DEFAULT_SETTINGS.textColorMode,
    ),
    customTextColorValue: normalizeOpaqueColor(
      getPref(SETTINGS_KEYS.customTextColorValue) ?? DEFAULT_SETTINGS.customTextColorValue,
    ),
    textBrightnessFactor: normalizeNumber(
      getPref(SETTINGS_KEYS.textBrightnessFactor),
      DEFAULT_SETTINGS.textBrightnessFactor,
      LIMITS.minTextBrightnessFactor,
      LIMITS.maxTextBrightnessFactor,
    ),
    shortcutBindings: loadShortcutBindings(),
    autoPageEnabled: Boolean(
      getPref(SETTINGS_KEYS.autoPageEnabled) ?? DEFAULT_SETTINGS.autoPageEnabled,
    ),
    autoPageIntervalSeconds: clamp(
      Math.trunc(getPref(SETTINGS_KEYS.autoPageIntervalSeconds) ?? DEFAULT_SETTINGS.autoPageIntervalSeconds),
      LIMITS.minAutoPageIntervalSeconds,
      LIMITS.maxAutoPageIntervalSeconds,
    ),
    autoPageGranularity: enumOrDefault(
      getPref(SETTINGS_KEYS.autoPageGranularity),
      ['page', 'line'],
      DEFAULT_SETTINGS.autoPageGranularity,
    ),
    pageOverlapLineCount: clamp(
      Math.trunc(getPref(SETTINGS_KEYS.pageOverlapLineCount) ?? DEFAULT_SETTINGS.pageOverlapLineCount),
      LIMITS.minPageOverlapLineCount,
      LIMITS.maxPageOverlapLineCount,
    ),
  };
}

function normalizeOptionalString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function saveSettings(settings) {
  setPref(SETTINGS_KEYS.oneLineMode, Boolean(settings.oneLineMode));
  setPref(SETTINGS_KEYS.modeToggleTrigger, settings.modeToggleTrigger);
  setPref(SETTINGS_KEYS.languageMode, settings.languageMode);
  setPref(SETTINGS_KEYS.appDisguisePreset, settings.appDisguisePreset);
  const customName = normalizeOptionalString(settings.customAppDisplayName);
  if (customName) setPref(SETTINGS_KEYS.customAppDisplayName, customName);
  else removePref(SETTINGS_KEYS.customAppDisplayName);
  setPref(SETTINGS_KEYS.textSelectionEnabled, Boolean(settings.textSelectionEnabled));
  setPref(SETTINGS_KEYS.alwaysOnTop, Boolean(settings.alwaysOnTop));
  setPref(SETTINGS_KEYS.readerBackground, settings.readerBackground);
  setPref(SETTINGS_KEYS.lightSettingsPanel, Boolean(settings.lightSettingsPanel));
  setPref(SETTINGS_KEYS.hideTaskbarIcon, Boolean(settings.hideTaskbarIcon));
  setPref(SETTINGS_KEYS.locatorHighlightEnabled, Boolean(settings.locatorHighlightEnabled));
  setPref(SETTINGS_KEYS.readingAnimationEnabled, Boolean(settings.readingAnimationEnabled));
  setPref(SETTINGS_KEYS.preferPunctuationLineBreaks, Boolean(settings.preferPunctuationLineBreaks));
  setPref(
    SETTINGS_KEYS.fontScale,
    normalizeNumber(settings.fontScale, DEFAULT_SETTINGS.fontScale, LIMITS.minFontScale, LIMITS.maxFontScale),
  );
  setPref(
    SETTINGS_KEYS.lineSpacing,
    normalizeNumber(
      settings.lineSpacing,
      DEFAULT_SETTINGS.lineSpacing,
      LIMITS.minLineSpacing,
      LIMITS.maxLineSpacing,
    ),
  );
  setPref(
    SETTINGS_KEYS.readingWidthFactor,
    normalizeNumber(
      settings.readingWidthFactor,
      DEFAULT_SETTINGS.readingWidthFactor,
      LIMITS.minReadingWidthFactor,
      LIMITS.maxReadingWidthFactor,
    ),
  );
  setPref(
    SETTINGS_KEYS.windowOpacity,
    normalizeNumber(
      settings.windowOpacity,
      DEFAULT_SETTINGS.windowOpacity,
      LIMITS.minWindowOpacity,
      LIMITS.maxWindowOpacity,
    ),
  );
  setPref(SETTINGS_KEYS.fontFamilyPreset, settings.fontFamilyPreset);
  if (normalizeOptionalString(settings.customFontPath)) {
    setPref(SETTINGS_KEYS.customFontPath, settings.customFontPath);
  } else {
    removePref(SETTINGS_KEYS.customFontPath);
  }
  if (normalizeOptionalString(settings.customFontDisplayName)) {
    setPref(SETTINGS_KEYS.customFontDisplayName, settings.customFontDisplayName);
  } else {
    removePref(SETTINGS_KEYS.customFontDisplayName);
  }
  setPref(SETTINGS_KEYS.transparentModeEnabled, Boolean(settings.transparentModeEnabled));
  setPref(SETTINGS_KEYS.transparentTextShadowEnabled, Boolean(settings.transparentTextShadowEnabled));
  setPref(SETTINGS_KEYS.textColorMode, settings.textColorMode);
  setPref(SETTINGS_KEYS.customTextColorValue, normalizeOpaqueColor(settings.customTextColorValue));
  setPref(
    SETTINGS_KEYS.textBrightnessFactor,
    normalizeNumber(
      settings.textBrightnessFactor,
      DEFAULT_SETTINGS.textBrightnessFactor,
      LIMITS.minTextBrightnessFactor,
      LIMITS.maxTextBrightnessFactor,
    ),
  );
  setPref(SETTINGS_KEYS.shortcutBindings, JSON.stringify(settings.shortcutBindings || DEFAULT_SHORTCUTS));
  setPref(SETTINGS_KEYS.autoPageEnabled, Boolean(settings.autoPageEnabled));
  setPref(
    SETTINGS_KEYS.autoPageIntervalSeconds,
    clamp(
      Math.trunc(settings.autoPageIntervalSeconds ?? DEFAULT_SETTINGS.autoPageIntervalSeconds),
      LIMITS.minAutoPageIntervalSeconds,
      LIMITS.maxAutoPageIntervalSeconds,
    ),
  );
  setPref(SETTINGS_KEYS.autoPageGranularity, settings.autoPageGranularity);
  setPref(
    SETTINGS_KEYS.pageOverlapLineCount,
    clamp(
      Math.trunc(settings.pageOverlapLineCount ?? DEFAULT_SETTINGS.pageOverlapLineCount),
      LIMITS.minPageOverlapLineCount,
      LIMITS.maxPageOverlapLineCount,
    ),
  );
}

// ---------------------------------------------------------------------------
// Bookshelf
// ---------------------------------------------------------------------------

let bookshelfQueue = Promise.resolve();

function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const openedAt = typeof raw.lastOpenedAt === 'string' ? raw.lastOpenedAt : '';
  const record = {
    path: typeof raw.path === 'string' ? raw.path : '',
    displayName: typeof raw.displayName === 'string' ? raw.displayName : '',
    lastOpenedAt: openedAt || new Date(0).toISOString(),
    lastReadLineIndex: Number.isFinite(raw.lastReadLineIndex)
      ? Math.trunc(raw.lastReadLineIndex)
      : 0,
    burnedLineCount: Number.isFinite(raw.burnedLineCount) ? Math.trunc(raw.burnedLineCount) : 0,
    burnModeEnabled: Boolean(raw.burnModeEnabled),
    storedFilePath: typeof raw.storedFilePath === 'string' ? raw.storedFilePath : null,
    fileBookmark: typeof raw.fileBookmark === 'string' ? raw.fileBookmark : null,
  };
  if (Number.isFinite(raw.imageScanVersion)) {
    record.imageScanVersion = Math.trunc(raw.imageScanVersion);
  }
  return record;
}

function loadBookshelf() {
  const parsed = readJsonFileSync(BOOKSHELF_FILE, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.map(normalizeRecord).filter(Boolean);
}

function sortBookshelf(records) {
  return [...records].sort(
    (a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt),
  );
}

function enqueueBookshelfWrite(task) {
  const next = bookshelfQueue.then(task, task);
  bookshelfQueue = next.catch(() => {});
  return next;
}

function writeBookshelf(records) {
  try {
    fs.mkdirSync(LIBRARY_DIRECTORY, { recursive: true });
    const temporary = path.join(LIBRARY_DIRECTORY, `bookshelf.json.${process.pid}.tmp`);
    fs.writeFileSync(temporary, JSON.stringify(records), 'utf8');
    fs.renameSync(temporary, BOOKSHELF_FILE);
  } catch (error) {
    console.warn('[store] could not persist bookshelf:', error.message);
  }
}

function saveBook(record, { onlyIfPresent = false } = {}) {
  return enqueueBookshelfWrite(async () => {
    const books = loadBookshelf();
    if (onlyIfPresent && !books.some((item) => item.path === record.path)) return books;
    const next = books.filter((item) => item.path !== record.path);
    next.push(record);
    writeBookshelf(next);
    return next;
  });
}

function removeBook(bookPath) {
  return enqueueBookshelfWrite(async () => {
    const next = loadBookshelf().filter((item) => item.path !== bookPath);
    writeBookshelf(next);
    return next;
  });
}

function replaceBookshelf(records) {
  return enqueueBookshelfWrite(async () => {
    writeBookshelf(records);
    return records;
  });
}

// ---------------------------------------------------------------------------
// Managed library copies
// ---------------------------------------------------------------------------

const { slugify } = require('./importers');

function assetsDirectoryFor(storedPath) {
  if (!storedPath) return null;
  return storedPath.replace(/\.txt$/i, '') + '.assets';
}

function removeAssetsDirectory(storedPath) {
  const directory = assetsDirectoryFor(storedPath);
  if (!directory) return;
  try {
    if (fs.existsSync(directory)) fs.rmSync(directory, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

function saveImportedFile(file, existingStoredPath) {
  try {
    fs.mkdirSync(LIBRARY_DIRECTORY, { recursive: true });
  } catch (error) {
    console.warn('[store] library directory unavailable:', error.message);
    return { path: existingStoredPath || file.path, assetsDirectory: null };
  }
  const stamp = String(Date.now() * 1000);
  const targetPath =
    existingStoredPath ||
    path.join(LIBRARY_DIRECTORY, `${stamp}_${slugify(file.displayName)}.txt`);
  const temporary = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(temporary, file.content, 'utf8');
    fs.renameSync(temporary, targetPath);
  } catch (error) {
    console.warn('[store] could not store imported copy:', error.message);
    try {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    } catch {
      // ignore
    }
    return { path: existingStoredPath || file.path, assetsDirectory: null };
  }

  // Embedded images live next to the managed copy.
  const assetsDirectory = assetsDirectoryFor(targetPath);
  removeAssetsDirectory(targetPath);
  let hasAssets = false;
  if (Array.isArray(file.assets) && file.assets.length) {
    try {
      fs.mkdirSync(assetsDirectory, { recursive: true });
      for (const asset of file.assets) {
        if (!asset || !asset.name || !asset.data) continue;
        const safeName = path.basename(String(asset.name));
        if (!safeName) continue;
        fs.writeFileSync(path.join(assetsDirectory, safeName), asset.data);
        hasAssets = true;
      }
    } catch (error) {
      console.warn('[store] could not store images:', error.message);
    }
  }

  return { path: targetPath, assetsDirectory: hasAssets ? assetsDirectory : null };
}

function deleteStoredFile(storedPath) {
  try {
    if (storedPath && fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
  } catch {
    // ignore
  }
  removeAssetsDirectory(storedPath);
}

module.exports = {
  APP_DATA,
  PREFS_FILE,
  LIBRARY_DIRECTORY,
  BOOKSHELF_FILE,
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  LIMITS,
  loadSettings,
  saveSettings,
  loadBookshelf,
  sortBookshelf,
  saveBook,
  removeBook,
  replaceBookshelf,
  saveImportedFile,
  deleteStoredFile,
  assetsDirectoryFor,
};
