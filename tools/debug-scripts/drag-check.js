(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 40; i += 1) {
    if (window.__debugSummary) { const s = window.__debugSummary(); if (s.book && s.lines > 2) break; }
    await wait(500);
  }
  const api = window.readerApi;
  const before = await api.getBounds();
  const surface = document.getElementById('reader-surface');
  const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', screenX: x, screenY: y, clientX: 200, clientY: 100 });
  surface.dispatchEvent(pe('pointerdown', 400, 300));
  await wait(120);
  window.dispatchEvent(pe('pointermove', 450, 330));
  await wait(150);
  window.dispatchEvent(pe('pointermove', 480, 360));
  await wait(350);
  const after = await api.getBounds();
  window.dispatchEvent(pe('pointerup', 480, 360));
  await wait(200);
  return JSON.stringify({ before, after, dx: after.x - before.x, dy: after.y - before.y, sameSize: after.width === before.width && after.height === before.height, errors: window.__errors }, null, 2);
})()
