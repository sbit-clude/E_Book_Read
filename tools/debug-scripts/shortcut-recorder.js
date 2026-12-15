(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const surface = () => document.getElementById('reader-surface');
  const labels = () => Array.from(document.querySelectorAll('.shortcut-button span')).map((node) => node.textContent);
  const readerText = () => document.getElementById('reader-text').textContent;

  surface().dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
  );
  await wait(1300);

  const before = labels();
  const firstButton = document.querySelectorAll('.shortcut-button')[0];
  firstButton.click();
  await wait(150);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
  await wait(500);
  const afterRebind = labels();

  // Conflict: try to bind "next line" to the key already used by "toggle mode" (keyM).
  const firstButtonAgain = document.querySelectorAll('.shortcut-button')[0];
  firstButtonAgain.click();
  await wait(150);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
  await wait(500);
  const afterConflict = labels();
  const toastText = document.querySelector('.toast')?.textContent || '';

  document.getElementById('panel-backdrop').click();
  await wait(700);

  const beforeNav = readerText().split('\n')[0];
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
  await wait(300);
  const afterNav = readerText().split('\n')[0];

  return JSON.stringify(
    {
      before,
      afterRebind,
      afterConflict,
      toastText,
      keyboardStillWorks: beforeNav !== afterNav,
      beforeNav,
      afterNav,
      errors: window.__errors,
    },
    null,
    2,
  );
})()
