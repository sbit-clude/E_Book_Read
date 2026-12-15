'use strict';

/**
 * Control panel, rendered as a Material 3 dialog.
 *
 * Section order, copy, sizes and slider divisions follow
 * lib/src/reader_app.dart §5 (`_ReaderControlPanel`).
 */

(function () {
  const DISGUISE_NAMES = {
    cheatReader: 'E-Book-Read',
    codeEditor: 'Code Editor',
    devStudio: 'Dev Studio',
    terminal: 'Terminal',
    notes: 'Notes',
  };

  const SHORTCUT_ACTIONS = [
    'nextLine',
    'previousLine',
    'nextPage',
    'previousPage',
    'toggleMode',
    'bossKey',
    'locateReader',
    'autoPage',
  ];

  const SHORTCUT_LABELS = {
    nextLine: 'shortcutNextLine',
    previousLine: 'shortcutPreviousLine',
    nextPage: 'shortcutNextPage',
    previousPage: 'shortcutPreviousPage',
    toggleMode: 'shortcutToggleMode',
    bossKey: 'shortcutBossKey',
    locateReader: 'shortcutLocateReader',
    autoPage: 'shortcutAutoPage',
  };

  const LEGACY_KEYS = [
    { value: 'arrowDown', key: 'arrowdown', shift: false, control: false, alt: false, meta: false },
    { value: 'arrowUp', key: 'arrowup', shift: false, control: false, alt: false, meta: false },
    { value: 'pageDown', key: 'pagedown', shift: false, control: false, alt: false, meta: false },
    { value: 'pageUp', key: 'pageup', shift: false, control: false, alt: false, meta: false },
    { value: 'space', key: ' ', shift: false, control: false, alt: false, meta: false },
    { value: 'shiftSpace', key: ' ', shift: true, control: false, alt: false, meta: false },
    { value: 'keyJ', key: 'j', shift: false, control: false, alt: false, meta: false },
    { value: 'keyK', key: 'k', shift: false, control: false, alt: false, meta: false },
    { value: 'keyN', key: 'n', shift: false, control: false, alt: false, meta: false },
    { value: 'keyP', key: 'p', shift: false, control: false, alt: false, meta: false },
    { value: 'keyM', key: 'm', shift: false, control: false, alt: false, meta: false },
    { value: 'keyB', key: 'b', shift: false, control: false, alt: false, meta: false },
    { value: 'keyA', key: 'a', shift: false, control: false, alt: false, meta: false },
    { value: 'controlShiftF', key: 'f', shift: true, control: true, alt: false, meta: false },
    { value: 'controlShiftB', key: 'b', shift: true, control: true, alt: false, meta: false },
  ];

  const SPECIAL_KEY_IDS = {
    arrowup: 0x00100000300,
    arrowdown: 0x00100000301,
    arrowleft: 0x00100000302,
    arrowright: 0x00100000303,
    pageup: 0x00100000305,
    pagedown: 0x00100000306,
    ' ': 0x00000000020,
    escape: 0x0010000030c,
    enter: 0x0010000030d,
    backspace: 0x00100000309,
    delete: 0x00100000308,
    home: 0x00100000306,
    end: 0x0010000030a,
    tab: 0x00000000009,
  };

  let container = null;
  let context = null;
  let scrollElement = null;
  let dynamic = {};
  let recording = null;
  let recordingListener = null;
  let escapeListener = null;

  // -------------------------------------------------------------------------
  // DOM helpers
  // -------------------------------------------------------------------------

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function icon(name, size) {
    return window.createIcon(name, size);
  }

  function spacer(height) {
    return h('div', `spacer-${height}`);
  }

  function divider() {
    return h('hr', 'divider');
  }

  function sectionTitle(text) {
    return h('h3', 'section-title', text);
  }

  function t(key, params) {
    return context.t(key, params);
  }

  function appName(settings) {
    const custom = (settings.customAppDisplayName || '').trim();
    return custom || DISGUISE_NAMES[settings.appDisguisePreset] || 'E-Book-Read';
  }

  // -------------------------------------------------------------------------
  // Widgets
  // -------------------------------------------------------------------------

  function switchRow({ title, subtitle, checked, disabled, onChange }) {
    const row = h('div', 'm3-switch-row');
    const text = h('div', 'm3-switch-text');
    text.appendChild(h('div', 'm3-switch-title', title));
    if (subtitle) text.appendChild(h('div', 'm3-switch-subtitle', subtitle));

    const wrap = h('label', 'm3-switch');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(checked);
    input.disabled = Boolean(disabled);
    input.addEventListener('change', () => onChange(input.checked));
    wrap.appendChild(input);
    wrap.appendChild(h('span', 'track'));
    wrap.appendChild(h('span', 'thumb'));

    row.appendChild(text);
    row.appendChild(wrap);
    return row;
  }

  function segmented({ options, value, onChange }) {
    const wrap = h('div', 'm3-segmented');
    for (const option of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = option.value === value ? 'selected' : '';
      if (option.value === value) button.appendChild(icon('check', 18));
      button.appendChild(h('span', '', option.label));
      button.addEventListener('click', () => {
        if (option.value === value) return;
        onChange(option.value);
      });
      wrap.appendChild(button);
    }
    return wrap;
  }

  function sliderRow({ label, value, min, max, divisions, disabled, format, onChange }) {
    const row = h('div', 'm3-slider-row');
    const head = h('div', 'm3-slider-head');
    head.appendChild(h('span', '', label));
    const valueLabel = h('span', '', format(value));
    head.appendChild(valueLabel);

    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'm3-slider';
    input.min = String(min);
    input.max = String(max);
    input.step = String((max - min) / (divisions || 1));
    input.value = String(value);
    input.disabled = Boolean(disabled);

    const syncFill = (current) => {
      const ratio = (Number(current) - min) / (max - min || 1);
      input.style.setProperty('--fill', `${Math.max(0, Math.min(1, ratio)) * 100}%`);
    };
    syncFill(value);

    input.addEventListener('input', () => {
      const next = Number(input.value);
      valueLabel.textContent = format(next);
      syncFill(next);
      onChange(next);
    });

    row.appendChild(head);
    row.appendChild(input);
    return row;
  }

  function textField({ label, value, placeholder, help, maxLength, onChange }) {
    const wrap = h('div');
    if (label) wrap.appendChild(h('div', 'm3-field-label', label));
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'm3-field';
    input.value = value || '';
    if (placeholder) input.placeholder = placeholder;
    if (maxLength) input.maxLength = maxLength;
    const commit = () => {
      const next = input.value;
      if (maxLength) input.value = next.slice(0, maxLength);
      onChange(input.value);
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        commit();
        input.blur();
      }
      event.stopPropagation();
    });
    wrap.appendChild(input);
    if (help) wrap.appendChild(h('div', 'm3-field-help', help));
    return wrap;
  }

  function select({ label, value, options, onChange, underline }) {
    const wrap = h('div');
    if (label) wrap.appendChild(h('div', 'm3-field-label', label));
    const selectEl = document.createElement('select');
    selectEl.className = underline ? 'm3-select underline' : 'm3-select';
    for (const option of options) {
      const node = document.createElement('option');
      node.value = option.value;
      node.textContent = option.label;
      if (option.value === value) node.selected = true;
      selectEl.appendChild(node);
    }
    selectEl.addEventListener('change', () => onChange(selectEl.value));
    wrap.appendChild(selectEl);
    return wrap;
  }

  function filledButton({ label, iconName, onClick, block }) {
    const button = h('button', `m3-btn m3-btn-filled${block ? ' m3-btn-block' : ''}`);
    button.type = 'button';
    if (iconName) button.appendChild(icon(iconName, 18));
    button.appendChild(h('span', '', label));
    button.addEventListener('click', onClick);
    return button;
  }

  function outlinedButton({ label, iconName, onClick, block }) {
    const button = h('button', `m3-btn m3-btn-outlined${block ? ' m3-btn-block' : ''}`);
    button.type = 'button';
    if (iconName) button.appendChild(icon(iconName, 18));
    button.appendChild(h('span', '', label));
    button.addEventListener('click', onClick);
    return button;
  }

  function iconButton({ iconName, title, onClick }) {
    const button = h('button', 'm3-icon-button');
    button.type = 'button';
    button.title = title || '';
    button.appendChild(icon(iconName, 24));
    button.addEventListener('click', onClick);
    return button;
  }

  // -------------------------------------------------------------------------
  // Shortcut helpers
  // -------------------------------------------------------------------------

  function shortcutKeyLabel(storageValue) {
    const parsed = parseStorageValue(storageValue);
    if (!parsed) return storageValue;
    const parts = [];
    if (parsed.control) parts.push('Ctrl');
    if (parsed.alt) parts.push('Alt');
    if (parsed.shift) parts.push('Shift');
    if (parsed.meta) parts.push('Meta');

    let label;
    switch (parsed.key) {
      case 'arrowdown':
        label = t('shortcutKeyArrowDown');
        break;
      case 'arrowup':
        label = t('shortcutKeyArrowUp');
        break;
      case 'pagedown':
        label = t('shortcutKeyPageDown');
        break;
      case 'pageup':
        label = t('shortcutKeyPageUp');
        break;
      case ' ':
        label = t('shortcutKeySpace');
        break;
      default:
        label = parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key.toUpperCase();
        break;
    }
    return parts.length ? [...parts, label].join(' + ') : label;
  }

  function parseStorageValue(storageValue) {
    if (typeof storageValue !== 'string' || !storageValue) return null;
    const legacy = LEGACY_KEYS.find((item) => item.value === storageValue);
    if (legacy) {
      return {
        key: legacy.key,
        control: legacy.control,
        shift: legacy.shift,
        alt: legacy.alt,
        meta: legacy.meta,
      };
    }
    const parts = storageValue.split(':');
    if (parts.length !== 5) return null;
    const keyId = Number.parseInt(parts[0], 16);
    if (!Number.isFinite(keyId)) return null;
    return {
      key: eventKeyFromId(keyId),
      shift: parts[1] === '1',
      control: parts[2] === '1',
      alt: parts[3] === '1',
      meta: parts[4] === '1',
    };
  }

  function eventKeyFromId(keyId) {
    if (keyId >= 0x61 && keyId <= 0x7a) return String.fromCharCode(keyId);
    if (keyId >= 0x41 && keyId <= 0x5a) return String.fromCharCode(keyId).toLowerCase();
    for (const [name, id] of Object.entries(SPECIAL_KEY_IDS)) {
      if (id === keyId) return name;
    }
    if (keyId >= 0x0010000000b && keyId <= 0x00100000022) {
      return `f${keyId - 0x0010000000a}`;
    }
    return '?';
  }

  function idFromEventKey(key) {
    if (key.length === 1) {
      const code = key.toLowerCase().charCodeAt(0);
      if (code >= 0x61 && code <= 0x7a) return code;
      if (code >= 0x30 && code <= 0x39) return code;
      if (key === ' ') return 0x20;
    }
    const lower = key.toLowerCase();
    if (SPECIAL_KEY_IDS[lower]) return SPECIAL_KEY_IDS[lower];
    const fMatch = /^f(\d{1,2})$/.exec(lower);
    if (fMatch) {
      const index = Number.parseInt(fMatch[1], 10);
      if (index >= 1 && index <= 24) return 0x0010000000a + index;
    }
    if (key.length === 1) return key.toUpperCase().charCodeAt(0);
    return 0;
  }

  function isModifierKey(key) {
    return ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(key);
  }

  function storageValueFromEvent(event) {
    const shift = event.shiftKey;
    const control = event.ctrlKey;
    const alt = event.altKey;
    const meta = event.metaKey;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();

    const legacy = LEGACY_KEYS.find(
      (item) =>
        item.key === key &&
        item.shift === shift &&
        item.control === control &&
        item.alt === alt &&
        item.meta === meta,
    );
    if (legacy) return legacy.value;

    const keyId = idFromEventKey(event.key);
    return [
      keyId.toString(16),
      shift ? '1' : '0',
      control ? '1' : '0',
      alt ? '1' : '0',
      meta ? '1' : '0',
    ].join(':');
  }

  function assignShortcut(action, storageValue) {
    const settings = context.getSettings();
    const bindings = { ...settings.shortcutBindings };
    if (parseStorageValue(storageValue) === null) return;
    for (const other of SHORTCUT_ACTIONS) {
      if (other === action) continue;
      if (bindings[other] === storageValue) {
        context.showMessage(t('shortcutConflictMessage'));
        return;
      }
    }
    bindings[action] = storageValue;
    context.commitSettings({ shortcutBindings: bindings }, { structural: true });
  }

  function stopRecording() {
    if (recordingListener) {
      window.removeEventListener('keydown', recordingListener, true);
      recordingListener = null;
    }
    recording = null;
  }

  function startRecording(action, row, button) {
    stopRecording();
    recording = action;
    row.classList.add('recording');
    button.querySelector('span').textContent = '...';
    const iconNode = button.querySelector('.ic');
    if (iconNode) iconNode.replaceWith(window.createIcon('keyboard_command_key', 18));

    recordingListener = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (isModifierKey(event.key)) return;
      if (event.key === 'Escape') {
        stopRecording();
        render(true);
        return;
      }
      const storageValue = storageValueFromEvent(event);
      stopRecording();
      assignShortcut(action, storageValue);
      render(true);
    };
    window.addEventListener('keydown', recordingListener, true);
  }

  function shortcutRecorder(action) {
    const settings = context.getSettings();
    const row = h('div', 'shortcut-row');
    row.appendChild(h('div', 'shortcut-label', t(SHORTCUT_LABELS[action])));

    const button = h('button', 'shortcut-button');
    button.type = 'button';
    button.title = t(SHORTCUT_LABELS[action]);
    button.appendChild(icon('keyboard_outlined', 18));
    button.appendChild(h('span', '', shortcutKeyLabel(settings.shortcutBindings[action])));
    button.addEventListener('click', () => startRecording(action, row, button));
    row.appendChild(button);
    return row;
  }

  // -------------------------------------------------------------------------
  // Sections
  // -------------------------------------------------------------------------

  function buildBookshelf() {
    const wrap = h('div');
    wrap.appendChild(sectionTitle(t('sectionSimpleBookshelf')));
    const books = context.getBookshelf();
    if (!books.length) {
      wrap.appendChild(h('div', 'bookshelf-empty', t('bookshelfEmpty')));
      return wrap;
    }
    const currentPath = context.getCurrentBookPath();
    const list = h('div');
    for (const book of books) {
      const tile = h('div', `m3-book-tile${book.path === currentPath ? ' current' : ''}`);
      const main = h('div', 'm3-book-main');
      main.appendChild(
        h('div', 'm3-book-title', book.displayName || t('untitledText')),
      );
      let subtitle = t('positionLabel', { line: book.lastReadLineIndex + 1 });
      if (context.isStale(book.path)) subtitle += ` · ${t('fileMayBeInvalid')}`;
      main.appendChild(h('div', 'm3-book-subtitle', subtitle));
      main.addEventListener('click', () => {
        context.openBook(book.path).then(() => render(true));
      });
      tile.appendChild(main);

      const removeButton = iconButton({
        iconName: context.isStale(book.path) ? 'delete_forever' : 'delete_outline',
        title: t('removeTooltip'),
        onClick: () => {
          context.removeBook(book.path).then(() => render(true));
        },
      });
      tile.appendChild(removeButton);
      list.appendChild(tile);
    }
    wrap.appendChild(list);
    return wrap;
  }

  function buildPositionCard() {
    const stats = context.getStats();
    const card = h('div', 'position-card');

    const title = h('div', 'position-progress-title', t('currentProgressSummary', { percent: stats.progressPercent }));
    card.appendChild(title);
    card.appendChild(spacer(6));

    const lineSummary = h('div', 'position-line-summary', t('currentLineSummary', { current: stats.currentLineNumber, total: stats.totalLineCount }));
    card.appendChild(lineSummary);
    card.appendChild(spacer(12));

    const progressBar = h('div', 'progress-bar');
    const progressFill = h('span');
    progressFill.style.width = `${stats.progressPercent}%`;
    progressBar.appendChild(progressFill);
    card.appendChild(progressBar);
    card.appendChild(spacer(16));

    const statsRow = h('div', 'stat-cards');
    const statDefs = [
      { iconName: 'format_list_numbered_rounded', labelKey: 'readingPositionLineStat', value: `${stats.currentLineNumber}/${stats.totalLineCount}` },
      { iconName: 'menu_book_rounded', labelKey: 'readingPositionPageStat', value: `${stats.currentPageNumber}/${stats.totalPageCount}` },
      { iconName: 'track_changes_rounded', labelKey: 'readingPositionProgressStat', value: `${stats.progressPercent}%` },
    ];
    const statValues = [];
    for (const def of statDefs) {
      const cardEl = h('div', 'stat-card');
      const head = h('div', 'stat-card-head');
      head.appendChild(icon(def.iconName, 16));
      head.appendChild(h('span', 'stat-card-label', t(def.labelKey)));
      cardEl.appendChild(head);
      const valueEl = h('div', 'stat-card-value', def.value);
      cardEl.appendChild(valueEl);
      statValues.push(valueEl);
      statsRow.appendChild(cardEl);
    }
    card.appendChild(statsRow);
    card.appendChild(spacer(16));

    card.appendChild(
      jumpRow({
        iconName: 'format_list_numbered_rounded',
        label: t('jumpToLineLabel'),
        placeholder: t('jumpToLineHint', { max: stats.totalLineCount }),
        onSubmit: (value) => context.jumpToLine(value),
      }),
    );
    card.appendChild(spacer(12));
    card.appendChild(
      jumpRow({
        iconName: 'menu_book_rounded',
        label: t('jumpToPageLabel'),
        placeholder: t('jumpToPageHint', { max: stats.totalPageCount }),
        onSubmit: (value) => context.jumpToPage(value),
      }),
    );
    card.appendChild(spacer(12));
    card.appendChild(
      jumpRow({
        iconName: 'track_changes_rounded',
        label: t('jumpToPercentLabel'),
        placeholder: t('jumpToPercentHint'),
        onSubmit: (value) => context.jumpToPercent(value),
      }),
    );
    card.appendChild(spacer(12));
    card.appendChild(searchRow());

    dynamic.position = { title, lineSummary, progressFill, statValues };
    return card;
  }

  function jumpRow({ iconName, label, placeholder, onSubmit }) {
    const row = h('div', 'jump-row');
    row.appendChild(icon(iconName, 18));
    row.appendChild(h('div', 'jump-label', label));
    const input = document.createElement('input');
    input.className = 'jump-input';
    input.type = 'text';
    input.inputMode = 'numeric';
    input.placeholder = placeholder;
    input.addEventListener('input', () => {
      input.value = input.value.replace(/[^0-9]/g, '');
    });
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') onSubmit(input.value);
    });
    row.appendChild(input);
    const button = h('button', 'jump-go', t('jumpAction'));
    button.type = 'button';
    button.addEventListener('click', () => onSubmit(input.value));
    row.appendChild(button);
    return row;
  }

  function searchRow() {
    const row = h('div', 'jump-row');
    row.appendChild(icon('search_rounded', 18));
    row.appendChild(h('div', 'jump-label', t('searchLabel')));
    const input = document.createElement('input');
    input.className = 'jump-input';
    input.type = 'text';
    input.placeholder = t('searchHint');
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') context.searchNext(input.value);
    });
    row.appendChild(input);

    const prev = h('button', 'search-compact-btn');
    prev.type = 'button';
    prev.title = t('searchPreviousAction');
    prev.appendChild(icon('keyboard_arrow_up_rounded', 18));
    prev.addEventListener('click', () => context.searchPrevious(input.value));
    row.appendChild(prev);

    const next = h('button', 'search-compact-btn filled');
    next.type = 'button';
    next.title = t('searchNextAction');
    next.appendChild(icon('keyboard_arrow_down_rounded', 18));
    next.addEventListener('click', () => context.searchNext(input.value));
    row.appendChild(next);
    return row;
  }

  function buildSettingsSection() {
    const settings = context.getSettings();
    const wrap = h('div');

    // Light settings panel toggle.
    wrap.appendChild(
      switchRow({
        title: t('lightSettingsPanel'),
        checked: settings.lightSettingsPanel,
        onChange: (value) => context.commitSettings({ lightSettingsPanel: value }, { structural: true }),
      }),
    );
    wrap.appendChild(spacer(8));

    // Mode toggle trigger.
    wrap.appendChild(h('div', 'settings-label', t('modeToggleMethod')));
    wrap.appendChild(spacer(8));
    wrap.appendChild(
      segmented({
        value: settings.modeToggleTrigger,
        options: [
          { value: 'doubleClick', label: t('triggerDoubleClick') },
          { value: 'middleClick', label: t('triggerMiddleClick') },
          { value: 'keyboardShortcut', label: t('triggerKeyboard') },
        ],
        onChange: (value) => context.commitSettings({ modeToggleTrigger: value }, { structural: true }),
      }),
    );
    wrap.appendChild(spacer(8));

    const mode = settings.oneLineMode ? t('modeSingleLine') : t('modeMultiLine');
    let trigger;
    if (settings.modeToggleTrigger === 'doubleClick') trigger = t('triggerDoubleClickLong');
    else if (settings.modeToggleTrigger === 'middleClick') trigger = t('triggerMiddleClickLong');
    else
      trigger = t('triggerKeyboardLong', {
        shortcut: shortcutKeyLabel(settings.shortcutBindings.toggleMode),
      });
    const modeSummary = h('div', 'mode-summary', t('currentModeSummary', { mode, trigger }));
    wrap.appendChild(modeSummary);
    dynamic.modeSummary = modeSummary;

    wrap.appendChild(
      switchRow({
        title: t('alwaysOnTopTitle'),
        subtitle: t('alwaysOnTopSupported'),
        checked: settings.alwaysOnTop,
        onChange: (value) => context.commitSettings({ alwaysOnTop: value }),
      }),
    );
    wrap.appendChild(
      switchRow({
        title: t('hideTaskbarIconTitle'),
        subtitle: t('hideTaskbarIconSupported'),
        checked: settings.hideTaskbarIcon,
        onChange: (value) => context.commitSettings({ hideTaskbarIcon: value }),
      }),
    );
    wrap.appendChild(
      switchRow({
        title: t('locatorHighlightTitle'),
        subtitle: t('locatorHighlightSubtitle'),
        checked: settings.locatorHighlightEnabled,
        onChange: (value) => context.commitSettings({ locatorHighlightEnabled: value }, { structural: true }),
      }),
    );

    wrap.appendChild(spacer(8));
    const disguiseTitle = h('div', 'settings-label', t('appDisguiseTitle'));
    disguiseTitle.style.fontWeight = '500';
    wrap.appendChild(disguiseTitle);
    wrap.appendChild(spacer(8));
    wrap.appendChild(
      select({
        label: t('appDisguisePresetLabel'),
        value: settings.appDisguisePreset,
        options: [
          { value: 'cheatReader', label: t('appDisguisePresetCheatReader') },
          { value: 'codeEditor', label: t('appDisguisePresetCodeEditor') },
          { value: 'devStudio', label: t('appDisguisePresetDevStudio') },
          { value: 'terminal', label: t('appDisguisePresetTerminal') },
          { value: 'notes', label: t('appDisguisePresetNotes') },
        ],
        onChange: (value) => context.commitSettings({ appDisguisePreset: value }, { structural: true }),
      }),
    );
    wrap.appendChild(spacer(10));
    wrap.appendChild(
      textField({
        label: t('appDisguiseNameLabel'),
        help: t('appDisguiseSubtitle'),
        value: settings.customAppDisplayName || '',
        maxLength: 32,
        onChange: (value) => {
          const trimmed = value.trim();
          const normalized =
            trimmed === (DISGUISE_NAMES[settings.appDisguisePreset] || '') ? null : trimmed;
          context.commitSettings({ customAppDisplayName: normalized || null }, { structural: true });
        },
      }),
    );
    wrap.appendChild(spacer(8));

    wrap.appendChild(
      switchRow({
        title: t('transparentModeTitle'),
        subtitle: t('transparentModeSubtitle'),
        checked: settings.transparentModeEnabled,
        onChange: (value) => context.commitSettings({ transparentModeEnabled: value }, { structural: true }),
      }),
    );

    if (!settings.transparentModeEnabled) {
      wrap.appendChild(
        select({
          label: t('readerBackground'),
          value: settings.readerBackground,
          underline: true,
          options: [
            { value: 'automatic', label: t('backgroundAutomatic') },
            { value: 'white', label: t('backgroundWhite') },
            { value: 'black', label: t('backgroundBlack') },
          ],
          onChange: (value) => context.commitSettings({ readerBackground: value }, { structural: true }),
        }),
      );
    }

    wrap.appendChild(
      switchRow({
        title: t('transparentTextShadowTitle'),
        subtitle: t('transparentTextShadowSubtitle'),
        checked: settings.transparentTextShadowEnabled,
        onChange: (value) => context.commitSettings({ transparentTextShadowEnabled: value }, { structural: true }),
      }),
    );
    wrap.appendChild(
      switchRow({
        title: t('textSelectionTitle'),
        subtitle: t('textSelectionSubtitle'),
        checked: settings.textSelectionEnabled,
        onChange: (value) => context.commitSettings({ textSelectionEnabled: value }, { structural: true }),
      }),
    );
    wrap.appendChild(
      switchRow({
        title: t('readingAnimationTitle'),
        subtitle: t('readingAnimationSubtitle'),
        checked: settings.readingAnimationEnabled,
        onChange: (value) => context.commitSettings({ readingAnimationEnabled: value }),
      }),
    );
    wrap.appendChild(
      switchRow({
        title: t('punctuationLineBreaksTitle'),
        subtitle: t('punctuationLineBreaksSubtitle'),
        checked: settings.preferPunctuationLineBreaks,
        onChange: (value) => context.commitSettings({ preferPunctuationLineBreaks: value }, { structural: true }),
      }),
    );
    wrap.appendChild(
      switchRow({
        title: t('autoPageTitle'),
        subtitle: t('autoPageSubtitle'),
        checked: settings.autoPageEnabled,
        onChange: (value) => context.commitSettings({ autoPageEnabled: value }, { structural: true }),
      }),
    );

    wrap.appendChild(h('div', 'settings-label', t('autoPageGranularityLabel')));
    wrap.appendChild(spacer(8));
    wrap.appendChild(
      segmented({
        value: settings.autoPageGranularity,
        options: [
          { value: 'page', label: t('autoPageGranularityPage') },
          { value: 'line', label: t('autoPageGranularityLine') },
        ],
        onChange: (value) => context.commitSettings({ autoPageGranularity: value }, { structural: true }),
      }),
    );
    wrap.appendChild(spacer(12));
    wrap.appendChild(
      sliderRow({
        label: t('autoPageIntervalLabel'),
        value: settings.autoPageIntervalSeconds,
        min: 1,
        max: 60,
        divisions: 59,
        format: (value) => t('autoPageIntervalValue', { seconds: Math.round(value) }),
        onChange: (value) => context.commitSettings({ autoPageIntervalSeconds: Math.round(value) }),
      }),
    );
    wrap.appendChild(spacer(12));
    wrap.appendChild(
      sliderRow({
        label: t('pageOverlapLabel'),
        value: settings.pageOverlapLineCount,
        min: 0,
        max: 5,
        divisions: 5,
        format: (value) => t('pageOverlapValue', { count: Math.round(value) }),
        onChange: (value) => context.commitSettings({ pageOverlapLineCount: Math.round(value) }, { structural: true }),
      }),
    );

    wrap.appendChild(spacer(12));
    wrap.appendChild(h('div', 'settings-label', t('languageTitle')));
    wrap.appendChild(spacer(8));
    wrap.appendChild(
      segmented({
        value: settings.languageMode,
        options: [
          { value: 'system', label: t('languageSystem') },
          { value: 'simplifiedChinese', label: t('languageZhHans') },
          { value: 'english', label: t('languageEnglish') },
        ],
        onChange: (value) => context.commitSettings({ languageMode: value }, { structural: true }),
      }),
    );

    wrap.appendChild(spacer(12));
    wrap.appendChild(h('div', 'settings-label', t('fontTitle')));
    wrap.appendChild(spacer(8));
    wrap.appendChild(
      segmented({
        value: settings.fontFamilyPreset,
        options: [
          { value: 'system', label: t('fontDefault') },
          { value: 'serif', label: t('fontSerif') },
          { value: 'monospace', label: t('fontMonospace') },
          { value: 'custom', label: t('fontCustom') },
        ],
        onChange: (value) => {
          if (value === 'custom') {
            context.pickCustomFont();
            return;
          }
          if (settings.fontFamilyPreset === 'custom' && value === 'system') {
            context.clearCustomFont();
            return;
          }
          context.commitSettings({ fontFamilyPreset: value }, { structural: true });
        },
      }),
    );

    wrap.appendChild(spacer(12));
    wrap.appendChild(h('div', 'settings-label', t('fontColorTitle')));
    wrap.appendChild(spacer(8));
    wrap.appendChild(
      segmented({
        value: settings.textColorMode,
        options: [
          { value: 'adaptive', label: t('fontColorAuto') },
          { value: 'custom', label: t('fontColorCustom') },
        ],
        onChange: (value) => {
          if (value === 'custom' && settings.customTextColorValue === 0xfff4f4f0) {
            context.commitSettings(
              {
                textColorMode: value,
                customTextColorValue: context.getAdaptiveColorValue(),
              },
              { structural: true },
            );
            return;
          }
          context.commitSettings({ textColorMode: value }, { structural: true });
        },
      }),
    );
    wrap.appendChild(
      h(
        'div',
        'hint-text',
        settings.textColorMode === 'custom' ? t('fontColorCustomHint') : t('fontColorAutoHint'),
      ),
    );

    wrap.appendChild(spacer(12));
    wrap.appendChild(buildPreviewCard());
    wrap.appendChild(spacer(12));

    if (settings.textColorMode === 'adaptive') {
      wrap.appendChild(
        sliderRow({
          label: t('fontColorLightnessLabel'),
          value: settings.textBrightnessFactor,
          min: 0.35,
          max: 1,
          divisions: 13,
          format: (value) => `${Math.round(value * 100)}%`,
          onChange: (value) => context.commitSettings({ textBrightnessFactor: value }),
        }),
      );
    } else {
      wrap.appendChild(h('div', 'settings-label', t('fontColorPresetsLabel')));
      wrap.appendChild(spacer(8));
      wrap.appendChild(buildColorPresets());
      wrap.appendChild(spacer(12));
      const hsl = colorToHsl(settings.customTextColorValue);
      wrap.appendChild(
        sliderRow({
          label: t('fontColorHueLabel'),
          value: hsl.h,
          min: 0,
          max: 360,
          divisions: 72,
          format: (value) => `${Math.round(value)}°`,
          onChange: (value) =>
            context.commitSettings({
              customTextColorValue: hslToColorValue(Number(value), hsl.s, hsl.l),
            }),
        }),
      );
      wrap.appendChild(spacer(12));
      wrap.appendChild(
        sliderRow({
          label: t('fontColorSaturationLabel'),
          value: hsl.s,
          min: 0,
          max: 1,
          divisions: 20,
          format: (value) => `${Math.round(value * 100)}%`,
          onChange: (value) =>
            context.commitSettings({
              customTextColorValue: hslToColorValue(hsl.h, Number(value), hsl.l),
            }),
        }),
      );
      wrap.appendChild(spacer(12));
      wrap.appendChild(
        sliderRow({
          label: t('fontColorLightnessLabel'),
          value: hsl.l,
          min: 0,
          max: 1,
          divisions: 20,
          format: (value) => `${Math.round(value * 100)}%`,
          onChange: (value) =>
            context.commitSettings({
              customTextColorValue: hslToColorValue(hsl.h, hsl.s, Number(value)),
            }),
        }),
      );
    }

    wrap.appendChild(spacer(12));
    wrap.appendChild(
      sliderRow({
        label: t('fontScaleLabel'),
        value: settings.fontScale,
        min: 0.5,
        max: 1.4,
        divisions: 18,
        format: (value) => `${Math.round(value * 100)}%`,
        onChange: (value) => context.commitSettings({ fontScale: value }),
      }),
    );
    wrap.appendChild(spacer(12));
    wrap.appendChild(
      sliderRow({
        label: t('lineSpacingLabel'),
        value: settings.lineSpacing,
        min: 1.2,
        max: 2,
        divisions: 8,
        format: (value) => `${Number(value).toFixed(2)}x`,
        onChange: (value) => context.commitSettings({ lineSpacing: value }),
      }),
    );
    wrap.appendChild(spacer(12));
    wrap.appendChild(
      sliderRow({
        label: t('readingWidthLabel'),
        value: settings.readingWidthFactor,
        min: 0.55,
        max: 1,
        divisions: 9,
        format: (value) => `${Math.round(value * 100)}%`,
        onChange: (value) => context.commitSettings({ readingWidthFactor: value }),
      }),
    );
    wrap.appendChild(spacer(12));
    wrap.appendChild(
      sliderRow({
        label: t('windowOpacityLabel'),
        value: settings.windowOpacity,
        min: 0,
        max: 1,
        divisions: 20,
        disabled: settings.transparentModeEnabled,
        format: (value) =>
          settings.transparentModeEnabled
            ? t('transparentModeOverridesOpacity')
            : `${Math.round(value * 100)}%`,
        onChange: (value) => context.commitSettings({ windowOpacity: value }),
      }),
    );

    return wrap;
  }

  function colorToHsl(value) {
    const r = (value >> 16) & 0xff;
    const g = (value >> 8) & 0xff;
    const b = value & 0xff;
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
    return { h: h * 360, s, l };
  }

  function hslToColorValue(h, s, l) {
    const hue = (((h % 360) + 360) % 360) / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (t2) => {
      let value = t2;
      if (value < 0) value += 1;
      if (value > 1) value -= 1;
      if (value < 1 / 6) return p + (q - p) * 6 * value;
      if (value < 1 / 2) return q;
      if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
      return p;
    };
    const r = Math.round(channel(hue + 1 / 3) * 255);
    const g = Math.round(channel(hue) * 255);
    const b = Math.round(channel(hue - 1 / 3) * 255);
    return (0xff000000 | (r << 16) | (g << 8) | b) >>> 0;
  }

  function buildPreviewCard() {
    const settings = context.getSettings();
    const presentation = context.getPresentation();
    const card = h('div', 'preview-card');
    const head = h('div', 'preview-head');
    head.appendChild(h('span', '', t('fontColorPreviewLabel')));
    head.appendChild(h('span', '', `#${(settings.customTextColorValue & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`));
    card.appendChild(head);

    const blocks = h('div', 'preview-blocks');
    const left = h('div', 'preview-block');
    left.style.background = '#F4F1E8';
    const right = h('div', 'preview-block');
    right.style.background = '#111318';
    for (const block of [left, right]) {
      const span = h('span', '', t('fontColorPreviewSample'));
      span.style.color = presentation.text;
      span.style.textShadow = presentation.textShadow;
      block.appendChild(span);
      blocks.appendChild(block);
    }
    card.appendChild(blocks);
    return card;
  }

  function buildColorPresets() {
    const settings = context.getSettings();
    const wrap = h('div', 'color-presets');
    for (const hex of context.textColorPresets) {
      const numeric = Number.parseInt(hex.replace('#', ''), 16);
      const selected = (settings.customTextColorValue & 0xffffff) === numeric;
      const button = h('button', `color-preset${selected ? ' selected' : ''}`);
      button.type = 'button';
      const dot = h('i');
      dot.style.background = hex;
      button.appendChild(dot);
      button.addEventListener('click', () => context.setTextColorFromPreset(hex));
      wrap.appendChild(button);
    }
    return wrap;
  }

  function buildKeyboardSection() {
    const wrap = h('div');
    wrap.appendChild(sectionTitle(t('sectionKeyboardControls')));
    for (const action of SHORTCUT_ACTIONS) {
      wrap.appendChild(shortcutRecorder(action));
    }
    wrap.appendChild(
      filledButton({
        label: t('bossKeyHideNow'),
        iconName: 'visibility_off_outlined',
        onClick: () => {
          context.toggleBossKey();
          context.closePanel();
        },
      }),
    );
    return wrap;
  }

  function buildAboutSection() {
    const wrap = h('div');
    wrap.appendChild(sectionTitle(t('sectionAboutApp')));
    const card = h('div', 'm3-card');
    card.appendChild(h('div', 'about-label', t('appVersionLabel')));
    const version = h('div', 'about-version', context.getVersion());
    card.appendChild(version);
    const authorLabel = context.getLanguage() === 'zh' ? '作者' : 'Author';
    const author = h('div', 'about-author', `${authorLabel}：MapleLeaf`);
    card.appendChild(author);
    card.appendChild(h('div', 'about-title', t('reportBugTitle')));
    card.appendChild(h('div', 'about-subtitle', t('reportBugSubtitle')));

    const actions = h('div', 'about-actions');
    const checkButton = outlinedButton({
      label: t('checkLatestVersionLabel'),
      iconName: 'system_update_alt_outlined',
      onClick: () => context.checkLatestVersion(checkButton),
    });
    actions.appendChild(checkButton);
    actions.appendChild(
      filledButton({
        label: t('reportBugAction'),
        iconName: 'bug_report_outlined',
        onClick: () => context.openIssues(),
      }),
    );
    card.appendChild(actions);
    wrap.appendChild(card);
    return wrap;
  }

  // -------------------------------------------------------------------------
  // Assemble
  // -------------------------------------------------------------------------

  function render(preserveScroll) {
    if (!container) return;
    const scrollTop = scrollElement ? scrollElement.scrollTop : 0;
    const settings = context.getSettings();
    container.textContent = '';
    dynamic = {};

    // Header.
    const header = h('div', 'panel-header');
    header.appendChild(
      h('h2', 'panel-title', t('controlPanelTitle', { appName: appName(settings) })),
    );
    header.appendChild(
      iconButton({
        iconName: 'close',
        title: 'Close',
        onClick: () => context.closePanel(),
      }),
    );
    container.appendChild(header);

    const subtitle = h(
      'div',
      'panel-subtitle',
      context.getCurrentDisplayName() || t('panelCurrentBookFallback'),
    );
    container.appendChild(subtitle);
    dynamic.subtitle = subtitle;
    container.appendChild(spacer(16));

    container.appendChild(
      filledButton({
        label: t('importEbook'),
        iconName: 'upload_file',
        block: true,
        onClick: () => {
          context.importFromDialog().then(() => render(true));
        },
      }),
    );
    container.appendChild(spacer(16));
    container.appendChild(divider());
    container.appendChild(spacer(16));

    // Scrollable sections.
    const scroll = h('div', 'panel-scroll');
    scroll.appendChild(buildBookshelf());
    scroll.appendChild(spacer(20));
    scroll.appendChild(sectionTitle(t('sectionReadingPosition')));
    scroll.appendChild(buildPositionCard());
    scroll.appendChild(spacer(20));
    scroll.appendChild(sectionTitle(t('sectionReadingSettings')));
    scroll.appendChild(buildSettingsSection());
    scroll.appendChild(spacer(20));
    scroll.appendChild(buildKeyboardSection());
    scroll.appendChild(spacer(20));
    scroll.appendChild(buildAboutSection());
    container.appendChild(scroll);
    scrollElement = scroll;

    container.appendChild(spacer(16));
    container.appendChild(divider());
    container.appendChild(spacer(16));
    const footer = h('div', 'panel-footer');
    footer.appendChild(
      outlinedButton({
        label: t('quitReader'),
        iconName: 'close',
        block: true,
        onClick: () => context.quit(),
      }),
    );
    container.appendChild(footer);

    if (preserveScroll) scroll.scrollTop = scrollTop;

    if (!escapeListener) {
      escapeListener = (event) => {
        if (event.key === 'Escape' && !recording) {
          event.preventDefault();
          context.closePanel();
        }
      };
      window.addEventListener('keydown', escapeListener, true);
    }
  }

  function refreshDynamic() {
    if (!container || !dynamic.position) return;
    const stats = context.getStats();
    dynamic.position.title.textContent = t('currentProgressSummary', { percent: stats.progressPercent });
    dynamic.position.lineSummary.textContent = t('currentLineSummary', {
      current: stats.currentLineNumber,
      total: stats.totalLineCount,
    });
    dynamic.position.progressFill.style.width = `${stats.progressPercent}%`;
    const values = [
      `${stats.currentLineNumber}/${stats.totalLineCount}`,
      `${stats.currentPageNumber}/${stats.totalPageCount}`,
      `${stats.progressPercent}%`,
    ];
    dynamic.position.statValues.forEach((node, index) => {
      node.textContent = values[index];
    });
    if (dynamic.subtitle) {
      dynamic.subtitle.textContent =
        context.getCurrentDisplayName() || t('panelCurrentBookFallback');
    }
  }

  window.ControlPanel = {
    mount(element, ctx) {
      container = element;
      context = ctx;
      scrollElement = null;
      render(false);
    },
    unmount() {
      stopRecording();
      if (escapeListener) {
        window.removeEventListener('keydown', escapeListener, true);
        escapeListener = null;
      }
      if (container) container.textContent = '';
      container = null;
      context = null;
      scrollElement = null;
      dynamic = {};
    },
    update({ structural, context: nextContext }) {
      if (!container) return;
      context = nextContext || context;
      if (structural) render(true);
      else refreshDynamic();
    },
    isRecording: () => Boolean(recording),
  };
})();
