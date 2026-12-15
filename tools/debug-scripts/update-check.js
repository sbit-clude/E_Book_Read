(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(1500);
  const result = await window.readerApi.checkLatestVersion();
  const paths = await window.readerApi.getPaths();
  return JSON.stringify({ result, releasesUrl: paths.releasesUrl, issuesUrl: paths.issuesUrl, version: window.__debugSummary ? 'ready' : 'no-debug' });
})()
