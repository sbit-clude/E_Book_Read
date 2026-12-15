(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (window.__debugSummary) {
      const summary = window.__debugSummary();
      if (summary.book && summary.lines > 2) break;
    }
    await wait(500);
  }
  const summary = window.__debugSummary();
  let jumped = null;
  if (summary.firstImageIndex >= 0) {
    const target = Math.max(0, summary.firstImageIndex - 1);
    jumped = window.__debugJump(target);
    await wait(600);
  }
  const pageLines = Array.from(document.querySelectorAll('#reader-text .rline')).map(
    (el) =>
      `${el.className.replace('rline ', '')}|${(el.textContent || '').slice(0, 14)}|${Math.round(
        el.getBoundingClientRect().height,
      )}`,
  );
  return JSON.stringify(
    {
      summary,
      jumped,
      pageLines,
      titleColors: Array.from(document.querySelectorAll('.kind-title, .kind-heading')).map(
        (el) => `${el.className}:${el.style.color}:${el.style.fontSize}:${el.style.fontWeight}`,
      ),
      errors: window.__errors,
    },
    null,
    2,
  );
})()
