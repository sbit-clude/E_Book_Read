'use strict';

/**
 * Text extraction pipeline, based on the reference implementation
 * (lib/src/reader_import_service.dart), extended with:
 *   - heading markers (# / ## / ...) so the reader can tell titles apart
 *   - embedded images extracted from epub / html / docx / fb2 / markdown
 *     into a sibling `.assets` folder (content carries \u0001IMG:name|w|h\u0001 lines)
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const iconv = require('iconv-lite');
const JSZip = require('jszip');
const { imageSize } = require('image-size');
const { XMLParser } = require('fast-xml-parser');
const cheerio = require('cheerio');

const SUPPORTED_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.html',
  '.htm',
  '.xhtml',
  '.fb2',
  '.epub',
  '.docx',
  '.pdf',
]);

const BLOCK_ELEMENTS = new Set([
  'p',
  'div',
  'section',
  'article',
  'li',
  'tr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

const BLOCK_ELEMENTS_WITH_BR = new Set([...BLOCK_ELEMENTS, 'br']);

const FB2_BREAK_ELEMENTS = new Set([
  'section',
  'title',
  'p',
  'subtitle',
  'poem',
  'stanza',
  'v',
]);

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.ico',
  '.avif',
]);

const MAX_ASSETS = 300;
const MAX_ASSET_BYTES = 30 * 1024 * 1024;

const IMAGE_MARKER_PREFIX = '\u0001IMG:';
const IMAGE_MARKER_SUFFIX = '\u0001';

function isSupportedTextFilePath(filePath) {
  return SUPPORTED_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function createAssetCollector() {
  const assets = [];
  let counter = 0;

  async function add(nameHint, data) {
    if (!data || !data.length) return '';
    if (assets.length >= MAX_ASSETS) return '';
    if (data.length > MAX_ASSET_BYTES) return '';
    let dims;
    try {
      dims = imageSize(data);
    } catch {
      return '';
    }
    if (!dims || !dims.width || !dims.height) return '';

    let extension = path.extname(String(nameHint || '')).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(extension)) {
      extension = `.${String(dims.type || 'png').toLowerCase()}`;
    }
    if (!IMAGE_EXTENSIONS.has(extension)) extension = '.png';

    const name = `img${++counter}${extension}`;
    assets.push({
      name,
      data: Buffer.isBuffer(data) ? data : Buffer.from(data),
      width: dims.width,
      height: dims.height,
    });
    return `${IMAGE_MARKER_PREFIX}${name}|${dims.width}|${dims.height}${IMAGE_MARKER_SUFFIX}`;
  }

  return { assets, add };
}

function decodeDataUri(source) {
  const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(source);
  if (!match) return null;
  const mime = match[1] || 'image/png';
  const subtype = mime.split('/')[1] || 'png';
  try {
    const data = match[2]
      ? Buffer.from(match[3], 'base64')
      : Buffer.from(decodeURIComponent(match[3]), 'binary');
    return { data, nameHint: `.${subtype}` };
  } catch {
    return null;
  }
}

function makeFileImageLoader(baseDirectory) {
  const root = path.resolve(baseDirectory || '.');
  return async (source) => {
    if (!source) return null;
    const trimmed = String(source).trim();
    if (/^data:/i.test(trimmed)) return decodeDataUri(trimmed);
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
      if (!/^file:/i.test(trimmed)) return null;
      try {
        const filePath = fileURLToPath(trimmed);
        const data = await fs.readFile(filePath);
        return { data, nameHint: filePath };
      } catch {
        return null;
      }
    }
    if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return null;
    const cleaned = safeDecodeUri(trimmed.split('#')[0].split('?')[0]);
    if (!cleaned) return null;
    const resolved = path.resolve(root, cleaned);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
    try {
      const data = await fs.readFile(resolved);
      return { data, nameHint: resolved };
    } catch {
      return null;
    }
  };
}

async function openTextFile(filePath) {
  const bytes = await fs.readFile(filePath);
  const collector = createAssetCollector();
  const content = await extractContent(filePath, bytes, collector);
  return {
    path: filePath,
    displayName: path.basename(filePath),
    content,
    assets: collector.assets,
  };
}

async function extractContent(filePath, bytes, collector) {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case '.txt':
      return cleanExtractedText(decodeTextBytes(bytes));
    case '.md':
    case '.markdown':
      return extractMarkdownText(decodeTextBytes(bytes), {
        collector,
        baseDirectory: path.dirname(filePath),
      });
    case '.html':
    case '.htm':
    case '.xhtml':
      return extractHtmlText(decodeTextBytes(bytes), {
        collector,
        loadImage: makeFileImageLoader(path.dirname(filePath)),
      });
    case '.fb2':
      return extractFb2Text(decodeTextBytes(bytes), collector);
    case '.epub':
      return extractEpubText(bytes, collector);
    case '.docx':
      return extractDocxText(bytes, collector);
    case '.pdf':
      return extractPdfText(bytes);
    default:
      throw new Error(`Unsupported ebook format: ${extension}`);
  }
}

function cleanExtractedText(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\t/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

async function extractMarkdownText(source, { collector, baseDirectory } = {}) {
  let text = source
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/`([^`]*)`/g, '$1');

  const imagePattern = /!\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
  const imageMarkers = new Map();
  if (collector) {
    const loader = makeFileImageLoader(baseDirectory || process.cwd());
    const found = Array.from(new Set(Array.from(text.matchAll(imagePattern)).map((m) => m[0])));
    for (const whole of found) {
      const match = imagePattern.exec(whole);
      if (!match) continue;
      let src = match[1].trim();
      if (src.startsWith('<') && src.endsWith('>')) src = src.slice(1, -1);
      try {
        const loaded = await loader(src);
        if (loaded && loaded.data) {
          const marker = await collector.add(loaded.nameHint || src, loaded.data);
          if (marker) imageMarkers.set(whole, marker);
        }
      } catch {
        // skip broken images
      }
    }
  }
  text = text.replace(imagePattern, (whole) => {
    const marker = imageMarkers.get(whole);
    return marker ? `\n${marker}\n` : '';
  });

  text = text
    .replace(/^[ \t]{0,3}(#{1,6})[ \t]*/gm, '$1 ')
    .replace(/^[ \t]{0,3}>[ \t]?/gm, '> ')
    .replace(/^[ \t]*([-*+]|\d+\.)[ \t]+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, (match, label) => label || '');
  return cleanExtractedText(text);
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

