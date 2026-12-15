(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await window.readerApi.setBounds({ width: 900, height: 460 });
  await wait(400);
  await window.__debugOpenBook('D:\\mapleleaf\\ai\\e_book_exe\\_testdata\\books\\sample.epub');
  await wait(600);
  const lines = window.__debugLines(0, 40);
  const title = lines.find((line) => line.kind === 'title');
  window.__debugJump(title ? title.index : 0);
  await wait(700);
  return JSON.stringify({ size: [innerWidth, innerHeight], title: title || null });
})()
