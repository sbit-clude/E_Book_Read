'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const root = path.resolve(__dirname, '..');
const test = path.join(root, '_testdata');
const libSrc = path.join(process.env.APPDATA, 'CheatReader', 'library');
const prefsSrc = path.join(process.env.APPDATA, 'com.example', 'cheatreader', 'shared_preferences.json');
const libDst = path.join(test, 'library2');
const prefsDst = path.join(test, 'prefs2');

fs.mkdirSync(libDst, { recursive: true });
fs.mkdirSync(prefsDst, { recursive: true });

const bookshelf = JSON.parse(fs.readFileSync(path.join(libSrc, 'bookshelf.json'), 'utf8'));
for (const book of bookshelf) {
  if (book.storedFilePath && fs.existsSync(book.storedFilePath)) {
    const name = path.basename(book.storedFilePath);
    fs.copyFileSync(book.storedFilePath, path.join(libDst, name));
    book.storedFilePath = path.join(libDst, name);
  }
  delete book.imageScanVersion;
}
fs.writeFileSync(path.join(libDst, 'bookshelf.json'), JSON.stringify(bookshelf), 'utf8');
if (fs.existsSync(prefsSrc)) {
  fs.copyFileSync(prefsSrc, path.join(prefsDst, 'shared_preferences.json'));
}
console.log('prepared', path.join(libDst, 'bookshelf.json'));
console.log(JSON.stringify(bookshelf, null, 2));
