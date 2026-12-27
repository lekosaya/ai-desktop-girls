'use strict';

/* Renders assets/icon.svg with Electron's Chromium engine and exports:
   - assets/icon.png  (512 x 512)
   - assets/icon.ico  (16, 24, 32, 48, 64, 128, 256 â€” PNG compressed)
   Usage:  electron scripts/icon-app   (or the packaged exe with this script)
*/

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'assets');
const SIZE = 512;

function buildIco(entries) {
  // ICONDIR (6 bytes) + ICONDIRENTRY * n (16 bytes each) + image data
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);           // reserved
  header.writeUInt16LE(1, 2);           // type: icon
  header.writeUInt16LE(entries.length, 4);

  let offset = 6 + entries.length * 16;
  const dir = [];
  const data = [];
  for (const e of entries) {
    const b = Buffer.alloc(16);
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 0); // width  (0 = 256)
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 1); // height (0 = 256)
    b.writeUInt8(0, 2);                          // palette
    b.writeUInt8(0, 3);                          // reserved
    b.writeUInt16LE(1, 4);                       // color planes
    b.writeUInt16LE(32, 6);                      // bits per pixel
    b.writeUInt32LE(e.png.length, 8);            // size of image data
    b.writeUInt32LE(offset, 12);                 // offset of image data
    offset += e.png.length;
    dir.push(b);
    data.push(e.png);
  }
  return Buffer.concat([header, ...dir, ...data]);
}

app.whenReady().then(async () => {
  try {
    const svg = fs.readFileSync(path.join(ASSETS, 'icon.svg'), 'utf8');
    const html = '<!doctype html><html><head><meta charset="utf-8"><style>' +
      'html,body{margin:0;padding:0;background:transparent;overflow:hidden}' +
      'svg{display:block;width:' + SIZE + 'px;height:' + SIZE + 'px}</style></head><body>' + svg + '</body></html>';

    const win = new BrowserWindow({
      width: SIZE, height: SIZE, show: false, frame: false, transparent: true,
      backgroundColor: '#00000000', webPreferences: { offscreen: true, backgroundThrottling: false },
    });
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((r) => setTimeout(r, 700));
    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    fs.writeFileSync(path.join(ASSETS, 'icon.png'), png);

    const sizes = [16, 24, 32, 48, 64, 128, 256];
    const entries = sizes.map((size) => ({
      size,
      png: image.resize({ width: size, height: size, quality: 'best' }).toPNG(),
    }));
    fs.writeFileSync(path.join(ASSETS, 'icon.ico'), buildIco(entries));

    console.log('icon.png: ' + png.length + ' bytes (' + image.getSize().width + 'x' + image.getSize().height + ')');
    console.log('icon.ico: ' + entries.map((e) => e.size).join(',') + ' (' + fs.statSync(path.join(ASSETS, 'icon.ico')).size + ' bytes)');
    win.destroy();
  } catch (err) {
    console.error('Failed to render icon:', err);
    process.exitCode = 1;
  }
  app.quit();
});

