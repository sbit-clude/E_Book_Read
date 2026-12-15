(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 40; i += 1) {
    if (window.__debugSummary) { const s = window.__debugSummary(); if (s.book && s.lines > 2) break; }
    await wait(500);
  }
  const api = window.readerApi;
  const surface = document.getElementById('reader-surface');
  const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', screenX: x, screenY: y, clientX: 200, clientY: 100 });
  const sizes = [];
  let sx = 400, sy = 300;
  for (let round = 0; round < 5; round += 1) {
    surface.dispatchEvent(pe('pointerdown', sx, sy));
    await wait(100);
    window.dispatchEvent(pe('pointermove', sx + 20, sy + 10));
    await wait(120);
    window.dispatchEvent(pe('pointermove', sx + 30, sy + 15));
    await wait(250);
    window.dispatchEvent(pe('pointerup', sx + 30, sy + 15));
    await wait(150);
    const b = await api.getBounds();
    sizes.push(`${b.width}x${b.height}@${b.x},${b.y}`);
    sx += 30; sy += 15;
  }
  return JSON.stringify({ sizes, errors: window.__errors }, null, 2);
})()
