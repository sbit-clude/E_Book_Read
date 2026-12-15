'use strict';

/**
 * Reading surface: text layout, navigation, gestures.
 *
 * The layout maths and navigation semantics are ports of
 * lib/src/reader_app.dart, reader_controller.dart, reader_text_wrapper.dart and
 * reader_layout_metrics.dart so the reading experience stays identical.
 */

(function () {
  const api = window.readerApi;

  const BASE_FONT_SIZE = 20;
  const HORIZONTAL_PADDING = 6;
  const MULTI_LINE_VERTICAL_PADDING = 0;
  const ONE_LINE_VERTICAL_PADDING = 6;
  const MIN_TEXT_COLUMN_WIDTH = 120;
  const LOCATOR_HIGHLIGHT_DURATION = 1500;
  const FOREGROUND_DEBOUNCE_MS = 250;
  const BOSS_KEY_DEBOUNCE_MS = 250;
  const WHEEL_STEP_PIXELS = 56;

  // Embedded image marker written by the importers: \u0001IMG:name|w|h\u0001
  const IMAGE_MARKER = /^\u0001IMG:([^|\u0001]+)\|(\d+)\|(\d+)\u0001$/;

  const SYSTEM_FONT_STACK =
    '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif';
  const SERIF_FALLBACKS =
    '"Songti SC", "STSong", "Times New Roman", "Noto Serif CJK SC", serif';
  const MONOSPACE_FALLBACKS = '"SF Mono", Menlo, Consolas, "Courier New", monospace';

  const TEXT_COLOR_PRESETS = [
    '#F4F4F0',
    '#FFFFFF',
    '#111111',
    '#D97706',
    '#B91C1C',
    '#047857',
    '#0F766E',
    '#1D4ED8',
  ];

  const state = {
    settings: null,
    bookshelf: [],
    lines: [''],
    currentBookPath: null,
    currentDisplayName: '',
    readLineIndex: 0,
    pageLineCount: 8,
    visualPageLineCount: 8,
    oneLineSegmentIndex: 0,
    multiLineSegmentIndex: 0,
    cachedOneLineSegments: [],
    cachedMultiLineSourceSegments: [],
    lastOneLineSourceIndex: null,
    lastMultiLineSourceIndex: null,
    jumpToTailOnNextOneLineSource: false,
    jumpToTailOnNextMultiLineSource: false,
    transitionDirection: 'idle',
    transitionToken: 0,
    dragTargetActive: false,
    bossKeyHidden: false,
    panelOpen: false,
    version: '1.0.0',
    buildNumber: '1',
    assetsDirectory: null,
    lineInfoCache: new Map(),
    overlayAsset: null,
    overlayOpenedAt: 0,
    pointerDownOnImage: false,
    tokens: null,
    workArea: null,
    staleBooks: new Set(),
    language: 'en',
    systemLocale: 'en',
    t: null,
    bossKeyRegistered: false,
    lastForegroundRecoveryAt: 0,
    locatorTimer: null,
    autoPageTimer: null,
    autoPageActive: false,
    autoPageInterval: 0,
    searchQuery: '',
    searchAnchorLineIndex: null,
    customFontFamily: null,
    progressTimer: null,
    wheelQueue: Promise.resolve(),
    bootstrapped: false,
  };

  const dom = {};
  const measure = { canvas: document.createElement('canvas'), cache: new Map() };
  const measureContext = measure.canvas.getContext('2d');

  // -------------------------------------------------------------------------
  // Colour helpers
  // -------------------------------------------------------------------------

  function argbToRgb(value) {
    return {
      r: (value >> 16) & 0xff,
      g: (value >> 8) & 0xff,
      b: value & 0xff,
    };
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const lightness = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l: lightness };
    const delta = max - min;
    const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    let hue;
    if (max === rn) hue = ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) hue = ((bn - rn) / delta + 2) / 6;
    else hue = ((rn - gn) / delta + 4) / 6;
    return { h: hue, s: saturation, l: lightness };
  }

  function hslToRgb(h, s, l) {
    if (s === 0) {
      const v = Math.round(l * 255);
      return { r: v, g: v, b: v };
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hueToChannel = (t) => {
      let value = t;
      if (value < 0) value += 1;
      if (value > 1) value -= 1;
      if (value < 1 / 6) return p + (q - p) * 6 * value;
      if (value < 1 / 2) return q;
      if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
      return p;
    };
    return {
      r: Math.round(hueToChannel(h + 1 / 3) * 255),
      g: Math.round(hueToChannel(h) * 255),
      b: Math.round(hueToChannel(h - 1 / 3) * 255),
    };
  }

  function applyTextBrightness(color, factor) {
    const { r, g, b } = typeof color === 'number' ? argbToRgb(color) : color;
    const hsl = rgbToHsl(r, g, b);
    const lightness = Math.min(1, Math.max(0, hsl.l * factor));
    return hslToRgb(hsl.h, hsl.s, lightness);
  }

  function rgba({ r, g, b }, alpha) {
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function computeLuminance({ r, g, b }) {
    const channel = (value) => {
      const v = value / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  }

  const DARK_TEXT = { r: 0x11, g: 0x11, b: 0x11 };
  const LIGHT_TEXT = { r: 0xf4, g: 0xf4, b: 0xf0 };

  function usesLightReaderBackground(settings) {
    return (
      settings.readerBackground === 'white' ||
      (settings.readerBackground === 'automatic' && settings.windowOpacity < 0.78)
    );
  }

  function deriveAccent(textColor) {
    const darkBackdrop = computeLuminance(textColor) > 0.45;
    const hsl = rgbToHsl(textColor.r, textColor.g, textColor.b);
    const hue = hsl.s < 0.08 ? (darkBackdrop ? 38 / 360 : 28 / 360) : hsl.h;
    const accentRgb = hslToRgb(hue, 0.55, darkBackdrop ? 0.76 : 0.34);
    return {
      accent: rgba(accentRgb, 1),
      accentRgb,
      muted: rgba(textColor, 0.62),
      darkBackdrop,
    };
  }

  function resolvePresentation(settings) {
    const customTextColor = argbToRgb(settings.customTextColorValue);

    if (settings.transparentModeEnabled) {
      const automaticTextColor = applyTextBrightness(
        LIGHT_TEXT,
        settings.textBrightnessFactor,
      );
      const textColor =
        settings.textColorMode === 'custom' ? customTextColor : automaticTextColor;
      const haloIsDark = computeLuminance(textColor) > 0.45;
      const halo = haloIsDark ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
      const shadows = settings.transparentTextShadowEnabled
        ? [
            `-1px 0 1.2px ${rgba(halo, haloIsDark ? 0.72 : 0.62)}`,
            `1px 0 1.2px ${rgba(halo, haloIsDark ? 0.72 : 0.62)}`,
            `0 -1px 1.2px ${rgba(halo, haloIsDark ? 0.72 : 0.62)}`,
            `0 1px 1.2px ${rgba(halo, haloIsDark ? 0.72 : 0.62)}`,
            `0 2px 12px ${rgba(halo, haloIsDark ? 0.42 : 0.34)}`,
          ].join(', ')
        : 'none';
      const derived = deriveAccent(textColor);
      return {
        background: 'transparent',
        text: rgba(textColor, 1),
        dragIndicator: rgba(halo, haloIsDark ? 0.78 : 0.68),
        textShadow: shadows,
        ...derived,
      };
    }

    const lightBackground = usesLightReaderBackground(settings);
    const automaticTextColor = applyTextBrightness(
      lightBackground ? DARK_TEXT : LIGHT_TEXT,
      settings.textBrightnessFactor,
    );
    const textColor =
      settings.textColorMode === 'custom' ? customTextColor : automaticTextColor;
    const baseBackground =
      lightBackground && settings.readerBackground === 'white'
        ? { r: 255, g: 255, b: 255 }
        : lightBackground
          ? { r: 0xf2, g: 0xf0, b: 0xe8 }
          : { r: 0, g: 0, b: 0 };
    const derived = deriveAccent(textColor);

    return {
      background: rgba(baseBackground, settings.windowOpacity),
      text: rgba(textColor, 1),
      dragIndicator: lightBackground
        ? 'rgba(0, 0, 0, 0.55)'
        : 'rgba(255, 255, 255, 0.6)',
      textShadow: 'none',
      ...derived,
    };
  }

  function effectiveAdaptiveTextColorValue(settings) {
    const base = settings.transparentModeEnabled
      ? LIGHT_TEXT
      : usesLightReaderBackground(settings)
        ? DARK_TEXT
        : LIGHT_TEXT;
    const adjusted = applyTextBrightness(base, settings.textBrightnessFactor);
    return (0xff000000 | (adjusted.r << 16) | (adjusted.g << 8) | adjusted.b) >>> 0;
  }

  // -------------------------------------------------------------------------
  // Typography
  // -------------------------------------------------------------------------

  function fontFamilyStack(settings) {
    switch (settings.fontFamilyPreset) {
      case 'serif':
        return `${SYSTEM_FONT_STACK}, ${SERIF_FALLBACKS}`;
      case 'monospace':
        return `${SYSTEM_FONT_STACK}, ${MONOSPACE_FALLBACKS}`;
      case 'custom':
        return state.customFontFamily
          ? `"${state.customFontFamily}", ${SYSTEM_FONT_STACK}`
          : SYSTEM_FONT_STACK;
      default:
        return SYSTEM_FONT_STACK;
    }
  }

  function textStyleFor(settings) {
    const fontSize = BASE_FONT_SIZE * settings.fontScale;
    return {
      fontSize,
      lineHeight: fontSize * settings.lineSpacing,
      family: fontFamilyStack(settings),
      weight: 400,
      key: `${fontSize}|${settings.lineSpacing}|${fontFamilyStack(settings)}|400`,
    };
  }

  function measureWidth(text, style) {
    if (!text) return 0;
    const cacheKey = `${style.key}|${text}`;
    const cached = measure.cache.get(cacheKey);
    if (cached !== undefined) return cached;
    measureContext.font = `${style.weight || 400} ${style.fontSize}px ${style.family}`;
    if ('letterSpacing' in measureContext) measureContext.letterSpacing = '0.2px';
    const width = measureContext.measureText(text).width;
    if (measure.cache.size > 4000) measure.cache.clear();
    measure.cache.set(cacheKey, width);
    return width;
  }

  const NO_LINE_START = new Set([
    0x300d, 0x300f, 0x201d, 0x2019, 0xff09, 0x300b, 0x3009, 0x3011, 0x3015, 0xff3d,
    0xff5d, 0x3001, 0x3002, 0xff0c, 0xff01, 0xff1f, 0xff1a, 0xff1b, 0x2026, 0x0029,
    0x005d, 0x007d, 0x002c, 0x002e, 0x0021, 0x003f, 0x003a, 0x003b,
  ]);

  const NO_LINE_END = new Set([
    0x300c, 0x300e, 0x201c, 0x2018, 0xff08, 0x300a, 0x3008, 0x3010, 0x3014, 0xff3b,
    0xff5b, 0x0028, 0x005b, 0x007b,
  ]);

  const PUNCTUATION = new Set([
    0x300d, 0x300f, 0x201d, 0x300b, 0x3011, 0x20, 0x09, 0x3000, 0x3001, 0x3002,
    0xff0c, 0xff01, 0xff1f, 0xff1a, 0xff1b, 0x2014, 0x2026, 0xff09, 0x002c, 0x002e,
    0x003a, 0x003b, 0x003f, 0x0021, 0x0029,
  ]);

  const graphemeSegmenter =
    typeof Intl !== 'undefined' && Intl.Segmenter
      ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
      : null;

  function graphemeBoundaries(text) {
    const boundaries = [0];
    if (graphemeSegmenter) {
      for (const segment of graphemeSegmenter.segment(text)) {
        boundaries.push(boundaries[boundaries.length - 1] + segment.segment.length);
      }
      return boundaries;
    }
    for (const character of Array.from(text)) {
      boundaries.push(boundaries[boundaries.length - 1] + character.length);
    }
    return boundaries;
  }

  function preferredBreak(text, boundaries, start, best) {
    const isLegal = (end) =>
      !NO_LINE_START.has(text.codePointAt(boundaries[end])) &&
      !NO_LINE_END.has(text.codePointAt(boundaries[end] - 1));

    for (let end = best; end > start && best - end <= 16; end -= 1) {
      if (
        PUNCTUATION.has(text.codePointAt(boundaries[end] - 1)) &&
        isLegal(end)
      ) {
        return end;
      }
    }
    for (let end = best; end > start && best - end <= 16; end -= 1) {
      if (isLegal(end)) return end;
    }
    return best;
  }

  const wrapCache = new Map();

  function wrapIntoSingleVisualLines(text, maxWidth, style, preferPunctuation) {
    if (!text || maxWidth <= 0) return [text];
    const cacheKey = `${style.key}|${maxWidth}|${preferPunctuation}|${text}`;
    const cached = wrapCache.get(cacheKey);
    if (cached) {
      wrapCache.delete(cacheKey);
      wrapCache.set(cacheKey, cached);
      return cached;
    }

    const boundaries = graphemeBoundaries(text);
    const count = boundaries.length - 1;
    const segments = [];
    let start = 0;

    while (start < count) {
      const fits = (end) =>
        measureWidth(text.slice(boundaries[start], boundaries[end]), style) <= maxWidth;

      let best = start + 1;
      let high = Math.min(count, start + 2);
      while (fits(high)) {
        best = high;
        if (high === count) break;
        high = Math.min(count, start + (high - start) * 2);
      }
      let low = best + 1;
      high -= 1;
      while (low <= high) {
        const middle = (low + high) >> 1;
        if (fits(middle)) {
          best = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      if (preferPunctuation && best < count) {
        best = preferredBreak(text, boundaries, start, best);
      }
      segments.push(text.slice(boundaries[start], boundaries[best]));
      start = best;
    }

    const result = segments.length ? segments : [''];
    if (wrapCache.size >= 64) wrapCache.delete(wrapCache.keys().next().value);
    wrapCache.set(cacheKey, result);
    return result;
  }

  // -------------------------------------------------------------------------
  // Line / page model
  // -------------------------------------------------------------------------

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clampLineIndex(value) {
    const maxStart = Math.max(0, state.lines.length - 1);
    return clamp(value, 0, maxStart);
  }

  function currentLineIndex() {
    return clampLineIndex(state.readLineIndex);
  }

  function totalLineCount() {
    return state.lines.length;
  }

  function visibleLineCount() {
    return state.settings.oneLineMode ? 1 : state.pageLineCount;
  }

  function currentLineNumber() {
    return currentLineIndex() + 1;
  }

  function currentPageNumber() {
    return Math.floor(currentLineIndex() / visibleLineCount()) + 1;
  }

  function totalPageCount() {
    return Math.max(1, Math.floor((totalLineCount() - 1) / visibleLineCount()) + 1);
  }

  function currentProgressPercent() {
    if (totalLineCount() <= 1) return 100;
    return Math.round((currentLineIndex() / (totalLineCount() - 1)) * 100);
  }

  function lineAt(index) {
    if (!state.lines.length) return '';
    return state.lines[clampLineIndex(index)];
  }

  function pageStepCount() {
    const displayed = state.settings.oneLineMode
      ? 1
      : Math.max(1, state.visualPageLineCount || state.pageLineCount);
    return Math.max(1, displayed - state.settings.pageOverlapLineCount);
  }

  function splitLines(content, language) {
    const lines = content
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => line.replace(/\s+$/u, ''));
    if (!lines.length || lines.every((line) => line.trim() === '')) {
      return [translate('emptyText')];
    }
    return lines;
  }

  function preferredOneLineEntryIndex() {
    const currentIndex = clampLineIndex(state.readLineIndex);
    const windowEnd = Math.min(currentIndex + visibleLineCount(), state.lines.length);
    for (let index = currentIndex; index < windowEnd; index += 1) {
      if (lineHasVisibleText(index)) return index;
    }
    if (lineHasVisibleText(currentIndex)) return currentIndex;
    for (let distance = 1; distance < state.lines.length; distance += 1) {
      const forward = currentIndex + distance;
      if (forward < state.lines.length && lineHasVisibleText(forward)) return forward;
      const backward = currentIndex - distance;
      if (backward >= 0 && lineHasVisibleText(backward)) return backward;
    }
    return currentIndex;
  }

  function lineHasVisibleText(index) {
    if (index < 0 || index >= state.lines.length) return false;
    return state.lines[index].trim() !== '';
  }

  // -------------------------------------------------------------------------
  // Text hierarchy: titles, headings, paragraphs, quotes, images
  // -------------------------------------------------------------------------

  const CJK_CHARACTER = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff]/;

  function isChapterTitle(text) {
    if (text.length > 60) return false;
    if (/[。！？!?]/.test(text)) return false;
    if (/^第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*[章节回卷部篇集]/.test(text)) return true;
    if (/^(序言?|自序|前言|引言|楔子|引子|后记|尾声|番外|目录|附录|编后记|作者简介|内容简介|致谢)\s*$/.test(text)) return true;
    if (/^(序言?|自序|前言|引言|楔子|引子|后记|尾声|番外|目录|附录|编后记|作者简介|内容简介)\s*[：:、.．\-—\s]/.test(text) && text.length <= 24) return true;
    if (/^(chapter|part|book|volume|prologue|epilogue)\b/i.test(text) && text.length <= 72) return true;
    return false;
  }

  function isSectionHeading(text) {
    if (text.length > 44) return false;
    if (/[。！？!?；;]$/.test(text)) return false;
    if (/^\d+(\.\d+){1,3}[\s、.．:：]\s*\S/.test(text)) return true;
    if (/^\d{1,3}[\s、.．:：]\s*\S/.test(text) && !/[，,、]/.test(text)) return true;
    if (/^[一二三四五六七八九十百]+[\s、.．:：]\s*\S/.test(text) && !/[，,、]/.test(text)) return true;
    if (/^[（(][一二三四五六七八九十\d]+[)）]\s*\S/.test(text) && !/[，,、]/.test(text)) return true;
    if (/^[A-Z][A-Z0-9\s\-–—:&'.,]{3,72}$/.test(text) && /[A-Z]{2}/.test(text)) return true;
    return false;
  }

  function classifyLine(raw) {
    const imageMatch = IMAGE_MARKER.exec(raw);
    if (imageMatch) {
      return {
        kind: 'image',
        text: '',
        image: { name: imageMatch[1], width: Number(imageMatch[2]), height: Number(imageMatch[3]) },
      };
    }
    const trimmed = String(raw).trim();
    if (!trimmed) return { kind: 'blank', text: '' };
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      return { kind: level <= 2 ? 'title' : 'heading', level, text: headingMatch[2].trim() };
    }
    if (/^[>＞]/.test(trimmed)) {
      return { kind: 'quote', text: trimmed.replace(/^[>＞]\s?/, '') };
    }
    if (isChapterTitle(trimmed)) return { kind: 'title', level: 1, text: trimmed };
    if (isSectionHeading(trimmed)) return { kind: 'heading', level: 2, text: trimmed };
    return { kind: 'body', text: trimmed };
  }

  function lineInfo(index) {
    const cached = state.lineInfoCache.get(index);
    if (cached) return cached;
    const info = classifyLine(state.lines[index] ?? '');
    state.lineInfoCache.set(index, info);
    return info;
  }

  function displayTextForInfo(info) {
    if (info.kind === 'body') {
      return CJK_CHARACTER.test(info.text) ? `\u3000\u3000${info.text}` : info.text;
    }
    if (info.kind === 'quote') return `\u3000${info.text}`;
    return info.text;
  }

  function kindLayout(kind, metrics, settings, presentation) {
    const base = metrics.style;
    const baseLineHeight = base.lineHeight;
    const oneLine = settings.oneLineMode;
    const fontSize = (factor) => (oneLine ? base.fontSize : base.fontSize * factor);
    const lineHeight = (factor) =>
      oneLine ? baseLineHeight : fontSize(factor) * settings.lineSpacing;
    switch (kind) {
      case 'title':
        return {
          fontSize: fontSize(1.3),
          lineHeight: lineHeight(1.3),
          weight: 700,
          color: presentation.accent,
          italic: false,
          letterSpacing: '0.6px',
          marginTop: oneLine ? 0 : baseLineHeight * 0.75,
          marginBottom: oneLine ? 0 : baseLineHeight * 0.3,
          blankHeight: 0,
        };
      case 'heading':
        return {
          fontSize: fontSize(1.14),
          lineHeight: lineHeight(1.14),
          weight: 600,
          color: presentation.accent,
          italic: false,
          letterSpacing: '0.4px',
          marginTop: oneLine ? 0 : baseLineHeight * 0.55,
          marginBottom: oneLine ? 0 : baseLineHeight * 0.15,
          blankHeight: 0,
        };
      case 'quote':
        return {
          fontSize: fontSize(0.97),
          lineHeight: lineHeight(0.97),
          weight: 400,
          color: presentation.muted,
          italic: true,
          letterSpacing: '0.2px',
          marginTop: oneLine ? 0 : baseLineHeight * 0.2,
          marginBottom: 0,
          blankHeight: 0,
        };
      case 'blank':
        return {
          fontSize: base.fontSize,
          lineHeight: baseLineHeight,
          weight: 400,
          color: presentation.muted,
          italic: false,
          letterSpacing: '0.2px',
          marginTop: 0,
          marginBottom: 0,
          blankHeight: baseLineHeight * 0.4,
        };
      default:
        return {
          fontSize: fontSize(1),
          lineHeight: baseLineHeight,
          weight: 400,
          color: presentation.text,
          italic: false,
          letterSpacing: '0.2px',
          marginTop: oneLine ? 0 : baseLineHeight * 0.22,
          marginBottom: 0,
          blankHeight: 0,
        };
    }
  }

  function wrapForInfo(info, metrics, settings, presentation) {
    if (info.kind === 'image' || info.kind === 'blank') return [''];
    const layout = kindLayout(info.kind, metrics, settings, presentation);
    const style = {
      fontSize: layout.fontSize,
      weight: layout.weight,
      family: metrics.style.family,
      key: `${layout.fontSize}|${layout.weight}|${metrics.style.family}`,
    };
    return wrapIntoSingleVisualLines(
      displayTextForInfo(info),
      metrics.columnWidth,
      style,
      settings.preferPunctuationLineBreaks,
    );
  }

  function buildDisplayItem(info, segmentText, segmentIndex, segmentCount, metrics, settings, presentation) {
    const layout = kindLayout(info.kind, metrics, settings, presentation);
    const isFirst = segmentIndex === 0;
    const isLast = segmentIndex === segmentCount - 1;
    const marginTop = isFirst ? layout.marginTop : 0;
    const marginBottom = isLast ? layout.marginBottom : 0;
    const height =
      info.kind === 'blank' ? layout.blankHeight : layout.lineHeight + marginTop + marginBottom;
    return {
      kind: info.kind,
      text: segmentText,
      fontSize: layout.fontSize,
      lineHeight: layout.lineHeight,
      weight: layout.weight,
      color: layout.color,
      italic: layout.italic,
      letterSpacing: layout.letterSpacing,
      marginTop,
      marginBottom,
      height,
      image: null,
    };
  }

  function buildImageItem(info, metrics, settings) {
    const oneLine = settings.oneLineMode;
    const maxHeight = oneLine
      ? Math.max(12, metrics.availableHeight - 4)
      : Math.max(80, Math.min(metrics.availableHeight * 0.55, 340 * settings.fontScale));
    const naturalWidth = Math.max(1, info.image.width);
    const naturalHeight = Math.max(1, info.image.height);
    let scale = Math.min(metrics.columnWidth / naturalWidth, maxHeight / naturalHeight);
    scale = Math.min(scale, 2);
    const width = Math.max(24, Math.round(naturalWidth * scale));
    const height = Math.max(18, Math.round(naturalHeight * scale));
    const marginTop = oneLine ? 0 : metrics.style.lineHeight * 0.32;
    const marginBottom = oneLine ? 0 : metrics.style.lineHeight * 0.32;
    return {
      kind: 'image',
      text: '',
      fontSize: 0,
      lineHeight: 0,
      weight: 400,
      color: '',
      italic: false,
      letterSpacing: '0',
      marginTop,
      marginBottom,
      height: height + marginTop + marginBottom,
      image: { name: info.image.name, width, height },
    };
  }

  // -------------------------------------------------------------------------
  // Layout + render
  // -------------------------------------------------------------------------

  function computeMetrics() {
    const settings = state.settings;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const border = state.dragTargetActive ? 2 : 0;
    const verticalPadding = settings.oneLineMode
      ? ONE_LINE_VERTICAL_PADDING
      : MULTI_LINE_VERTICAL_PADDING;
    const style = textStyleFor(settings);

    const availableWidth = Math.max(0, width - HORIZONTAL_PADDING * 2 - border * 2);
    const widthFactor = clamp(settings.readingWidthFactor, 0.55, 1.0);
    const columnWidth = clamp(
      availableWidth * widthFactor,
      Math.min(MIN_TEXT_COLUMN_WIDTH, availableWidth),
      availableWidth,
    );

    const availableHeight = Math.max(
      style.lineHeight,
      height - verticalPadding * 2 - border * 2,
    );
    const capacity = settings.oneLineMode
      ? 1
      : Math.max(1, Math.floor(availableHeight / style.lineHeight));

    return { style, columnWidth, capacity, verticalPadding, availableHeight };
  }

  function resolveDisplayedOneLine(metrics, presentation) {
    const settings = state.settings;
    const sourceIndex = currentLineIndex();
    const info = lineInfo(sourceIndex);

    if (info.kind === 'image') {
      state.cachedOneLineSegments = [''];
      state.oneLineSegmentIndex = 0;
      state.lastOneLineSourceIndex = sourceIndex;
      state.jumpToTailOnNextOneLineSource = false;
      return [buildImageItem(info, metrics, settings)];
    }

    const segments = wrapForInfo(info, metrics, settings, presentation);
    state.cachedOneLineSegments = segments;

    let targetIndex = state.oneLineSegmentIndex;
    if (state.lastOneLineSourceIndex !== sourceIndex) {
      targetIndex = state.jumpToTailOnNextOneLineSource ? segments.length - 1 : 0;
      state.jumpToTailOnNextOneLineSource = false;
      state.lastOneLineSourceIndex = sourceIndex;
    }
    state.oneLineSegmentIndex = clamp(
      Math.max(0, targetIndex),
      0,
      Math.max(0, segments.length - 1),
    );
    return [
      buildDisplayItem(
        info,
        segments[state.oneLineSegmentIndex] ?? '',
        state.oneLineSegmentIndex,
        segments.length,
        metrics,
        settings,
        presentation,
      ),
    ];
  }

  function resolveDisplayedMultiLine(metrics, presentation) {
    const settings = state.settings;
    const sourceIndex = currentLineIndex();
    const currentInfo = lineInfo(sourceIndex);
    const currentSourceSegments =
      currentInfo.kind === 'image'
        ? ['']
        : wrapForInfo(currentInfo, metrics, settings, presentation);
    state.cachedMultiLineSourceSegments = currentSourceSegments;

    let targetIndex = state.multiLineSegmentIndex;
    if (state.lastMultiLineSourceIndex !== sourceIndex) {
      targetIndex = state.jumpToTailOnNextMultiLineSource
        ? currentSourceSegments.length - 1
        : 0;
      state.jumpToTailOnNextMultiLineSource = false;
      state.lastMultiLineSourceIndex = sourceIndex;
    }
    state.multiLineSegmentIndex = clamp(
      Math.max(0, targetIndex),
      0,
      Math.max(0, currentSourceSegments.length - 1),
    );

    const displayed = [];
    let heightUsed = 0;
    let lineIndex = sourceIndex;
    let segmentIndex = state.multiLineSegmentIndex;
    outer: while (lineIndex < state.lines.length) {
      const info = lineIndex === sourceIndex ? currentInfo : lineInfo(lineIndex);
      const segments =
        lineIndex === sourceIndex
          ? currentSourceSegments
          : info.kind === 'image'
            ? ['']
            : wrapForInfo(info, metrics, settings, presentation);
      for (let index = segmentIndex; index < segments.length; index += 1) {
        const item =
          info.kind === 'image'
            ? buildImageItem(info, metrics, settings)
            : buildDisplayItem(
                info,
                segments[index],
                index,
                segments.length,
                metrics,
                settings,
                presentation,
              );
        if (displayed.length > 0 && heightUsed + item.height > metrics.availableHeight + 0.5) {
          break outer;
        }
        displayed.push(item);
        heightUsed += item.height;
      }
      lineIndex += 1;
      segmentIndex = 0;
    }
    return displayed.length
      ? displayed
      : [
          buildDisplayItem(
            currentInfo,
            currentSourceSegments[0] ?? '',
            0,
            currentSourceSegments.length,
            metrics,
            settings,
            presentation,
          ),
        ];
  }

  function render() {
    if (!state.settings || !state.bootstrapped) return;

    const settings = state.settings;
    const presentation = resolvePresentation(settings);
    const metrics = computeMetrics();

    if (!settings.oneLineMode && state.pageLineCount !== metrics.capacity) {
      state.pageLineCount = metrics.capacity;
      state.readLineIndex = clampLineIndex(state.readLineIndex);
    }
    if (settings.oneLineMode) {
      state.pageLineCount = metrics.capacity;
    }

    dom.surface.style.backgroundColor = presentation.background;
    dom.surface.style.borderColor = presentation.dragIndicator;

    const displayedItems = settings.oneLineMode
      ? resolveDisplayedOneLine(metrics, presentation)
      : resolveDisplayedMultiLine(metrics, presentation);
    state.visualPageLineCount = settings.oneLineMode ? 1 : displayedItems.length;

    dom.textColumn.style.width = `${metrics.columnWidth}px`;
    dom.text.style.fontSize = `${metrics.style.fontSize}px`;
    dom.text.style.lineHeight = `${metrics.style.lineHeight}px`;
    dom.text.style.fontFamily = metrics.style.family;
    dom.text.style.color = presentation.text;
    dom.text.style.textShadow = presentation.textShadow;
    dom.text.classList.toggle('selectable', Boolean(settings.textSelectionEnabled));

    renderDisplayItems(displayedItems, metrics, presentation);

    applyTransition(metrics.style.lineHeight);
    updateProgressBar(presentation);
    syncResizeHandles();
  }

  function assetUrl(name) {
    if (!state.assetsDirectory || !name) return '';
    const directory = String(state.assetsDirectory).replace(/\\/g, '/').replace(/\/+$/, '');
    const encodedDirectory = encodeURI(directory);
    const prefix = encodedDirectory.startsWith('/') ? 'file://' : 'file:///';
    return `${prefix}${encodedDirectory}/${encodeURIComponent(name)}`;
  }

  function showImageFallback(line, item) {
    const contentHeight = item.height - (item.marginTop || 0) - (item.marginBottom || 0);
    line.textContent = '';
    const placeholder = document.createElement('div');
    placeholder.className = 'rimg-failed';
    placeholder.style.width = `${item.image.width}px`;
    placeholder.style.height = `${contentHeight}px`;
    placeholder.textContent = state.language === 'zh' ? '图片无法显示' : 'Image unavailable';
    line.appendChild(placeholder);
  }

  function renderDisplayItems(items, metrics, presentation) {
    const fragment = document.createDocumentFragment();
    for (const item of items) {
      const line = document.createElement('div');
      line.className = `rline kind-${item.kind}`;
      line.style.marginTop = `${item.marginTop || 0}px`;
      line.style.marginBottom = `${item.marginBottom || 0}px`;

      if (item.kind === 'image') {
        const contentHeight = item.height - (item.marginTop || 0) - (item.marginBottom || 0);
        line.style.height = `${contentHeight}px`;
        const url = assetUrl(item.image.name);
        if (url) {
          const img = document.createElement('img');
          img.className = 'rimg';
          img.draggable = false;
          img.alt = '';
          img.title = state.language === 'zh' ? '点击放大' : 'Click to enlarge';
          img.dataset.asset = item.image.name;
          img.style.width = `${item.image.width}px`;
          img.style.height = `${item.image.height}px`;
          img.addEventListener('error', () => showImageFallback(line, item), { once: true });
          img.src = url;
          line.appendChild(img);
        } else {
          showImageFallback(line, item);
        }
        line.addEventListener('click', (event) => {
          // Normally the window-drag pointerup opens the overlay; this covers
          // the text-selection mode where no drag session is started.
          if (event.defaultPrevented) return;
          if (dragSession) return;
          openImageOverlay(item.image.name);
        });
        line.addEventListener('dblclick', (event) => {
          event.preventDefault();
          event.stopPropagation();
          openImageOverlay(item.image.name);
        });
      } else if (item.kind === 'blank') {
        line.style.height = `${item.height}px`;
      } else {
        line.style.fontSize = `${item.fontSize}px`;
        line.style.lineHeight = `${item.lineHeight}px`;
        line.style.fontWeight = String(item.weight || 400);
        line.style.color = item.color || presentation.text;
        line.style.fontStyle = item.italic ? 'italic' : 'normal';
        line.style.letterSpacing = item.letterSpacing || '0.2px';
        line.style.textShadow = presentation.textShadow;
        line.textContent = item.text;
      }
      fragment.appendChild(line);
    }
    dom.text.replaceChildren(fragment);
  }

  function openImageOverlay(assetName) {
    const url = assetUrl(assetName);
    if (!url) return;
    state.overlayAsset = assetName;
    state.overlayOpenedAt = Date.now();
    dom.overlayImage.src = url;
    dom.overlayCaption.textContent =
      state.language === 'zh' ? '点击任意处或按 Esc 关闭' : 'Click anywhere or press Esc to close';
    dom.imageOverlay.classList.remove('hidden');
    syncResizeHandles();
  }

  function closeImageOverlay() {
    state.overlayAsset = null;
    dom.imageOverlay.classList.add('hidden');
    dom.overlayImage.removeAttribute('src');
    syncResizeHandles();
  }

  function updateProgressBar(presentation) {
    if (!dom.progressFill) return;
    dom.progressFill.style.width = `${currentProgressPercent()}%`;
    dom.progressFill.style.background = presentation.accent;
  }

  function applyTransition(lineHeight) {
    const settings = state.settings;
    if (!settings.readingAnimationEnabled) {
      dom.text.style.transition = 'none';
      dom.text.style.transform = 'none';
      state.transitionDirection = 'idle';
      return;
    }
    if (state.transitionDirection === 'idle') return;

    const distance =
      state.transitionDirection === 'forward' ? lineHeight * 0.22 : -lineHeight * 0.22;
    dom.text.style.transition = 'none';
    dom.text.style.transform = `translateY(${distance}px)`;
    void dom.text.offsetHeight;
    dom.text.style.transition = 'transform 90ms cubic-bezier(0.215, 0.61, 0.355, 1)';
    dom.text.style.transform = 'translateY(0)';
    state.transitionDirection = 'idle';
  }

  function prepareTransition(direction, animate) {
    if (!animate) return;
    state.transitionDirection = direction;
    state.transitionToken += 1;
  }

  // -------------------------------------------------------------------------
  // Navigation
  // -------------------------------------------------------------------------

  function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  function advanceReadingInternal(animate) {
    if (!state.settings.oneLineMode) return advanceMultiLine(animate);
    const segments = state.cachedOneLineSegments;
    const segmentCount = segments.length || 1;
    if (state.oneLineSegmentIndex < segmentCount - 1) {
      prepareTransition('forward', animate);
      state.oneLineSegmentIndex += 1;
      render();
      return true;
    }
    if (currentLineIndex() >= totalLineCount() - 1) return false;
    prepareTransition('forward', animate);
    state.oneLineSegmentIndex = 0;
    moveByLines(1);
    return true;
  }

  function rewindReadingInternal(animate) {
    if (!state.settings.oneLineMode) return rewindMultiLine(animate);
    if (state.oneLineSegmentIndex > 0) {
      prepareTransition('backward', animate);
      state.oneLineSegmentIndex -= 1;
      render();
      return true;
    }
    if (currentLineIndex() === 0) return false;
    prepareTransition('backward', animate);
    state.jumpToTailOnNextOneLineSource = true;
    moveByLines(-1);
    return true;
  }

  function advanceMultiLine(animate) {
    const segments = state.cachedMultiLineSourceSegments;
    const segmentCount = segments.length || 1;
    if (state.multiLineSegmentIndex < segmentCount - 1) {
      prepareTransition('forward', animate);
      state.multiLineSegmentIndex += 1;
      render();
      return true;
    }
    if (currentLineIndex() >= totalLineCount() - 1) return false;
    prepareTransition('forward', animate);
    state.multiLineSegmentIndex = 0;
    moveByLines(1);
    return true;
  }

  function rewindMultiLine(animate) {
    if (state.multiLineSegmentIndex > 0) {
      prepareTransition('backward', animate);
      state.multiLineSegmentIndex -= 1;
      render();
      return true;
    }
    if (currentLineIndex() === 0) return false;
    prepareTransition('backward', animate);
    state.jumpToTailOnNextMultiLineSource = true;
    moveByLines(-1);
    return true;
  }

  function moveByLines(delta) {
    if (!delta) return;
    const nextIndex = clampLineIndex(state.readLineIndex + delta);
    if (nextIndex === state.readLineIndex) return;
    state.readLineIndex = nextIndex;
    onProgressUpdated();
  }

  function onProgressUpdated() {
    render();
    if (state.panelOpen) refreshPanel(false);
    scheduleProgressSave();
  }

  function scheduleProgressSave() {
    if (!state.currentBookPath) return;
    if (state.progressTimer) clearTimeout(state.progressTimer);
    state.progressTimer = setTimeout(() => {
      state.progressTimer = null;
      api
        .saveProgress({ path: state.currentBookPath, lineIndex: state.readLineIndex })
        .then((result) => {
          if (result?.bookshelf) state.bookshelf = result.bookshelf;
        })
        .catch(() => {});
    }, 150);
  }

  async function advanceReadingPage() {
    const stepCount = pageStepCount();
    let animated = false;
    let movedAny = false;
    for (let index = 0; index < stepCount; index += 1) {
      const moved = advanceReadingInternal(!animated);
      if (!moved) break;
      movedAny = true;
      animated = true;
      if (index < stepCount - 1) await nextFrame();
    }
    return movedAny;
  }

  async function rewindReadingPage() {
    const stepCount = pageStepCount();
    let animated = false;
    for (let index = 0; index < stepCount; index += 1) {
      const moved = rewindReadingInternal(!animated);
      if (!moved) break;
      animated = true;
      if (index < stepCount - 1) await nextFrame();
    }
  }

  function handleWheel(delta) {
    if (!delta) return;
    state.wheelQueue = state.wheelQueue.then(async () => {
      const steps = Math.max(1, Math.round(Math.abs(delta) / WHEEL_STEP_PIXELS));
      for (let index = 0; index < steps; index += 1) {
        if (delta > 0) advanceReadingInternal(true);
        else rewindReadingInternal(true);
        await nextFrame();
      }
    });
  }

  function jumpToLineNumber(lineNumber) {
    const normalized = clamp(lineNumber, 1, totalLineCount());
    const target = clampLineIndex(normalized - 1);
    if (target === state.readLineIndex) {
      if (state.panelOpen) refreshPanel(false);
      return;
    }
    state.readLineIndex = target;
    resetSegmentState();
    onProgressUpdated();
  }

  function jumpToPageNumber(pageNumber) {
    const normalized = clamp(pageNumber, 1, totalPageCount());
    const target = clampLineIndex((normalized - 1) * visibleLineCount());
    if (target === state.readLineIndex) return;
    state.readLineIndex = target;
    resetSegmentState();
    onProgressUpdated();
  }

  function jumpToProgressPercent(percent) {
    const normalized = clamp(percent, 0, 100);
    const target =
      totalLineCount() <= 1
        ? 0
        : Math.round((totalLineCount() - 1) * (normalized / 100));
    const clamped = clampLineIndex(target);
    if (clamped === state.readLineIndex) return;
    state.readLineIndex = clamped;
    resetSegmentState();
    onProgressUpdated();
  }

  function resetSegmentState() {
    state.oneLineSegmentIndex = 0;
    state.multiLineSegmentIndex = 0;
  }

  function jumpToSearchMatch(query, { forward, anchorLineIndex = null, includeAnchor = true }) {
    const normalizedQuery = String(query || '').trim().toLowerCase();
    if (!normalizedQuery || !state.lines.length) return null;
    const anchor = clampLineIndex(anchorLineIndex ?? currentLineIndex());
    const count = state.lines.length;
    for (let step = 0; step < count; step += 1) {
      const offset = includeAnchor ? step : step + 1;
      const delta = forward ? offset : -offset;
      const raw = anchor + delta;
      const index = ((raw % count) + count) % count;
      if (state.lines[index].toLowerCase().includes(normalizedQuery)) {
        state.readLineIndex = index;
        resetSegmentState();
        onProgressUpdated();
        return index;
      }
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------

  function translate(key, params) {
    if (!state.t) return key;
    return state.t(key, params);
  }

  function rebuildLanguage() {
    const language = window.I18N.resolveLanguage(
      state.settings.languageMode,
      state.systemLocale,
    );
    state.language = language;
    state.t = window.I18N.createTranslator(language);
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
    dom.dropHintText.textContent = translate('dropPrompt');
  }

  function applyThemeTokens() {
    if (!state.tokens) return;
    const scheme = state.settings.lightSettingsPanel ? state.tokens.light : state.tokens.dark;
    const root = document.documentElement;
    root.dataset.theme = scheme.brightness;
    const kebab = (name) => name.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
    for (const [name, value] of Object.entries(scheme)) {
      if (name === 'brightness') continue;
      root.style.setProperty(`--${kebab(name)}`, value);
    }
  }

  function commitSettings(patch, options) {
    const next = { ...state.settings, ...patch };
    const previousLanguage = state.settings.languageMode;
    if (!state.settings.oneLineMode && next.oneLineMode) {
      state.readLineIndex = preferredOneLineEntryIndex();
    }
    state.settings = next;
    rebuildLanguage();
    if (next.languageMode !== previousLanguage && !state.currentBookPath) {
      // The reference app re-splits its demo content when the UI language changes.
      state.lines = splitLines(translate('demoContent'), next.languageMode);
      state.lineInfoCache.clear();
      state.currentDisplayName = translate('demoTitle');
      state.readLineIndex = clampLineIndex(state.readLineIndex);
      resetSegmentState();
    }
    applyThemeTokens();
    render();
    if (state.panelOpen) refreshPanel(Boolean(options && options.structural));

    api
      .saveSettings(next)
      .then((result) => {
        if (!result) return;
        state.settings = result.settings;
        state.bossKeyRegistered = Boolean(result.bossKeyRegistered);
        applyThemeTokens();
        render();
      })
      .catch(() => {});
  }

  function toggleOneLineMode() {
    commitSettings({ oneLineMode: !state.settings.oneLineMode }, { structural: true });
  }

  // -------------------------------------------------------------------------
  // Toast / locator / drop hint
  // -------------------------------------------------------------------------

  function showMessage(message) {
    if (!message) return;
    dom.toastLayer.textContent = '';
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    dom.toastLayer.appendChild(toast);
    window.setTimeout(() => {
      if (toast.parentElement === dom.toastLayer) dom.toastLayer.removeChild(toast);
    }, 2000);
  }

  function showLocatorHighlight() {
    dom.locator.classList.add('visible');
    if (state.locatorTimer) clearTimeout(state.locatorTimer);
    state.locatorTimer = window.setTimeout(() => {
      dom.locator.classList.remove('visible');
      state.locatorTimer = null;
    }, LOCATOR_HIGHLIGHT_DURATION);
  }

  function recoverForegroundFromActivation() {
    const now = Date.now();
    if (now - state.lastForegroundRecoveryAt < FOREGROUND_DEBOUNCE_MS) return;
    state.lastForegroundRecoveryAt = now;
    if (state.settings?.locatorHighlightEnabled) showLocatorHighlight();
  }

  function setDragTargetActive(value) {
    if (state.dragTargetActive === value) return;
    state.dragTargetActive = value;
    dom.surface.classList.toggle('drag-active', value);
    dom.dropHint.classList.toggle('hidden', !value);
    render();
  }

  // -------------------------------------------------------------------------
  // Books
  // -------------------------------------------------------------------------

  function applyBook(result) {
    if (!result || result.error) {
      if (result?.error) showMessage(translate(result.error));
      return false;
    }
    state.lines = splitLines(result.content, state.settings.languageMode);
    state.lineInfoCache.clear();
    state.currentBookPath = result.bookPath;
    state.currentDisplayName = result.displayName;
    state.assetsDirectory = result.assetsDirectory || null;
    state.readLineIndex = clamp(
      Math.trunc(result.readLineIndex ?? 0),
      0,
      Math.max(0, state.lines.length - 1),
    );
    resetSegmentState();
    state.lastOneLineSourceIndex = null;
    state.lastMultiLineSourceIndex = null;
    state.searchAnchorLineIndex = null;
    if (result.bookshelf) state.bookshelf = result.bookshelf;
    if (result.staleBooks) state.staleBooks = new Set(result.staleBooks);
    render();
    return true;
  }

  function restoreFallbackContent() {
    state.lines = splitLines(translate('demoContent'), state.settings.languageMode);
    state.lineInfoCache.clear();
    state.assetsDirectory = null;
    state.currentBookPath = null;
    state.currentDisplayName = translate('demoTitle');
    state.readLineIndex = 0;
    resetSegmentState();
    render();
  }

  async function openBook(bookPath) {
    const result = await api.openBook(bookPath);
    applyBook(result);
    return !result.error;
  }

  async function importFromDialog() {
    try {
      const result = await api.importDialog();
      if (result.canceled) return null;
      if (result.error) {
        showMessage(translate(result.error));
        return null;
      }
      applyBook(result);
      return result.bookPath;
    } catch {
      showMessage(translate('importFailure'));
      return null;
    }
  }

  async function importFromPaths(paths) {
    if (!paths || !paths.length) {
      showMessage(translate('importNoFiles'));
      return null;
    }
    try {
      const result = await api.openBook(paths[0]);
      if (result.error) {
        showMessage(translate(result.error));
        return null;
      }
      applyBook(result);
      return result.bookPath;
    } catch {
      showMessage(translate('importOpenFailure'));
      return null;
    }
  }

  async function removeBook(bookPath) {
    const result = await api.removeBook(bookPath);
    if (result?.bookshelf) state.bookshelf = result.bookshelf;
    if (state.currentBookPath === bookPath) {
      if (state.bookshelf.length) {
        const restored = await openBook(state.bookshelf[0].path);
        if (!restored) restoreFallbackContent();
      } else {
        restoreFallbackContent();
      }
    }
    refreshPanel(true);
  }

  // -------------------------------------------------------------------------
  // Auto page turn
  // -------------------------------------------------------------------------

  function syncAutoPageTimer() {
    const settings = state.settings;
    const desiredActive = settings.autoPageEnabled;
    const desiredInterval = settings.autoPageIntervalSeconds;
    const unchanged =
      state.autoPageActive === desiredActive &&
      (!desiredActive || state.autoPageInterval === desiredInterval);
    if (unchanged) return;

    if (state.autoPageTimer) clearInterval(state.autoPageTimer);
    state.autoPageTimer = null;
    state.autoPageActive = desiredActive;
    state.autoPageInterval = desiredInterval;
    if (!desiredActive) return;

    state.autoPageTimer = setInterval(() => {
      autoPageTick();
    }, desiredInterval * 1000);
  }

  async function autoPageTick() {
    const settings = state.settings;
    const moved =
      settings.autoPageGranularity === 'line'
        ? advanceReadingInternal(true)
        : await advanceReadingPage();
    if (moved || !state.settings.autoPageEnabled) return;
    commitSettings({ autoPageEnabled: false }, { structural: true });
    showMessage(translate('autoPageReachedEnd'));
  }

  function handleAutoPageShortcut() {
    const next = !state.settings.autoPageEnabled;
    commitSettings({ autoPageEnabled: next }, { structural: true });
    showMessage(translate(next ? 'autoPageOnMessage' : 'autoPageOffMessage'));
  }

  // -------------------------------------------------------------------------
  // Panel glue
  // -------------------------------------------------------------------------

  function panelContext() {
    return {
      t: (key, params) => translate(key, params),
      getSettings: () => state.settings,
      getBookshelf: () => state.bookshelf,
      getCurrentBookPath: () => state.currentBookPath,
      getCurrentDisplayName: () => state.currentDisplayName,
      isStale: (bookPath) => state.staleBooks.has(bookPath),
      getStats: () => ({
        currentLineNumber: currentLineNumber(),
        totalLineCount: totalLineCount(),
        currentPageNumber: currentPageNumber(),
        totalPageCount: totalPageCount(),
        progressPercent: currentProgressPercent(),
      }),
      getVersion: () => `V${state.version}`,
      getLanguage: () => state.language,
      getPresentation: () => resolvePresentation(state.settings),
      getAdaptiveColorValue: () => effectiveAdaptiveTextColorValue(state.settings),
      textColorPresets: TEXT_COLOR_PRESETS,
      commitSettings,
      toggleOneLineMode,
      importFromDialog,
      openBook,
      removeBook,
      jumpToLine: (value) => {
        const parsed = Number.parseInt(value, 10);
        if (!Number.isFinite(parsed)) {
          showMessage(translate('jumpInputInvalid'));
          return;
        }
        if (parsed < 1 || parsed > totalLineCount()) {
          showMessage(translate('jumpLineOutOfRange', { max: totalLineCount() }));
          return;
        }
        jumpToLineNumber(parsed);
      },
      jumpToPage: (value) => {
        const parsed = Number.parseInt(value, 10);
        if (!Number.isFinite(parsed)) {
          showMessage(translate('jumpInputInvalid'));
          return;
        }
        if (parsed < 1 || parsed > totalPageCount()) {
          showMessage(translate('jumpPageOutOfRange', { max: totalPageCount() }));
          return;
        }
        jumpToPageNumber(parsed);
      },
      jumpToPercent: (value) => {
        const parsed = Number.parseInt(value, 10);
        if (!Number.isFinite(parsed)) {
          showMessage(translate('jumpInputInvalid'));
          return;
        }
        if (parsed < 0 || parsed > 100) {
          showMessage(translate('jumpPercentOutOfRange'));
          return;
        }
        jumpToProgressPercent(parsed);
      },
      searchNext: (query) => searchStep(query, true),
      searchPrevious: (query) => searchStep(query, false),
      toggleBossKey,
      pickCustomFont,
      clearCustomFont: () => commitSettings({ fontFamilyPreset: 'system', customFontPath: null, customFontDisplayName: null }, { structural: true }),
      checkLatestVersion,
      openIssues,
      closePanel,
      quit: () => api.closeWindow(),
      showMessage,
      setTextColorFromPreset: (hex) => setTextColorFromHex(hex),
    };
  }

  function searchStep(query, forward) {
    const normalized = String(query || '').trim();
    if (!normalized) {
      showMessage(translate('searchEmptyQuery'));
      return;
    }
    if (state.searchQuery !== normalized) {
      state.searchQuery = normalized;
      state.searchAnchorLineIndex = null;
    }
    const index = jumpToSearchMatch(normalized, {
      forward,
      anchorLineIndex: state.searchAnchorLineIndex,
      includeAnchor: state.searchAnchorLineIndex === null,
    });
    if (index === null) {
      showMessage(translate('searchNotFound'));
      return;
    }
    state.searchAnchorLineIndex = index;
    refreshPanel(false);
  }

  function setTextColorFromHex(hex) {
    const numeric = Number.parseInt(hex.replace('#', ''), 16);
    commitSettings({ customTextColorValue: (0xff000000 | numeric) >>> 0 }, { structural: true });
  }

  async function pickCustomFont() {
    try {
      const result = await api.pickFont();
      if (result.canceled) return;
      const family = await registerCustomFont(result.url);
      if (!family) {
        showMessage(translate('customFontLoadFailure'));
        return;
      }
      state.customFontFamily = family;
      commitSettings(
        {
          fontFamilyPreset: 'custom',
          customFontPath: result.path,
          customFontDisplayName: result.name,
        },
        { structural: true },
      );
    } catch {
      showMessage(translate('customFontPickFailure'));
    }
  }

  async function registerCustomFont(url) {
    try {
      const family = `ReaderCustomFont${Date.now()}`;
      const fontFace = new FontFace(family, `url("${url}")`);
      await fontFace.load();
      document.fonts.add(fontFace);
      return family;
    } catch {
      return null;
    }
  }

  async function checkLatestVersion(button) {
    let spinner = null;
    let originalIcon = null;
    if (button) {
      button.disabled = true;
      originalIcon = button.querySelector('.ic');
      if (originalIcon) {
        spinner = document.createElement('span');
        spinner.className = 'spinner';
        originalIcon.replaceWith(spinner);
      }
    }
    try {
      const result = await api.checkLatestVersion();
      const paths = await api.getPaths();
      if (result.status === 'latest') {
        showMessage(translate('alreadyLatestVersionMessage'));
      } else if (result.status === 'newer') {
        const opened = await api.openExternal(paths.releasesUrl);
        showMessage(
          translate(opened ? 'latestVersionOpenedFallback' : 'latestVersionOpenFailure'),
        );
      } else {
        showMessage(translate('latestVersionCheckFailed'));
      }
    } catch {
      showMessage(translate('latestVersionCheckFailed'));
    } finally {
      if (button) {
        button.disabled = false;
        if (spinner && spinner.parentElement) {
          spinner.replaceWith(window.createIcon('system_update_alt_outlined', 18));
        }
      }
    }
  }

  async function openIssues() {
    try {
      const paths = await api.getPaths();
      const opened = await api.openExternal(paths.issuesUrl);
      if (!opened) showMessage(translate('feedbackOpenFailure'));
    } catch {
      showMessage(translate('feedbackOpenFailure'));
    }
  }

  async function toggleBossKey() {
    const result = await api.toggleBossKey();
    state.bossKeyHidden = Boolean(result?.hidden);
  }

  // -------------------------------------------------------------------------
  // Panel open / close
  // -------------------------------------------------------------------------

  function refreshPanel(structural) {
    if (!state.panelOpen || !window.ControlPanel) return;
    window.ControlPanel.update({
      structural: Boolean(structural),
      context: panelContext(),
    });
  }

  async function openControlPanel() {
    if (state.panelOpen) return;
    state.panelOpen = true;
    const info = await api.openControlPanel();
    dom.panelLayer.classList.remove('hidden');
    dom.panelDialog.style.width = `${Math.max(280, Math.min(420, window.innerWidth - 64))}px`;
    dom.panelDialog.style.height = `${Math.max(220, Math.min(640, window.innerHeight - 64))}px`;
    window.ControlPanel.mount(dom.panelContent, panelContext());
    if (info?.workAreaSize) state.workArea = info.workAreaSize;
  }

  async function closePanel() {
    if (!state.panelOpen) return;
    window.ControlPanel.unmount();
    dom.panelLayer.classList.add('hidden');
    state.panelOpen = false;
    await api.closeControlPanel();
    render();
  }

  // -------------------------------------------------------------------------
  // Window drag / resize
  // -------------------------------------------------------------------------

  let dragSession = null;
  let resizeSession = null;

  function startDrag(event) {
    if (event.button !== 0) return;
    if (state.panelOpen) return;
    if (state.overlayAsset) return;

    // Remember whether the press landed on an inline image. Pointer capture
    // retargets the click/double-click to the surface, so the enlarge action
    // is driven from here (pointerup without movement) instead of from the
    // image's own click handler.
    const pressedImage = event.target.closest ? event.target.closest('img.rimg') : null;
    state.pointerDownOnImage = Boolean(pressedImage);

    if (state.settings.textSelectionEnabled && event.target.closest('#reader-text')) return;
    if (event.target.closest('#panel-layer')) return;

    try {
      dom.surface.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best effort.
    }

    dragSession = {
      pointerId: event.pointerId,
      startX: event.screenX,
      startY: event.screenY,
      origin: null,
      pending: null,
      scheduled: false,
      moved: false,
      pressedImageAsset: pressedImage ? pressedImage.dataset.asset || null : null,
    };
    api.getBounds().then((bounds) => {
      if (dragSession) dragSession.origin = bounds;
    });

    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', endDrag, { once: true });
    window.addEventListener('pointercancel', endDrag, { once: true });
  }

  function onDragMove(event) {
    if (!dragSession || !dragSession.origin) {
      if (dragSession && !dragSession.origin) {
        dragSession.startX = event.screenX;
        dragSession.startY = event.screenY;
      }
      return;
    }
    const dx = event.screenX - dragSession.startX;
    const dy = event.screenY - dragSession.startY;
    if (!dragSession.moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    dragSession.moved = true;
    dragSession.pending = {
      x: dragSession.origin.x + dx,
      y: dragSession.origin.y + dy,
      width: dragSession.origin.width,
      height: dragSession.origin.height,
    };
    if (dragSession.scheduled) return;
    dragSession.scheduled = true;
    requestAnimationFrame(() => {
      if (!dragSession) return;
      dragSession.scheduled = false;
      if (dragSession.pending) {
        const { x, y, width, height } = dragSession.pending;
        api.moveTo({ x, y, width, height }).catch(() => {});
        dragSession.pending = null;
      }
    });
  }

  function endDrag(event) {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointercancel', endDrag);
    let pressedImageAsset = null;
    if (dragSession) {
      try {
        dom.surface.releasePointerCapture(dragSession.pointerId);
      } catch {
        // ignore
      }
      if (
        event &&
        event.type === 'pointerup' &&
        !dragSession.moved &&
        dragSession.pressedImageAsset
      ) {
        pressedImageAsset = dragSession.pressedImageAsset;
      }
    }
    dragSession = null;
    if (pressedImageAsset) {
      openImageOverlay(pressedImageAsset);
    }
  }

  // Edge / corner resizing. The window is a transparent frameless one, so the
  // native resize border is unavailable; these handles drive setBounds().
  function startResize(event, handle) {
    if (event.button !== 0) return;
    if (state.panelOpen || state.overlayAsset) return;
    const edge = handle.dataset.edge;
    if (!edge) return;
    if (state.settings.oneLineMode && edge !== 'left' && edge !== 'right') return;

    event.preventDefault();
    event.stopPropagation();

    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }

    resizeSession = {
      pointerId: event.pointerId,
      handle,
      edge,
      startX: event.screenX,
      startY: event.screenY,
      origin: null,
      pending: null,
      scheduled: false,
    };
    api.getBounds().then((bounds) => {
      if (resizeSession) resizeSession.origin = bounds;
    });

    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', endResize, { once: true });
    window.addEventListener('pointercancel', endResize, { once: true });
  }

  function onResizeMove(event) {
    if (!resizeSession || !resizeSession.origin) return;
    const { edge, origin } = resizeSession;
    const dx = event.screenX - resizeSession.startX;
    const dy = event.screenY - resizeSession.startY;
    let left = origin.x;
    let top = origin.y;
    let width = origin.width;
    let height = origin.height;

    if (edge === 'left' || edge === 'topLeft' || edge === 'bottomLeft') {
      left += dx;
      width -= dx;
    }
    if (edge === 'right' || edge === 'topRight' || edge === 'bottomRight') {
      width += dx;
    }
    if (edge === 'top' || edge === 'topLeft' || edge === 'topRight') {
      top += dy;
      height -= dy;
    }
    if (edge === 'bottom' || edge === 'bottomLeft' || edge === 'bottomRight') {
      height += dy;
    }

    const minWidth = 320;
    const minHeight = state.settings.oneLineMode
      ? Math.max(28, 20 * state.settings.fontScale * state.settings.lineSpacing + 18)
      : 84;

    if (width < minWidth) {
      if (edge === 'left' || edge === 'topLeft' || edge === 'bottomLeft') {
        left -= minWidth - width;
      }
      width = minWidth;
    }
    if (height < minHeight) {
      if (edge === 'top' || edge === 'topLeft' || edge === 'topRight') {
        top -= minHeight - height;
      }
      height = minHeight;
    }

    resizeSession.pending = { x: left, y: top, width, height };
    if (resizeSession.scheduled) return;
    resizeSession.scheduled = true;
    requestAnimationFrame(() => {
      if (!resizeSession) return;
      resizeSession.scheduled = false;
      if (resizeSession.pending) {
        api.setBounds(resizeSession.pending).catch(() => {});
        resizeSession.pending = null;
      }
    });
  }

  function endResize() {
    window.removeEventListener('pointermove', onResizeMove);
    window.removeEventListener('pointercancel', endResize);
    if (resizeSession) {
      try {
        resizeSession.handle.releasePointerCapture(resizeSession.pointerId);
      } catch {
        // ignore
      }
    }
    resizeSession = null;
  }

  function syncResizeHandles() {
    if (!dom.resizeLayer) return;
    const disabled = state.panelOpen || Boolean(state.overlayAsset);
    dom.resizeLayer.classList.toggle('disabled', disabled);
    const oneLine = Boolean(state.settings?.oneLineMode);
    for (const handle of dom.resizeLayer.querySelectorAll('.resize-handle')) {
      const edge = handle.dataset.edge;
      const allowed = oneLine ? edge === 'left' || edge === 'right' : true;
      handle.style.display = allowed ? '' : 'none';
    }
  }

  // -------------------------------------------------------------------------
  // Keyboard
  // -------------------------------------------------------------------------

  const HARDCODED_BINDINGS = [
    { key: 'arrowdown', ctrl: false, shift: false, alt: false, meta: false, action: 'nextLine' },
    { key: 'arrowup', ctrl: false, shift: false, alt: false, meta: false, action: 'previousLine' },
    { key: 'pagedown', ctrl: false, shift: false, alt: false, meta: false, action: 'nextPage' },
    { key: 'pageup', ctrl: false, shift: false, alt: false, meta: false, action: 'previousPage' },
    { key: ' ', ctrl: false, shift: false, alt: false, meta: false, action: 'nextLine' },
    { key: ' ', ctrl: false, shift: true, alt: false, meta: false, action: 'previousLine' },
    { key: 'q', ctrl: true, shift: false, alt: false, meta: false, action: 'exit' },
    { key: 'q', ctrl: false, shift: false, alt: false, meta: true, action: 'exit' },
  ];

  function bindingToMatch(storageValue) {
    if (typeof storageValue !== 'string') return null;
    switch (storageValue) {
      case 'arrowDown':
        return { key: 'arrowdown', ctrl: false, shift: false, alt: false, meta: false };
      case 'arrowUp':
        return { key: 'arrowup', ctrl: false, shift: false, alt: false, meta: false };
      case 'pageDown':
        return { key: 'pagedown', ctrl: false, shift: false, alt: false, meta: false };
      case 'pageUp':
        return { key: 'pageup', ctrl: false, shift: false, alt: false, meta: false };
      case 'space':
        return { key: ' ', ctrl: false, shift: false, alt: false, meta: false };
      case 'shiftSpace':
        return { key: ' ', ctrl: false, shift: true, alt: false, meta: false };
      case 'controlShiftB':
        return { key: 'b', ctrl: true, shift: true, alt: false, meta: false };
      case 'controlShiftF':
        return { key: 'f', ctrl: true, shift: true, alt: false, meta: false };
      default:
        break;
    }
    const legacyLetter = /^key([A-Z])$/.exec(storageValue);
    if (legacyLetter) {
      return {
        key: legacyLetter[1].toLowerCase(),
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
      };
    }
    const parts = storageValue.split(':');
    if (parts.length !== 5) return null;
    const keyId = Number.parseInt(parts[0], 16);
    const key = logicalKeyToEventKey(keyId);
    if (!key) return null;
    return { key, ctrl: parts[2] === '1', shift: parts[1] === '1', alt: parts[3] === '1', meta: parts[4] === '1' };
  }

  function logicalKeyToEventKey(keyId) {
    if (keyId >= 0x41 && keyId <= 0x5a) return String.fromCharCode(keyId).toLowerCase();
    if (keyId === 0x20) return ' ';
    const map = {
      0x00100000300: 'arrowup',
      0x00100000301: 'arrowdown',
      0x00100000305: 'pageup',
      0x00100000306: 'pagedown',
      0x00100000303: 'home',
      0x00100000304: 'end',
      0x00100000308: 'delete',
      0x00100000309: 'backspace',
      0x0010000030d: 'enter',
      0x0010000030c: 'escape',
    };
    if (map[keyId]) return map[keyId];
    if (keyId >= 0x0010000030b && keyId <= 0x00100000322) {
      return `f${keyId - 0x0010000030a}`;
    }
    return null;
  }

  function actionForEvent(event) {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();
    const flags = {
      key,
      ctrl: event.ctrlKey,
      shift: event.shiftKey,
      alt: event.altKey,
      meta: event.metaKey,
    };

    const bindings = state.settings.shortcutBindings || {};
    const userTable = [
      ['nextLine', bindings.nextLine],
      ['previousLine', bindings.previousLine],
      ['nextPage', bindings.nextPage],
      ['previousPage', bindings.previousPage],
      ['toggleMode', bindings.toggleMode],
      ['locateReader', bindings.locateReader],
      ['autoPage', bindings.autoPage],
    ];
    if (!state.bossKeyRegistered) {
      userTable.unshift(['bossKey', bindings.bossKey]);
    }

    for (const [action, storageValue] of userTable) {
      const match = bindingToMatch(storageValue);
      if (match && matches(match, flags)) return action;
    }
    for (const hardcoded of HARDCODED_BINDINGS) {
      if (matches(hardcoded, flags)) return hardcoded.action;
    }
    return null;
  }

  function matches(expected, actual) {
    return (
      expected.key === actual.key &&
      Boolean(expected.ctrl) === actual.ctrl &&
      Boolean(expected.shift) === actual.shift &&
      Boolean(expected.alt) === actual.alt &&
      Boolean(expected.meta) === actual.meta
    );
  }

  function handleKeyDown(event) {
    if (state.panelOpen || state.overlayAsset) return;
    if (event.defaultPrevented) return;
    const isEditable =
      event.target instanceof HTMLElement &&
      (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA');
    if (isEditable) return;

    const action = actionForEvent(event);
    if (!action) return;
    event.preventDefault();

    switch (action) {
      case 'nextLine':
        advanceReadingInternal(true);
        break;
      case 'previousLine':
        rewindReadingInternal(true);
        break;
      case 'nextPage':
        advanceReadingPage();
        break;
      case 'previousPage':
        rewindReadingPage();
        break;
      case 'toggleMode':
        if (state.settings.modeToggleTrigger === 'keyboardShortcut') toggleOneLineMode();
        break;
      case 'autoPage':
        handleAutoPageShortcut();
        break;
      case 'locateReader':
        locateReader();
        break;
      case 'bossKey':
        toggleBossKey();
        break;
      case 'exit':
        api.closeWindow();
        break;
      default:
        break;
    }
  }

  async function locateReader() {
    await api.locateReader();
    if (state.settings.locatorHighlightEnabled) showLocatorHighlight();
  }

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------

  function cacheDom() {
    dom.surface = document.getElementById('reader-surface');
    dom.viewport = document.getElementById('text-viewport');
    dom.textColumn = document.getElementById('text-column');
    dom.text = document.getElementById('reader-text');
    dom.dropHint = document.getElementById('drop-hint');
    dom.dropHintText = document.getElementById('drop-hint-text');
    dom.locator = document.getElementById('locator-highlight');
    dom.resizeLayer = document.getElementById('resize-layer');
    dom.toastLayer = document.getElementById('toast-layer');
    dom.panelLayer = document.getElementById('panel-layer');
    dom.panelDialog = document.getElementById('panel-dialog');
    dom.panelContent = document.getElementById('panel-content');
    dom.progressFill = document.getElementById('reading-progress-fill');
    dom.imageOverlay = document.getElementById('image-overlay');
    dom.overlayImage = document.getElementById('image-overlay-img');
    dom.overlayCaption = document.getElementById('image-overlay-caption');
  }

  function bindEvents() {
    dom.surface.addEventListener('pointerdown', startDrag);

    dom.surface.addEventListener('dblclick', (event) => {
      if (state.panelOpen) return;
      if (state.pointerDownOnImage) return;
      if (event.target.closest && event.target.closest('.kind-image')) return;
      if (state.settings.modeToggleTrigger !== 'doubleClick') return;
      event.preventDefault();
      toggleOneLineMode();
    });

    dom.surface.addEventListener('auxclick', (event) => {
      if (state.panelOpen) return;
      if (event.button !== 1) return;
      if (state.settings.modeToggleTrigger !== 'middleClick') return;
      event.preventDefault();
      toggleOneLineMode();
    });

    dom.surface.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (state.panelOpen) return;
      openControlPanel();
    });

    window.addEventListener(
      'wheel',
      (event) => {
        if (state.panelOpen || state.overlayAsset) return;
        event.preventDefault();
        handleWheel(event.deltaY);
      },
      { passive: false },
    );

    window.addEventListener('keydown', handleKeyDown);

    dom.imageOverlay.addEventListener('click', () => {
      // A double-click on an image opens the overlay on the first click; the
      // second click lands on the overlay itself. Ignore it so the image stays
      // enlarged instead of flashing open and closed.
      if (Date.now() - state.overlayOpenedAt < 350) return;
      closeImageOverlay();
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && state.overlayAsset) {
          event.preventDefault();
          closeImageOverlay();
        }
      },
      true,
    );

    window.addEventListener('resize', () => {
      if (state.panelOpen) {
        dom.panelDialog.style.width = `${Math.max(280, Math.min(420, window.innerWidth - 64))}px`;
        dom.panelDialog.style.height = `${Math.max(220, Math.min(640, window.innerHeight - 64))}px`;
      }
      render();
      refreshPanel(false);
    });

    document.getElementById('panel-backdrop').addEventListener('click', () => closePanel());

    dom.resizeLayer.addEventListener('pointerdown', (event) => {
      const handle = event.target.closest('.resize-handle');
      if (!handle) return;
      startResize(event, handle);
    });

    window.addEventListener('dragover', (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragTargetActive(true);
    });

    window.addEventListener('dragenter', (event) => {
      event.preventDefault();
      setDragTargetActive(true);
    });

    window.addEventListener('dragleave', (event) => {
      if (event.relatedTarget) return;
      setDragTargetActive(false);
    });

    window.addEventListener('drop', async (event) => {
      event.preventDefault();
      setDragTargetActive(false);
      const files = Array.from(event.dataTransfer?.files || []);
      if (!files.length) {
        showMessage(translate('importNoFiles'));
        return;
      }
      const paths = [];
      for (const file of files) {
        const filePath = api.getPathForFile ? api.getPathForFile(file) : file.path;
        if (filePath) paths.push(filePath);
      }
      if (!paths.length) {
        showMessage(translate('importNoFiles'));
        return;
      }
      await importFromPaths(paths);
    });
  }

  async function bootstrap() {
    const payload = await api.bootstrap();
    state.tokens = payload.tokens;
    state.systemLocale = payload.locale;
    state.version = payload.version;
    state.settings = payload.settings;
    state.bookshelf = payload.bookshelf || [];
    state.staleBooks = new Set(payload.staleBooks || []);
    state.workArea = payload.workAreaSize;
    state.bossKeyRegistered = Boolean(payload.bossKeyRegistered);
    state.bootstrapped = true;

    rebuildLanguage();
    applyThemeTokens();

    if (state.settings.fontFamilyPreset === 'custom' && state.settings.customFontPath) {
      const url = `file:///${state.settings.customFontPath.replace(/\\/g, '/')}`;
      const family = await registerCustomFont(url).catch(() => null);
      if (family) state.customFontFamily = family;
    }

    if (state.bookshelf.length) {
      const opened = await openBook(state.bookshelf[0].path);
      if (!opened) restoreFallbackContent();
    } else {
      restoreFallbackContent();
    }

    syncAutoPageTimer();
    render();

    api.on('window:focus', () => recoverForegroundFromActivation());
    api.on('boss:changed', (payload) => {
      state.bossKeyHidden = Boolean(payload?.hidden);
    });
    api.on('bookshelf:changed', (records) => {
      if (Array.isArray(records)) state.bookshelf = records;
      refreshPanel(false);
    });
    api.on('bookshelf:stale', (records) => {
      state.staleBooks = new Set(records || []);
      refreshPanel(false);
    });
    api.on('debug:panel', () => {
      openControlPanel();
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    cacheDom();
    bindEvents();
    bootstrap().catch((error) => {
      console.error(error);
      dom.text.textContent = String(error);
    });
  });

  window.__errors = [];
  window.addEventListener('error', (event) => {
    window.__errors.push(String(event.message || event.error));
  });

  // Test hook: import a book by path through the same code path the UI uses.
  window.__debugOpenBook = async function debugOpenBook(bookPath) {
    const result = await api.openBook(bookPath);
    applyBook(result);
    await new Promise((resolve) => setTimeout(resolve, 150));
    return {
      error: result.error || null,
      lines: state.lines.length,
      assetsDirectory: state.assetsDirectory,
      kinds: state.lines.slice(0, 24).map((_, index) => lineInfo(index).kind),
    };
  };

  window.__debugJump = function debugJump(index) {
    state.readLineIndex = clamp(index, 0, Math.max(0, state.lines.length - 1));
    resetSegmentState();
    render();
    return state.readLineIndex;
  };

  window.__debugLines = function debugLines(start, count) {
    const result = [];
    for (let index = start; index < start + count && index < state.lines.length; index += 1) {
      result.push({
        index,
        kind: lineInfo(index).kind,
        preview: state.lines[index].slice(0, 40).replace(/\u0001/g, '<SOH>'),
      });
    }
    return result;
  };

  window.__debugSummary = function debugSummary() {
    let images = 0;
    let titles = 0;
    let headings = 0;
    let bodies = 0;
    let firstImageIndex = -1;
    const total = state.lines.length;
    for (let index = 0; index < total; index += 1) {
      const kind = lineInfo(index).kind;
      if (kind === 'image') {
        images += 1;
        if (firstImageIndex < 0) firstImageIndex = index;
      } else if (kind === 'title') titles += 1;
      else if (kind === 'heading') headings += 1;
      else if (kind === 'body') bodies += 1;
    }
    return {
      lines: total,
      images,
      firstImageIndex,
      titles,
      headings,
      bodies,
      assets: state.assetsDirectory,
      line: state.readLineIndex,
      book: state.currentDisplayName,
      size: [window.innerWidth, window.innerHeight],
      errors: window.__errors,
    };
  };

  // Development helper used by `electron . --screenshot=...`: reports the
  // geometry of the elements that are easy to break with flexbox changes.
  window.__dumpLayout = function dumpLayout() {
    const describe = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return `${selector}: MISSING`;
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return [
        selector,
        `text=${JSON.stringify(node.textContent)}`,
        `rect=${[rect.x, rect.y, rect.width, rect.height].map((value) => Math.round(value)).join(',')}`,
        `color=${style.color}`,
        `font=${style.fontSize}/${style.lineHeight}`,
        `display=${style.display}`,
      ].join(' | ');
    };
    const children = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return `${selector}: MISSING`;
      return `${selector} children: ${Array.from(node.children)
        .map((child) => {
          const rect = child.getBoundingClientRect();
          return `${child.className}@${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)}x${Math.round(rect.height)}`;
        })
        .join(' ')}`;
    };
    return [
      describe('.panel-subtitle'),
      describe('.stat-card'),
      describe('.stat-card-head'),
      describe('.stat-card-label'),
      describe('.jump-row'),
      describe('.jump-label'),
      describe('.jump-input'),
      children('.stat-card-head'),
      children('.jump-row'),
      `section titles: ${document.querySelectorAll('.section-title').length}`,
      `scroll: ${(() => {
        const node = document.querySelector('.panel-scroll');
        if (!node) return 'MISSING';
        return `top=${node.scrollTop} height=${node.clientHeight} content=${node.scrollHeight}`;
      })()}`,
      `errors: ${(window.__errors || []).join(' || ') || 'none'}`,
    ].join('\n');
  };
})();
