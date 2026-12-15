'use strict';

/**
 * Global (system wide) hotkey registration for the boss key, mirroring
 * lib/src/boss_key_hotkey_registrar.dart.
 */

const { globalShortcut } = require('electron');

const LEGACY_ACCELERATORS = {
  arrowDown: 'Down',
  arrowUp: 'Up',
  pageDown: 'PageDown',
  pageUp: 'PageUp',
  space: 'Space',
  shiftSpace: 'Shift+Space',
  keyJ: 'J',
  keyK: 'K',
  keyN: 'N',
  keyP: 'P',
  keyM: 'M',
  keyB: 'B',
  keyA: 'A',
  controlShiftF: 'Control+Shift+F',
  controlShiftB: 'Control+Shift+B',
};

const LOGICAL_KEYS = {
  0x20: 'Space',
  0x09: 'Tab',
  0x0d: 'Enter',
  0x1b: 'Escape',
  0x08: 'Backspace',
  0x2e: 'Delete',
  0x2d: 'Insert',
  0x24: 'Home',
  0x23: 'End',
  0x21: 'PageUp',
  0x22: 'PageDown',
  0x25: 'Left',
  0x26: 'Up',
  0x27: 'Right',
  0x28: 'Down',
};

for (let code = 0x41; code <= 0x5a; code += 1) {
  LOGICAL_KEYS[code] = String.fromCharCode(code);
}
for (let code = 0x30; code <= 0x39; code += 1) {
  LOGICAL_KEYS[code] = String.fromCharCode(code);
}
for (let index = 1; index <= 24; index += 1) {
  // Flutter logical key ids for F1..F24 start at 0x0010000000A.
  LOGICAL_KEYS[0x00100000000 + 0x0a + index - 1] = `F${index}`;
}

function parseBinding(storageValue) {
  if (typeof storageValue !== 'string' || !storageValue) return null;
  if (LEGACY_ACCELERATORS[storageValue]) {
    const accelerator = LEGACY_ACCELERATORS[storageValue];
    const parts = accelerator.split('+');
    const key = parts.pop();
    return {
      key,
      control: parts.includes('Control'),
      alt: parts.includes('Alt'),
      shift: parts.includes('Shift'),
      meta: parts.includes('Meta'),
    };
  }

  const parts = storageValue.split(':');
  if (parts.length !== 5) return null;
  const keyId = Number.parseInt(parts[0], 16);
  if (!Number.isFinite(keyId)) return null;
  return {
    key: LOGICAL_KEYS[keyId] || null,
    shift: parts[1] === '1',
    control: parts[2] === '1',
    alt: parts[3] === '1',
    meta: parts[4] === '1',
    keyId,
  };
}

function isFKey(key, keyId) {
  if (typeof key === 'string' && /^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return true;
  return Number.isFinite(keyId) && keyId >= 0x0010000000b && keyId <= 0x00100000022;
}

function isSystemWideEligible(binding) {
  if (!binding) return false;
  if (binding.control || binding.alt || binding.shift || binding.meta) return true;
  return isFKey(binding.key, binding.keyId);
}

function toAccelerator(binding) {
  if (!binding || !binding.key) return null;
  const parts = [];
  if (binding.control) parts.push('Control');
  if (binding.alt) parts.push('Alt');
  if (binding.shift) parts.push('Shift');
  if (binding.meta) parts.push('Super');
  parts.push(binding.key);
  return parts.join('+');
}

class BossKeyHotkeys {
  constructor({ onTrigger }) {
    this.onTrigger = onTrigger;
    this.registered = null;
  }

  apply(storageValue) {
    this.unregister();
    const binding = parseBinding(storageValue);
    if (!isSystemWideEligible(binding)) return false;
    const accelerator = toAccelerator(binding);
    if (!accelerator) return false;
    try {
      const ok = globalShortcut.register(accelerator, () => this.onTrigger());
      if (ok) this.registered = accelerator;
      return ok;
    } catch {
      return false;
    }
  }

  unregister() {
    if (!this.registered) return;
    try {
      globalShortcut.unregister(this.registered);
    } catch {
      // ignore
    }
    this.registered = null;
  }
}

module.exports = {
  BossKeyHotkeys,
  parseBinding,
  toAccelerator,
  isSystemWideEligible,
  LEGACY_ACCELERATORS,
};