async function extractHtmlText(source, options = {}) {
  const $ = cheerio.load(source);
  $('script, style, noscript').remove();

  const imageMarkers = new Map();
  const collector = options.collector;
  const loadImage = options.loadImage;
  if (collector && loadImage) {
    for (const node of $('img').toArray()) {
      const src = $(node).attr('src') || $(node).attr('data-src') || '';
      if (!src) continue;
      try {
        const loaded = await loadImage(src, node);
        if (loaded && loaded.data) {
          const marker = await collector.add(loaded.nameHint || src, loaded.data);
          if (marker) imageMarkers.set(node, marker);
        }
      } catch {
        // skip broken images
      }
    }
  }

  const root = $('body')[0] || $('html')[0] || $.root()[0];
  const chunks = [];

  const appendNodeText = (node) => {
    const localName = node.name ? String(node.name).toLowerCase() : null;
    if (localName === 'img') {
      const marker = imageMarkers.get(node);
      if (marker) chunks.push(`\n${marker}\n`);
      return;
    }
    if (localName && BLOCK_ELEMENTS_WITH_BR.has(localName)) {
      chunks.push('\n');
    }
    const heading = localName ? /^h([1-6])$/.exec(localName) : null;
    if (heading) chunks.push(`${'#'.repeat(Number(heading[1]))} `);
    for (const child of node.children || []) {
      if (child.type === 'text') {
        chunks.push(child.data || '');
      } else if (child.type === 'tag') {
        appendNodeText(child);
      }
    }
    if (localName && BLOCK_ELEMENTS.has(localName)) {
      chunks.push('\n');
    }
  };

  if (root) appendNodeText(root);
  return cleanExtractedText(chunks.join(''));
}

// ---------------------------------------------------------------------------
// FB2
// ---------------------------------------------------------------------------

const xmlParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
});

function* walkOrdered(nodes) {
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node)) {
      if (key === ':@') continue;
      if (key === '#text') {
        yield { kind: 'text', value: String(value) };
        continue;
      }
      yield { kind: 'open', name: key.toLowerCase(), attributes: node[':@'] || {} };
      if (Array.isArray(value)) yield* walkOrdered(value);
    }
  }
}

function orderedText(nodes) {
  const parts = [];
  for (const event of walkOrdered(nodes)) {
    if (event.kind === 'text') parts.push(event.value);
  }
  return parts.join('');
}

async function extractFb2Text(source, collector) {
  const document = xmlParser.parse(source);
  const bodyNodes = [];
  const collectBodies = (nodes) => {
    for (const node of nodes) {
      for (const [key, value] of Object.entries(node)) {
        if (key === ':@') continue;
        if (key === '#text') continue;
        if (key.toLowerCase() === 'body') bodyNodes.push(value);
        if (Array.isArray(value)) collectBodies(value);
      }
    }
  };
  collectBodies(document);

  const binaryMarkers = new Map();
  if (collector) {
    for (const binary of collectElements(document, (name) => name === 'binary')) {
      const id = binary.attributes['@_id'];
      const contentType = binary.attributes['@_content-type'] || '';
      if (typeof id !== 'string') continue;
      try {
        const base64 = orderedText(binary.children).replace(/\s+/g, '');
        if (!base64) continue;
        const data = Buffer.from(base64, 'base64');
        const extension = contentType.includes('/') ? `.${contentType.split('/')[1]}` : undefined;
        const marker = await collector.add(extension, data);
        if (marker) binaryMarkers.set(id, marker);
      } catch {
        // skip broken image
      }
    }
  }

  const buffer = [];
  for (const body of bodyNodes) {
    for (const event of walkOrdered(body)) {
      if (event.kind === 'text') {
        buffer.push(event.value);
        continue;
      }
      if (event.name === 'image') {
        const href = event.attributes['@_href'] || event.attributes['@_xlink:href'] || '';
        const marker = binaryMarkers.get(String(href).replace(/^#/, ''));
        if (marker) buffer.push(`\n${marker}\n`);
        continue;
      }
      if (FB2_BREAK_ELEMENTS.has(event.name)) {
        buffer.push('\n');
      }
    }
    buffer.push('\n');
  }

  return cleanExtractedText(buffer.join(''));
}

// ---------------------------------------------------------------------------
// EPUB
// ---------------------------------------------------------------------------

function archiveEntries(zip) {
  const files = new Map();
  zip.forEach((relativePath, entry) => {
    if (!entry.dir) files.set(relativePath, entry);
  });
  return files;
}

function lookupEntry(files, entryPath) {
  const normalized = entryPath.replace(/\\/g, '/');
  if (files.has(normalized)) return files.get(normalized);
  const decoded = safeDecodeUri(normalized);
  if (decoded && files.has(decoded)) return files.get(decoded);
  const encoded = encodeURI(normalized);
  if (files.has(encoded)) return files.get(encoded);
  return undefined;
}

function safeDecodeUri(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

async function archiveFileString(files, entryPath, { preferUtf8 = false } = {}) {
  const entry = lookupEntry(files, entryPath);
  if (!entry) {
    throw new Error(`Missing archive entry: ${entryPath}`);
  }
  const bytes = await entry.async('nodebuffer');
  if (preferUtf8) {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      // fall through
    }
  }
  return decodeTextBytes(bytes);
}

function joinArchivePath(baseDirectory, relativePath) {
  if (!baseDirectory) return posixNormalize(relativePath);
  return posixNormalize(`${baseDirectory}/${relativePath}`);
}

function posixNormalize(value) {
  const segments = [];
  for (const segment of value.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.join('/');
}

function collectElements(nodes, predicate, results = []) {
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node)) {
      if (key === ':@' || key === '#text') continue;
      if (predicate(key.toLowerCase())) {
        results.push({ name: key.toLowerCase(), attributes: node[':@'] || {}, children: value });
      }
      if (Array.isArray(value)) collectElements(value, predicate, results);
    }
  }
  return results;
}

