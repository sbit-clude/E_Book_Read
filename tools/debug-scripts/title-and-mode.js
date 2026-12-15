(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 40; i += 1) {
    if (window.__debugSummary) { const s = window.__debugSummary(); if (s.book && s.lines > 2) break; }
    await wait(500);
  }
  const lines = window.__debugLines(0, 400);
  const titleLine = lines.find((l) => l.kind === 'title');
  const headingLine = lines.find((l) => l.kind === 'heading');
  let titleShot = null;
  if (titleLine) {
    window.__debugJump(titleLine.index);
    await wait(500);
    const t = document.querySelector('#reader-text .rline.kind-title, #reader-text .rline.kind-heading');
    titleShot = t ? { cls: t.className, color: t.style.color, size: t.style.fontSize, weight: t.style.fontWeight, text: t.textContent.slice(0, 20) } : null;
  }
  const heightBefore = innerHeight;
  const surface = document.getElementById('reader-surface');
  const bodyLine = document.querySelector('#reader-text .rline.kind-body') || document.querySelector('#reader-text .rline:not(.kind-image)');
  if (bodyLine) bodyLine.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  await wait(900);
  const oneLine = { w: innerWidth, h: innerHeight, count: document.querySelectorAll('#reader-text .rline').length, text: document.getElementById('reader-text').textContent.slice(0, 20) };
  const oneLineEl = document.querySelector('#reader-text .rline');
  if (oneLineEl) oneLineEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  await wait(900);
  return JSON.stringify({ titleLine, headingLine, titleShot, heightBefore, oneLine, backTo: { w: innerWidth, h: innerHeight, count: document.querySelectorAll('#reader-text .rline').length }, errors: window.__errors }, null, 2);
})()
