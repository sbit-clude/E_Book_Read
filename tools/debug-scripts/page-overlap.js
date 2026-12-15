(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 40; i += 1) {
    if (window.__debugSummary) { const s = window.__debugSummary(); if (s.book && s.lines > 2) break; }
    await wait(500);
  }
  // jump to a text page in the middle
  window.__debugJump(300);
  await wait(500);
  const read = () => Array.from(document.querySelectorAll('#reader-text .rline')).map((el) => el.className + '|' + (el.textContent || '').slice(0, 12));
  const before = read();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown' }));
  await wait(900);
  const after = read();
  return JSON.stringify({ beforeCount: before.length, afterCount: after.length, beforeLast: before[before.length - 1], afterFirst: after[0], overlapOk: before[before.length - 1] === after[0], errors: window.__errors }, null, 2);
})()
