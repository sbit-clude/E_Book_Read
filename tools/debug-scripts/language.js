(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const q = (selector) => document.querySelector(selector);
  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const surface = () => document.getElementById('reader-surface');
  const firstLine = () => document.getElementById('reader-text').textContent.split('\n')[0];

  const demoBefore = firstLine();

  surface().dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
  );
  await wait(1300);

  // Language segmented control is the 3rd one in the settings section.
  const segments = all('.m3-segmented')[2];
  const englishButton = segments.querySelectorAll('button')[2];
  englishButton.click();
  await wait(700);
  const demoAfterEnglish = firstLine();
  const panelTitle = q('.panel-title')?.textContent || '';
  const importLabel = all('.m3-btn-filled span')[0]?.textContent || '';

  const segmentsAfter = all('.m3-segmented')[2];
  segmentsAfter.querySelectorAll('button')[1].click();
  await wait(700);
  const demoAfterChinese = firstLine();
  const panelTitleChinese = q('.panel-title')?.textContent || '';

  document.getElementById('panel-backdrop').click();
  await wait(600);

  return JSON.stringify(
    {
      demoBefore,
      demoAfterEnglish,
      demoAfterChinese,
      panelTitle,
      panelTitleChinese,
      importLabel,
      errors: window.__errors,
    },
    null,
    2,
  );
})()
