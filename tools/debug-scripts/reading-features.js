(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const heightBefore = innerHeight;
  const result = await window.__debugOpenBook(
    'D:\\mapleleaf\\ai\\e_book_exe\\_testdata\\books\\sample.epub',
  );
  await wait(900);
  const lines = Array.from(document.querySelectorAll('#reader-text .rline')).map(
    (el) => `${el.className.replace('rline ', '')}|${(el.textContent || '').slice(0, 16)}`,
  );
  const img = document.querySelector('img.rimg');
  const imgInfo = img
    ? {
        src: img.src,
        natural: `${img.naturalWidth}x${img.naturalHeight}`,
        css: `${Math.round(img.getBoundingClientRect().width)}x${Math.round(img.getBoundingClientRect().height)}`,
      }
    : null;
  let overlayOpened = false;
  if (img) {
    img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await wait(350);
    overlayOpened = !document.getElementById('image-overlay').classList.contains('hidden');
  }
  const heightAfter = innerHeight;
  const title = document.querySelector('.kind-title');
  const titleStyle = title
    ? {
        color: title.style.color,
        size: title.style.fontSize,
        weight: title.style.fontWeight,
      }
    : null;
  return JSON.stringify(
    {
      result,
      lines,
      img: imgInfo,
      overlayOpened,
      heightBefore,
      heightAfter,
      titleStyle,
      progressWidth: document.getElementById('reading-progress-fill').style.width,
      errors: window.__errors,
    },
    null,
    2,
  );
})()
