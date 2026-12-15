(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  document.getElementById('reader-surface').dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }),
  );
  await wait(1200);

  const layer = document.getElementById('panel-layer');
  const dialog = document.getElementById('panel-dialog');
  const rect = dialog.getBoundingClientRect();
  const open = !layer.classList.contains('hidden');

  // Change one setting through the real control: toggle "reading animation".
  const switches = Array.from(document.querySelectorAll('.m3-switch input'));
  const before = switches.map((input) => input.checked);

  return JSON.stringify(
    {
      panelOpen: open,
      windowSize: [innerWidth, innerHeight],
      dialogRect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)],
      switchCount: switches.length,
      switchStates: before,
      segmentedCount: document.querySelectorAll('.m3-segmented').length,
      sliderCount: document.querySelectorAll('.m3-slider').length,
      shortcutRows: document.querySelectorAll('.shortcut-row').length,
      bookTiles: document.querySelectorAll('.m3-book-tile').length,
      errors: window.__errors,
    },
    null,
    2,
  );
})()