async function extractEpubText(bytes, collector) {
  const zip = await JSZip.loadAsync(bytes);
  const files = archiveEntries(zip);

  const containerXml = await archiveFileString(files, 'META-INF/container.xml', {
    preferUtf8: true,
  });
  const containerDoc = xmlParser.parse(containerXml);
  const rootfiles = collectElements(containerDoc, (name) => name === 'rootfile');
  const fullPath = rootfiles
    .map((item) => item.attributes['@_full-path'])
    .find((value) => typeof value === 'string');
  if (!fullPath) throw new Error('EPUB container has no rootfile');

  const opfXml = await archiveFileString(files, fullPath, { preferUtf8: true });
  const opfDoc = xmlParser.parse(opfXml);

  const opfDirectoryRaw = posixDirname(fullPath);
  const opfDirectory = opfDirectoryRaw === '.' ? '' : opfDirectoryRaw;

  const manifestById = new Map();
  for (const item of collectElements(opfDoc, (name) => name === 'item')) {
    const id = item.attributes['@_id'];
    const href = item.attributes['@_href'];
    if (typeof id === 'string' && typeof href === 'string') {
      manifestById.set(id, joinArchivePath(opfDirectory, safeDecodeUri(href) || href));
    }
  }

  const contentParts = [];
  for (const itemref of collectElements(opfDoc, (name) => name === 'itemref')) {
    const idRef = itemref.attributes['@_idref'];
    if (typeof idRef !== 'string') continue;
    const chapterPath = manifestById.get(idRef);
    if (!chapterPath) continue;
    const chapterSource = await archiveFileString(files, chapterPath, { preferUtf8: true });
    const chapterDirectoryRaw = posixDirname(chapterPath);
    const chapterDirectory = chapterDirectoryRaw === '.' ? '' : chapterDirectoryRaw;

    const loadImage = async (source) => {
      if (!source) return null;
      if (/^data:/i.test(source)) return decodeDataUri(source);
      if (/^[a-z][a-z0-9+.-]*:/i.test(source)) return null;
      const cleaned = safeDecodeUri(source.split('#')[0].split('?')[0]);
      if (!cleaned) return null;
      const entryPath = joinArchivePath(chapterDirectory, cleaned);
      const entry = lookupEntry(files, entryPath);
      if (!entry) return null;
      try {
        const data = await entry.async('nodebuffer');
        return { data, nameHint: entryPath };
      } catch {
        return null;
      }
    };

    const chapterText = await extractHtmlText(chapterSource, { collector, loadImage });
    if (chapterText) contentParts.push(chapterText);
  }

  return cleanExtractedText(contentParts.join('\n\n'));
}

function posixDirname(value) {
  const normalized = value.replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  if (index < 0) return '.';
  if (index === 0) return '/';
  return normalized.slice(0, index);
}

// ---------------------------------------------------------------------------
// DOCX
// ---------------------------------------------------------------------------

function findDocxParagraphStyle(nodes) {
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node)) {
      if (key === ':@' || key === '#text') continue;
      if (key.toLowerCase() !== 'ppr' || !Array.isArray(value)) continue;
      for (const child of value) {
        for (const [childKey, childValue] of Object.entries(child)) {
          if (childKey === ':@' || childKey === '#text') continue;
          if (childKey.toLowerCase() !== 'pstyle') continue;
          const attributes = child[':@'] || {};
          const style = attributes['@_val'] || attributes['@_Val'];
          if (typeof style === 'string') return style;
        }
      }
    }
  }
  return '';
}

function docxHeadingLevel(style) {
  if (!style) return 0;
  let match = /^heading\s*([1-6])$/i.exec(style.trim());
  if (match) return Number(match[1]);
  match = /^([1-6])$/.exec(style.trim());
  if (match) return Number(match[1]);
  if (/^heading\s*1$/i.test(style.trim()) || /^title$/i.test(style.trim())) return 1;
  match = /^标题\s*([1-6])$/.exec(style.trim());
  if (match) return Number(match[1]);
  return 0;
}

