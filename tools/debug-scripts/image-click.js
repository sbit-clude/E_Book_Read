(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const result = await window.__debugOpenBook('D:\\mapleleaf\\ai\\e_book_exe\\_testdata\\books\\sample.epub');
  await wait(600);
  const summary = window.__debugSummary();
  window.__debugJump(summary.firstImageIndex);
  await wait(600);
  const img = document.querySelector('img.rimg');
  const heightBefore = innerHeight;
  const pe = (type, buttons) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, pointerId: 9, pointerType: 'mouse', screenX: 450, screenY: 300, clientX: 380, clientY: 120 });
  img.dispatchEvent(pe('pointerdown', 1));
  await wait(60);
  window.dispatchEvent(pe('pointerup', 0));
  await wait(80);
  const overlay = document.getElementById('image-overlay');
  const openedByClick = !overlay.classList.contains('hidden');
  // second click of a double-click arrives quickly and lands on the overlay
  overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  await wait(60);
  const stillOpenAfterFastSecondClick = !overlay.classList.contains('hidden');
  await wait(400);
  overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  await wait(200);
  const closedByClick = overlay.classList.contains('hidden');
  return JSON.stringify({
    result,
    openedByClick,
    stillOpenAfterFastSecondClick,
    closedByClick,
    heightBefore,
    heightAfter: innerHeight,
    errors: window.__errors,
  }, null, 2);
})()
