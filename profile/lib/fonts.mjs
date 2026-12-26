import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

const FONT_400_PATH = path.join(
  ROOT,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'
);
const FONT_700_PATH = path.join(
  ROOT,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'
);

let raw400Promise = null;
let raw700Promise = null;
const subsetCache = new Map();

function loadRawFonts() {
  if (!raw400Promise) raw400Promise = fs.readFile(FONT_400_PATH);
  if (!raw700Promise) raw700Promise = fs.readFile(FONT_700_PATH);
  return Promise.all([raw400Promise, raw700Promise]);
}

function uniqueChars(text) {
  return Array.from(new Set(String(text || '') + ' ')).sort().join('');
}

export async function buildEmbeddedFontCss(regularText, boldText = '') {
  const [buf400, buf700] = await loadRawFonts();
  const blocks = [];

  const regChars = uniqueChars(regularText);
  if (regChars.trim().length > 0) {
    const key = `400:${regChars}`;
    let b64 = subsetCache.get(key);
    if (!b64) {
      const sub = await subsetFont(buf400, regChars, { targetFormat: 'woff2' });
      b64 = Buffer.from(sub).toString('base64');
      subsetCache.set(key, b64);
    }
    blocks.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${b64}) format('woff2');}`
    );
  }

  const boldChars = uniqueChars(boldText);
  if (boldChars.trim().length > 0) {
    const key = `700:${boldChars}`;
    let b64 = subsetCache.get(key);
    if (!b64) {
      const sub = await subsetFont(buf700, boldChars, { targetFormat: 'woff2' });
      b64 = Buffer.from(sub).toString('base64');
      subsetCache.set(key, b64);
    }
    blocks.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;src:url(data:font/woff2;base64,${b64}) format('woff2');}`
    );
  }

  return blocks.join('\n');
}
