'use strict';

/**
 * Material 3 colour roles for the control panel.
 *
 * The reference app builds its theme with `ColorScheme.fromSeed(seedColor:
 * #7F8A99, brightness: ...)` using the default `tonalSpot` scheme variant, so
 * these tokens are generated from the same tonal palettes by
 * tools/gen-m3-tokens.mjs and committed as JSON (the upstream package is ESM
 * only, which the CommonJS main process cannot require).
 */

const tokens = require('./m3-tokens.json');

function buildTokens() {
  return tokens;
}

module.exports = { buildTokens, SEED_HEX: tokens.seed };
