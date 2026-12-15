(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const q = (selector) => document.querySelector(selector);
  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const surface = () => document.getElementById('reader-surface');
  const summary = () => q('.position-line-summary')?.textContent || '';
  const readerText = () => document.getElementById('reader-text').textContent;

  surface().dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
  );
  await wait(1300);
  const openedAt = [innerWidth, innerHeight];

  const rows = all('.jump-row');
  const lineInput = rows[0].querySelector('input');
  lineInput.value = '500';
  rows[0].querySelector('.jump-go').click();
  await wait(450);
  const afterJump = summary();
  const readerAfterJump = readerText().split('\n')[0];

  const searchRow = rows[3];
  const searchInput = searchRow.querySelector('input');
  searchInput.value = '金山';
  const searchButtons = searchRow.querySelectorAll('button');
  searchButtons[1].click();
  await wait(500);
  const afterSearch = summary();

  const toggleAuto = all('.m3-switch input')[9];
  const autoBefore = toggleAuto.checked;
  toggleAuto.click();
  await wait(400);
  const autoAfter = all('.m3-switch input')[9].checked;

  document.getElementById('panel-backdrop').click();
  await wait(800);
  const closedAt = [innerWidth, innerHeight];
  const panelHidden = document.getElementById('panel-layer').classList.contains('hidden');

  const hideResult = await window.readerApi.toggleBossKey();
  await wait(300);
  const restoreResult = await window.readerApi.toggleBossKey();
  await wait(300);

  return JSON.stringify(
    {
      openedAt,
      afterJump,
      readerAfterJump,
      afterSearch,
      autoBefore,
      autoAfter,
      closedAt,
      panelHidden,
      bossHidden: hideResult?.hidden,
      bossRestored: restoreResult?.hidden,
      errors: window.__errors,
    },
    null,
    2,
  );
})()
