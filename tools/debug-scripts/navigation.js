(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = () => document.getElementById('reader-text').textContent;
  const fire = (target, type, init) => target.dispatchEvent(new (init && init.cls ? init.cls : Event)(type, Object.assign({ bubbles: true, cancelable: true }, init && init.props)));

  const before = text();
  fire(window, 'wheel', { cls: WheelEvent, props: { deltaY: 120 } });
  await wait(350);
  const afterWheel = text();

  fire(window, 'keydown', { cls: KeyboardEvent, props: { key: 'ArrowDown' } });
  await wait(250);
  const afterKey = text();

  fire(window, 'keydown', { cls: KeyboardEvent, props: { key: 'PageDown' } });
  await wait(500);
  const afterPage = text();

  const sizeBeforeToggle = [innerWidth, innerHeight];
  fire(document.getElementById('reader-surface'), 'dblclick', { cls: MouseEvent });
  await wait(700);
  const afterDoubleClick = text();
  const sizeAfterToggle = [innerWidth, innerHeight];

  return JSON.stringify(
    {
      wheelMoved: before !== afterWheel,
      keyMoved: afterWheel !== afterKey,
      pageMoved: afterKey !== afterPage,
      wheelFirstLine: afterWheel.split('\n')[0],
      keyFirstLine: afterKey.split('\n')[0],
      sizeBeforeToggle,
      sizeAfterToggle,
      oneLine: afterDoubleClick.split('\n').length === 1,
      oneLineText: afterDoubleClick,
      errors: window.__errors,
    },
    null,
    2,
  );
})()
