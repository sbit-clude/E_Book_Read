(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.readerApi;
  const exported = Object.keys(api).sort();

  // Drop handler with an empty transfer must surface the "no files" toast.
  const dropEvent = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(dropEvent, 'dataTransfer', {
    value: { files: [] },
  });
  window.dispatchEvent(dropEvent);
  await wait(300);
  const dropToast = document.querySelector('.toast')?.textContent || '';

  // The drag overlay must appear and disappear with dragenter / dragleave.
  window.dispatchEvent(new Event('dragenter', { bubbles: true, cancelable: true }));
  await wait(150);
  const overlayVisible = !document.getElementById('drop-hint').classList.contains('hidden');
  window.dispatchEvent(new Event('dragleave', { bubbles: true, cancelable: true }));
  await wait(150);
  const overlayHidden = document.getElementById('drop-hint').classList.contains('hidden');

  const paths = await api.getPaths();
  const bounds = await api.getBounds();

  return JSON.stringify(
    {
      apiKeys: exported,
      hasGetPathForFile: typeof api.getPathForFile === 'function',
      syntheticPath: api.getPathForFile(new File(['x'], 'x.txt')),
      dropToast,
      overlayVisible,
      overlayHidden,
      releasesUrl: paths.releasesUrl,
      bounds,
      errors: window.__errors,
    },
    null,
    2,
  );
})()