async function extractDocxText(bytes, collector) {
  const zip = await JSZip.loadAsync(bytes);
  const files = archiveEntries(zip);

  const documentXml = await archiveFileString(files, 'word/document.xml', { preferUtf8: true });
  const document = xmlParser.parse(documentXml);

  const imageMarkers = new Map();
  if (collector) {
    const relationships = new Map();
    try {
      const relsXml = await archiveFileString(files, 'word/_rels/document.xml.rels', {
        preferUtf8: true,
      });
      const relsDoc = xmlParser.parse(relsXml);
      for (const rel of collectElements(relsDoc, (name) => name === 'relationship')) {
        const id = rel.attributes['@_Id'] || rel.attributes['@_id'];
        const target = rel.attributes['@_Target'] || rel.attributes['@_target'];
        const mode = String(rel.attributes['@_TargetMode'] || rel.attributes['@_targetmode'] || '');
        if (typeof id !== 'string' || typeof target !== 'string') continue;
        if (mode.toLowerCase() === 'external') continue;
        const normalized = target.startsWith('/')
          ? posixNormalize(target.slice(1))
          : joinArchivePath('word', target);
        relationships.set(id, normalized);
      }
    } catch {
      // no relationships part
    }

    for (const element of collectElements(document, (name) => name === 'blip' || name === 'imagedata')) {
      const rid = element.attributes['@_embed'] || element.attributes['@_id'] || element.attributes['@_link'];
      if (typeof rid !== 'string' || imageMarkers.has(rid)) continue;
      const target = relationships.get(rid);
      if (!target) continue;
      const entry = lookupEntry(files, target);
      if (!entry) continue;
      try {
        const data = await entry.async('nodebuffer');
        const marker = await collector.add(target, data);
        if (marker) imageMarkers.set(rid, marker);
      } catch {
        // skip broken image
      }
    }
  }

  const bodies = collectElements(document, (name) => name === 'body');
  const body = bodies[0];
  if (!body) throw new Error('Missing document body in docx');

  const paragraphs = collectElements(body.children, (name) => name === 'p');

  const result = [];
  for (const paragraph of paragraphs) {
    let paragraphText = cleanExtractedText(
      extractDocxParagraphText(paragraph.children, imageMarkers),
    );
    if (!paragraphText) continue;
    const level = docxHeadingLevel(findDocxParagraphStyle(paragraph.children));
    if (level && !paragraphText.includes(IMAGE_MARKER_PREFIX)) {
      paragraphText = `${'#'.repeat(level)} ${paragraphText}`;
    }
    result.push(paragraphText);
  }

  const content = cleanExtractedText(result.join('\n\n'));
  if (!content) throw new Error('No readable text found in docx');
  return content;
}

function extractDocxParagraphText(nodes, imageMarkers) {
  const buffer = [];
  const appendNode = (nodeList) => {
    for (const node of nodeList) {
      for (const [key, value] of Object.entries(node)) {
        if (key === ':@') continue;
        if (key === '#text') {
          buffer.push(String(value));
          continue;
        }
        const localName = key.toLowerCase();
        if (localName === 'tab') {
          buffer.push(' ');
        } else if (localName === 'br' || localName === 'cr') {
          buffer.push('\n');
        } else if (localName === 'nobreakhyphen') {
          buffer.push('-');
        } else if (localName === 'blip' || localName === 'imagedata') {
          const attributes = node[':@'] || {};
          const rid = attributes['@_embed'] || attributes['@_id'] || attributes['@_link'];
          const marker = rid && imageMarkers ? imageMarkers.get(rid) : '';
          if (marker) buffer.push(`\n${marker}\n`);
        }
        if (Array.isArray(value)) appendNode(value);
      }
    }
  };
  appendNode(nodes);
  return buffer.join('');
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

async function extractPdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const document = await pdfjs.getDocument({
    data,
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    standardFontDataUrl: `${path.join(
      path.dirname(require.resolve('pdfjs-dist/package.json')),
      'standard_fonts',
    )}${path.sep}`,
  }).promise;

  try {
    const parts = [];
    for (let index = 1; index <= document.numPages; index += 1) {
      const page = await document.getPage(index);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        parts.push(item.str);
        if (item.hasEOL) {
          parts.push('\n');
        } else if (item.str && !item.str.endsWith(' ')) {
          parts.push(' ');
        }
      }
      parts.push('\n');
      page.cleanup();
    }

    const content = cleanExtractedText(
      parts.join('').replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
    );
    if (!content) throw new Error('No readable text found in pdf');
    return content;
  } finally {
    await document.destroy();
  }
}

