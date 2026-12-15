'use strict';

// One-off helper: update the release notes (and upload the exe if missing).
// Token comes from Git Credential Manager.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repo = 'sbit-clude/E_Book_Read';
const releaseId = String(process.argv[2] || '');
const notesFile = process.argv[3] || path.join(__dirname, '..', '_reference', 'release-notes-v1.0.0.md');
const assetFile = process.argv[4] || path.join(__dirname, '..', 'dist', 'E-Book-Read.exe');

const cred = execFileSync('git', ['credential', 'fill'], {
  input: 'protocol=https\nhost=github.com\n\n',
  encoding: 'utf8',
});
const token = /password=(.*)/.exec(cred)?.[1]?.trim();
if (!token) throw new Error('no GitHub credential');

const headers = {
  Authorization: `Bearer ${token}`,
  'User-Agent': 'e-book-read-release',
  Accept: 'application/vnd.github+json',
};

async function main() {
  const notes = fs.readFileSync(notesFile, 'utf8');
  let id = releaseId;
  if (!id) {
    const existing = await fetch(`https://api.github.com/repos/${repo}/releases`, { headers });
    const list = await existing.json();
    id = String(list[0]?.id || '');
  }
  if (!id) throw new Error('no release id');
  let response = await fetch(`https://api.github.com/repos/${repo}/releases/${id}`, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'E-Book-Read V1.0.0', body: notes, draft: false, prerelease: false }),
  });
  console.log('PATCH', response.status, (await response.text()).slice(0, 200));

  response = await fetch(`https://api.github.com/repos/${repo}/releases/${id}/assets`, { headers });
  const assets = await response.json();
  const exists = assets.some((asset) => asset.name === 'E-Book-Read.exe');
  if (exists) {
    console.log('asset already uploaded');
  } else {
    const stat = fs.statSync(assetFile);
    console.log('uploading', assetFile, stat.size, 'bytes');
    const upload = await fetch(
      `https://uploads.github.com/repos/${repo}/releases/${id}/assets?name=E-Book-Read.exe`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/octet-stream' },
        body: fs.readFileSync(assetFile),
      },
    );
    const text = await upload.text();
    console.log('UPLOAD', upload.status, text.slice(0, 300));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
