(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(2600);
  const api = window.readerApi;
  const before = await api.getBounds();
  const handle = document.querySelector('.resize-handle.edge-right');
  const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 7, pointerType: 'mouse', screenX: x, screenY: y, clientX: 400, clientY: 150 });
  handle.dispatchEvent(pe('pointerdown', 500, 300));
  await wait(150);
  window.dispatchEvent(pe('pointermove', 560, 300));
  await wait(250);
  window.dispatchEvent(pe('pointermove', 600, 330));
  await wait(300);
  window.dispatchEvent(pe('pointerup', 600, 330));
  await wait(250);
  const after = await api.getBounds();
  const surface = document.getElementById('reader-surface');
  surface.dispatchEvent(pe('pointerdown', 400, 300));
  await wait(150);
  window.dispatchEvent(pe('pointermove', 440, 320));
  await wait(250);
  window.dispatchEvent(pe('pointerup', 440, 320));
  await wait(250);
  const afterDrag = await api.getBounds();
  return JSON.stringify({ before, after, afterDrag, resized: after.width !== before.width || after.height !== before.height, dragKeptSize: afterDrag.width === after.width && afterDrag.height === after.height, errors: window.__errors }, null, 2);
})()
