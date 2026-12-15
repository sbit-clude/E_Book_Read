'use strict';

// Tail appended to the generated i18n.js: runtime lookup + ICU-lite formatting.

const MESSAGES = { zh: ZH, en: EN };

function matchPlural(template, params) {
  const pluralPattern = /\{(\w+),\s*plural,\s*([\s\S]*?)\}\s*$/;
  const direct = /\{(\w+),\s*plural,\s*([\s\S]*)\}/;
  const match = pluralPattern.exec(template) || direct.exec(template);
  if (!match) return template;

  const variable = match[1];
  const body = match[2];
  const value = Number(params[variable] ?? 0);
  const cases = {};
  const casePattern = /(=\d+|other)\s*\{([^{}]*)\}/g;
  let caseMatch;
  while ((caseMatch = casePattern.exec(body)) !== null) {
    cases[caseMatch[1]] = caseMatch[2];
  }

  let replacement = cases[`=${value}`];
  if (replacement === undefined) replacement = cases.other;
  if (replacement === undefined) replacement = '';

  const before = template.slice(0, match.index);
  const after = template.slice(match.index + match[0].length);
  return formatMessage(before + replacement + after, params);
}

function formatMessage(template, params) {
  if (!params) return template.replace(/\{\w+\}/g, (token) => token.slice(1, -1));

  if (template.indexOf(', plural,') !== -1) {
    const expanded = matchPlural(template, params);
    if (expanded !== template) return expanded;
  }

  return template.replace(/\{(\w+)\}/g, (token, name) => {
    const value = params[name];
    return value === undefined || value === null ? token : String(value);
  });
}

function resolveLanguage(languageMode, systemLocale) {
  if (languageMode === 'simplifiedChinese') return 'zh';
  if (languageMode === 'english') return 'en';
  const locale = String(systemLocale || 'en').toLowerCase();
  return locale.startsWith('zh') ? 'zh' : 'en';
}

function createTranslator(language) {
  const table = MESSAGES[language] || MESSAGES.en;
  const fallback = MESSAGES.en;
  const t = (key, params) => {
    const template = table[key] ?? fallback[key];
    if (template === undefined) return key;
    return formatMessage(template, params);
  };
  t.language = language;
  t.raw = (key) => table[key] ?? fallback[key] ?? key;
  return t;
}

window.I18N = {
  MESSAGES,
  formatMessage,
  resolveLanguage,
  createTranslator,
};