// ---------------------------------------------------------------------------
// Encoding detection
// ---------------------------------------------------------------------------

function decodeTextBytes(bytes) {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buffer.length === 0) return '';

  if (hasUtf8Bom(buffer)) {
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(buffer.subarray(3));
  }
  if (hasUtf16LeBom(buffer)) {
    return decodeUtf16(buffer.subarray(2), true);
  }
  if (hasUtf16BeBom(buffer)) {
    return decodeUtf16(buffer.subarray(2), false);
  }

  const candidates = [];

  try {
    const decodedUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer);
    if (!hasSuspiciousControlCharacters(decodedUtf8)) {
      return decodedUtf8;
    }
    candidates.push(decodedUtf8);
  } catch {
    // Fall through to other decoders.
  }

  try {
    candidates.push(iconv.decode(buffer, 'gbk'));
  } catch {
    // Fall through to UTF-16 heuristics.
  }

  if (buffer.length >= 2) {
    candidates.push(decodeUtf16(buffer, true));
    candidates.push(decodeUtf16(buffer, false));
  }

  return candidates.reduce((best, current) =>
    scoreDecodedText(current) > scoreDecodedText(best) ? current : best,
  );
}

function hasSuspiciousControlCharacters(text) {
  for (const character of text) {
    const rune = character.codePointAt(0);
    if (
      rune === 0x0000 ||
      (rune < 0x0020 && rune !== 0x0009 && rune !== 0x000a && rune !== 0x000d) ||
      (rune >= 0x007f && rune <= 0x009f)
    ) {
      return true;
    }
  }
  return false;
}

function hasUtf8Bom(bytes) {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

function hasUtf16LeBom(bytes) {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe;
}

function hasUtf16BeBom(bytes) {
  return bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff;
}

function decodeUtf16(bytes, littleEndian) {
  const codeUnits = [];
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    const codeUnit = littleEndian
      ? bytes[index] | (bytes[index + 1] << 8)
      : (bytes[index] << 8) | bytes[index + 1];
    codeUnits.push(codeUnit);
  }
  return String.fromCharCode(...codeUnits);
}

function scoreDecodedText(text) {
  if (!text) return 0;

  let score = 0;
  let counted = 0;
  for (const character of text) {
    if (counted >= 4096) break;
    counted += 1;
    const rune = character.codePointAt(0);

    if (rune === 0x0000 || rune === 0xfffd) {
      score -= 8;
      continue;
    }
    if (rune === 0x0009 || rune === 0x000a || rune === 0x000d) {
      score += 0.5;
      continue;
    }
    if (rune < 0x0020 || (rune >= 0x007f && rune <= 0x009f)) {
      score -= 6;
      continue;
    }
    if (
      (rune >= 0x0020 && rune <= 0x007e) ||
      (rune >= 0x4e00 && rune <= 0x9fff) ||
      (rune >= 0x3400 && rune <= 0x4dbf) ||
      (rune >= 0x3000 && rune <= 0x303f) ||
      (rune >= 0x3040 && rune <= 0x30ff) ||
      (rune >= 0x31f0 && rune <= 0x31ff) ||
      (rune >= 0xff00 && rune <= 0xffef)
    ) {
      score += 1.2;
      continue;
    }
    score += 0.4;
  }

  return score;
}

function slugify(value) {
  const normalized = value
    .replace(/\.[^.]+$/, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || 'reader';
}

module.exports = {
  SUPPORTED_EXTENSIONS,
  IMAGE_MARKER_PREFIX,
  IMAGE_MARKER_SUFFIX,
  isSupportedTextFilePath,
  openTextFile,
  decodeTextBytes,
  cleanExtractedText,
  slugify,
};
