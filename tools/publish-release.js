'use strict';

/**
 * Publishes a GitHub release and uploads the portable exe.
 * Auth comes from Git Credential Manager (the same credential git push uses).
 *
 * Usage:
 *   node tools/publish-release.js --tag v1.0.0 --title "E-Book-Read V1.0.0" \
 *        --notes docs/release-notes/v1.0.0.md [--asset dist/E-Book-Read.exe]
 *
 * Re-running the same tag updates the release notes; an already-uploaded asset
 * with the same name is left alone.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = 'sbit-clude/E_Book_Read';
const ROOT = path.join(__dirname, '..');

function parseArgs(argv) {
  const args = { tag: '', title: '', notes: '', asset: path.join(ROOT, 'dist', 'E-Book-Read.exe') };
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    const value = argv[index + 1];
    if (key === '--tag') { args.tag = value; index += 1; }
    else if (key === '--title') { args.title = value; index += 1; }
    else if (key === '--notes') { args.notes = value; index += 1; }
    else if (key === '--asset') { args.asset = value; index += 1; }
  }
  return args;
}

function getToken() {
  const cred = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
  });
  const token = /password=(.*)/.exec(cred)?.[1]?.trim();
  if (!token) throw new Error('no GitHub credential available from git credential manager');
  return token;
}

async function main() {
  const { tag, title, notes, asset } = parseArgs(process.argv.slice(2));
  if (!tag || !title || !notes) {
    console.error('usage: node tools/publish-release.js --tag vX.Y.Z --title "..." --notes file [--asset exe]');
    process.exit(1);
  }
  const token = getToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    'User-Agent': 'e-book-read-release',
    Accept: 'application/vnd.github+json',
  };
  const api = `https://api.github.com/repos/${REPO}`;
  const body = fs.readFileSync(path.resolve(ROOT, notes), 'utf8');

  let release = null;
  const existing = await fetch(`${api}/releases/tags/${encodeURIComponent(tag)}`, { headers });
  if (existing.ok) release = await existing.json();

  if (release) {
    const response = await fetch(`${api}/releases/${release.id}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: title, body, draft: false, prerelease: false }),
    });
    release = await response.json();
    if (!response.ok) throw new Error(`update failed: ${response.status} ${JSON.stringify(release)}`);
    console.log('updated release', release.id);
  } else {
    const response = await fetch(`${api}/releases`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, target_commitish: 'master', name: title, body, draft: false, prerelease: false }),
    });
    release = await response.json();
    if (!response.ok) throw new Error(`create failed: ${response.status} ${JSON.stringify(release)}`);
    console.log('created release', release.id);
  }

  const assetsResponse = await fetch(`${api}/releases/${release.id}/assets`, { headers });
  const assets = await assetsResponse.json();
  const already = Array.isArray(assets) ? assets.find((item) => item.name === path.basename(asset)) : null;
  if (already) {
    console.log('asset already uploaded:', already.name, already.size, already.browser_download_url);
  } else if (fs.existsSync(asset)) {
    console.log('uploading', asset, fs.statSync(asset).size, 'bytes');
    const upload = await fetch(
      `https://uploads.github.com/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(path.basename(asset))}`,
      { method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body: fs.readFileSync(asset) },
    );
    const uploaded = await upload.json();
    if (!upload.ok) throw new Error(`upload failed: ${upload.status} ${JSON.stringify(uploaded)}`);
    console.log('uploaded:', uploaded.name, uploaded.size, uploaded.browser_download_url);
  }

  console.log('release:', release.html_url);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
