// Makes the files people download:  node scripts/build.mjs
//   release/tab-to-chat-connector.zip   Everything: Chrome, VS Code and Claude app, with a guide
//   release/tab-to-chat-connector.mcpb  Add-on for the Claude app
//   release/chrome-web-store.zip     Chrome extension only, ready for the store
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p));
const list = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => /\.(js|png)$/.test(f)).sort().map((f) => `${dir}/${f}`);

// Only what Chrome needs. Tests and the VS Code source stay out.
const chrome = ['manifest.json', 'background.js', 'chat.js', 'sidepanel.html', 'sidepanel.css', 'sidepanel.js', 'LICENSE', ...list('lib'), ...list('icons')];
const vsix = 'vscode/tab-to-chat-connector-vscode.vsix';

const versions = ['manifest.json', 'package.json', 'vscode/package.json', 'claude-app/manifest.json'].map((f) => JSON.parse(read(f)).version);
if (new Set(versions).size > 1) throw new Error(`Versions differ: ${versions.join(', ')}`);

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (data) => { let c = 0xffffffff; for (const b of data) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(entries) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, data] of entries) {
    const file = Buffer.from(name);
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0);            // version needed
    info.writeUInt16LE(0x0800, 2);        // names are UTF-8
    info.writeUInt16LE(8, 4);             // deflate
    info.writeUInt16LE(0x5c21, 8);        // fixed date, so equal files give an equal zip
    info.writeUInt32LE(crc32(data), 10);
    info.writeUInt32LE(packed.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(file.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), info, file, packed);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((0o100644 << 16) >>> 0, 6);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 3]), info, tail, file);
    at += 30 + file.length + packed.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

fs.mkdirSync(path.join(root, 'release'), { recursive: true });
const save = (name, entries) => {
  fs.writeFileSync(path.join(root, 'release', name), zip(entries));
  console.log(`release/${name}: ${entries.length} files`);
  return fs.readFileSync(path.join(root, 'release', name));
};

// An .mcpb file is a zip with the manifest at the top.
const claude = save('tab-to-chat-connector.mcpb', [
  ['manifest.json', read('claude-app/manifest.json')], ['icon.png', read('claude-app/icon.png')], ['LICENSE', read('LICENSE')],
  ...['claude-app/index.cjs', 'vscode/server.js', 'vscode/client.js'].map((f) => [f, read(f)]),
]);

const top = 'tab-to-chat-connector';
save('tab-to-chat-connector.zip', [
  [`${top}/INSTALL.txt`, Buffer.from(read('scripts/INSTALL.txt').toString().replace(/\r?\n/g, '\r\n'))],
  [`${top}/tab-to-chat-connector-vscode.vsix`, read(vsix)],
  [`${top}/tab-to-chat-connector.mcpb`, claude],
  ...chrome.map((f) => [`${top}/chrome-extension/${f}`, read(f)]),
]);
save('chrome-web-store.zip', chrome.map((f) => [f, read(f)]));
