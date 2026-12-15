(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 40; i += 1) {
    if (window.__debugSummary) { const s = window.__debugSummary(); if (s.book && s.lines > 2) break; }
    await wait(500);
  }
  const summary = window.__debugSummary();
  const around = window.__debugLines(Math.max(0, summary.firstImageIndex - 3), 6);
  const jumped = window.__debugJump(Math.max(0, summary.firstImageIndex - 1));
  await wait(600);
  const items = Array.from(document.querySelectorAll('#reader-text .rline')).map((el) => el.className + '|' + Math.round(el.getBoundingClientRect().height) + '|' + (el.textContent || '').slice(0, 10));
  return JSON.stringify({ summary, around, jumped, items, errors: window.__errors }, null, 2);
})()
