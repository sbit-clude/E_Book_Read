(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 40; i += 1) {
    if (window.__debugSummary) { const s = window.__debugSummary(); if (s.book && s.lines > 2) break; }
    await wait(500);
  }
  const summary = window.__debugSummary();
  const target = summary.firstImageIndex;
  const jumped = window.__debugJump(target);
  await wait(700);
  const items = Array.from(document.querySelectorAll('#reader-text .rline')).map((el) => el.className + '|' + Math.round(el.getBoundingClientRect().height) + '|' + (el.textContent || '').slice(0, 10));
  const img = document.querySelector('img.rimg');
  return JSON.stringify({ jumped, items, img: img ? { w: Math.round(img.getBoundingClientRect().width), h: Math.round(img.getBoundingClientRect().height), natural: img.naturalWidth + 'x' + img.naturalHeight } : null, errors: window.__errors }, null, 2);
})()
