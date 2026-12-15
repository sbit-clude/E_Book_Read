(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await window.readerApi.setBounds({ width: 900, height: 460 });
  await wait(400);
  await window.__debugOpenBook('D:\\mapleleaf\\ai\\e_book_exe\\_testdata\\books\\sample.epub');
  await wait(600);
  const summary = window.__debugSummary();
  window.__debugJump(summary.firstImageIndex);
  await wait(600);
  const img = document.querySelector('img.rimg');
  if (img) img.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  await wait(500);
  return JSON.stringify({ size: [innerWidth, innerHeight], overlay: !document.getElementById('image-overlay').classList.contains('hidden') });
})()
