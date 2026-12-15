// Generates src/main/m3-tokens.json from the official Material colour utilities.
// Run with: node tools/gen-m3-tokens.mjs

import { SchemeTonalSpot, Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SEED_HEX = '#7F8A99';

function hexFromTone(palette, tone) {
  return hexFromArgb(palette.tone(tone)).toUpperCase();
}

function buildScheme(isDark) {
  const seed = argbFromHex(SEED_HEX);
  const scheme = new SchemeTonalSpot(Hct.fromInt(seed), isDark, 0);
  const neutral = scheme.neutralPalette;
  const neutralVariant = scheme.neutralVariantPalette;
  const primary = scheme.primaryPalette;
  const error = scheme.errorPalette;
  return {
    brightness: isDark ? 'dark' : 'light',
    primary: hexFromTone(primary, isDark ? 80 : 40),
    onPrimary: hexFromTone(primary, isDark ? 20 : 100),
    primaryContainer: hexFromTone(primary, isDark ? 30 : 90),
    onPrimaryContainer: hexFromTone(primary, isDark ? 90 : 10),
    surface: hexFromTone(neutral, isDark ? 6 : 98),
    surfaceDim: hexFromTone(neutral, isDark ? 6 : 87),
    surfaceBright: hexFromTone(neutral, isDark ? 24 : 98),
    surfaceContainerLowest: hexFromTone(neutral, isDark ? 4 : 100),
    surfaceContainerLow: hexFromTone(neutral, isDark ? 10 : 96),
    surfaceContainer: hexFromTone(neutral, isDark ? 12 : 94),
    surfaceContainerHigh: hexFromTone(neutral, isDark ? 17 : 92),
    surfaceContainerHighest: hexFromTone(neutral, isDark ? 22 : 90),
    onSurface: hexFromTone(neutral, isDark ? 90 : 10),
    onSurfaceVariant: hexFromTone(neutralVariant, isDark ? 80 : 30),
    inverseSurface: hexFromTone(neutral, isDark ? 90 : 20),
    outline: hexFromTone(neutralVariant, isDark ? 60 : 50),
    outlineVariant: hexFromTone(neutralVariant, isDark ? 30 : 80),
    error: hexFromTone(error, isDark ? 80 : 40),
    surfaceTint: hexFromTone(primary, isDark ? 80 : 40),
  };
}

const tokens = { seed: SEED_HEX, light: buildScheme(false), dark: buildScheme(true) };

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'src', 'main', 'm3-tokens.json');
fs.writeFileSync(target, `${JSON.stringify(tokens, null, 2)}\n`, 'utf8');
console.log(`wrote ${target}`);
console.log(JSON.stringify(tokens.dark, null, 2));
