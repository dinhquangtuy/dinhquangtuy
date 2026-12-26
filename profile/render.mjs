import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAvatarGrid } from './lib/avatar.mjs';
import { buildEmbeddedFontCss } from './lib/fonts.mjs';
import { renderIcon } from './lib/icons.mjs';
import { renderPixelTextMatrix } from './lib/pixel-font.mjs';
import { getSampleGitHubData } from './lib/sample-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT, 'README.md');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function n1(v) {
  const s = v.toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

// Compact rounded-square subpath for medium/large grids (10x10 languages, footer bar)
function roundedSqSubpath(x, y, size, r) {
  const rr = Math.min(r, size / 2);
  const inner = size - rr * 2;
  const i = n1(inner);
  const rv = n1(rr);
  return `M${n1(x + rr)},${n1(y)}h${i}q${rv},0 ${rv},${rv}v${i}q0,${rv} -${rv},${rv}h-${i}q-${rv},0 -${rv},-${rv}v-${i}q0,-${rv} ${rv},-${rv}z`;
}

// Fast axis-aligned square subpath for dense micro-grids (40x40 portrait, 53x11 name, 53x7 calendar):
// eliminates ~10,000 Bezier curve tessellations per frame in Chromium's SVG <img> CPU rasterizer
function fastSqSubpath(x, y, size) {
  const s = n1(size);
  return `M${n1(x)},${n1(y)}h${s}v${s}h-${s}z`;
}

function shortHash(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 7);
}

function formatNumber(n) {
  const num = Number(n || 0);
  if (num >= 10000) return `${(num / 1000).toFixed(1)}k`;
  return num.toLocaleString('en-US');
}

function formatDateShort(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function formatDateCompact(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${MONTHS[m - 1]} ${d}`;
}

function formatRange(start, end) {
  if (!start || !end) return 'No activity yet';
  if (start === end) return formatDateShort(start);
  const sy = start.slice(0, 4);
  const ey = end.slice(0, 4);
  if (sy === ey) {
    return `${formatDateCompact(start)} – ${formatDateShort(end)}`;
  }
  return `${formatDateShort(start)} – ${formatDateShort(end)}`;
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/);
  const lines = [];
  let current = '';
  let consumed = 0;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = current ? `${current} ${w}` : w;
    if (next.length <= maxChars) {
      current = next;
      consumed = i + 1;
    } else {
      if (lines.length === maxLines - 1) {
        break;
      }
      if (current) lines.push(current);
      current = w;
      consumed = i + 1;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (consumed < words.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    if (last.length > maxChars - 1) last = last.slice(0, maxChars - 1);
    lines[lines.length - 1] = `${last.replace(/[.,;:\s]+$/, '')}…`;
  }
  return lines;
}

function apportionLanguages(languages) {
  if (!languages?.length) {
    return [{ name: 'Code', squares: 100, percent: 100 }];
  }
  const top = languages.slice(0, 4).map((l) => ({ name: l.name, bytes: Number(l.bytes || l.percent || 0) }));
  const restBytes = languages.slice(4).reduce((acc, l) => acc + Number(l.bytes || l.percent || 0), 0);
  if (restBytes > 0) {
    top.push({ name: 'Other', bytes: restBytes });
  }
  const total = top.reduce((acc, item) => acc + item.bytes, 0) || 1;
  const exact = top.map((item) => {
    const raw = (item.bytes / total) * 100;
    return { ...item, floor: Math.floor(raw), rem: raw - Math.floor(raw) };
  });
  let sum = exact.reduce((acc, item) => acc + item.floor, 0);
  const order = exact.map((_, idx) => idx).sort((a, b) => exact[b].rem - exact[a].rem);
  for (let i = 0; i < 100 - sum; i++) {
    exact[order[i % order.length]].floor += 1;
  }
  const nonZero = exact.filter((item) => item.floor > 0);
  return nonZero.map((item) => ({
    name: item.name,
    squares: item.floor,
    percent: item.floor
  }));
}

function sampleBadge(xRight, yTop, t, isSample) {
  if (!isSample) return { svg: '', text: '' };
  const label = 'Sample data';
  const w = 96;
  const x = xRight - w;
  const svg = [
    `<g class="sample-badge">`,
    `<rect x="${x}" y="${yTop}" width="${w}" height="22" rx="5" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>`,
    `<text x="${x + w / 2}" y="${yTop + 14.5}" text-anchor="middle" font-size="10.5" font-weight="400" fill="${t.secondary}">${label}</text>`,
    `</g>`
  ].join('');
  return { svg, text: label };
}

function deterministicHash(r, c) {
  let h = (r * 374761393 + c * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) % 100;
}

async function wrapSvg({ width, height, title, t, css, body, regularText, boldText }) {
  const fontCss = await buildEmbeddedFontCss(regularText, boldText);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">`,
    `<title>${esc(title)}</title>`,
    `<style>`,
    fontCss,
    `text{font-family:'JetBrains Mono',monospace;}`,
    `.card-bg{fill:${t.card};stroke:${t.border};stroke-width:1;}`,
    css,
    `@media (prefers-reduced-motion:reduce){*{animation:none !important;transition:none !important;}.hold-vis{opacity:1 !important;transform:none !important;}.bg-noise{opacity:0.08 !important;}.sheen-bar{opacity:0 !important;}.git-branch{stroke-dashoffset:0 !important;}}`,
    `</style>`,
    `<rect class="card-bg" x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="16"/>`,
    body,
    `</svg>\n`
  ].join('\n');
}

/* =========================================================
 * 1. HEADER CARD (1280 x 420)
 * Performance: 1600+ squares merged into ~14 diagonal wave
 * <g> groups with compound <path> & pure opacity animations
 * (zero per-rect transform-box: fill-box CPU stalls!)
 * ========================================================= */
async function renderHeaderCard(config, avatarGrids, mode, t) {
  const W = 1280;
  const H = 420;
  const grid = mode === 'dark' ? avatarGrids.dark : avatarGrids.light;
  const shades = t.avatarShades;

  // Left 40x40 portrait grid grouped by (waveBucket -> shade -> single compound <path>)
  const pSize = 40;
  const pX0 = 36;
  const pY0 = 30;
  const pPitch = 9;
  const pRect = 7.4;
  const pBuckets = 14;

  const emptyPortraitD = [];
  const portraitWaves = Array.from({ length: pBuckets }, () => new Map());

  for (let r = 0; r < pSize; r++) {
    for (let c = 0; c < pSize; c++) {
      const shadeIdx = grid[r][c];
      const x = pX0 + c * pPitch;
      const y = pY0 + r * pPitch;
      const d = fastSqSubpath(x, y, pRect);
      if (shadeIdx === 0) {
        emptyPortraitD.push(d);
      } else {
        const b = Math.min(pBuckets - 1, Math.floor(((r + c) / (2 * (pSize - 1))) * pBuckets));
        const byShade = portraitWaves[b];
        if (!byShade.has(shadeIdx)) byShade.set(shadeIdx, []);
        byShade.get(shadeIdx).push(d);
      }
    }
  }

  const portraitMarkup = [];
  if (emptyPortraitD.length) {
    portraitMarkup.push(`<path d="${emptyPortraitD.join('')}" fill="${shades[0]}" opacity="0.65"/>`);
  }
  portraitWaves.forEach((byShade, b) => {
    if (!byShade.size) return;
    const paths = [];
    for (const [shadeIdx, parts] of byShade.entries()) {
      paths.push(`<path d="${parts.join('')}" fill="${shades[shadeIdx]}"/>`);
    }
    portraitMarkup.push(`<g class="pw hold-vis pw${b}">${paths.join('')}</g>`);
  });

  // Right 5x7 pixel font matrix inside a 53x11 contribution graph
  const pix = renderPixelTextMatrix(config.name);
  const cols = Math.max(53, pix.width + 6);
  const rows = 11;
  const nX0 = 440;
  const nY0 = 72;
  const nMaxW = 804;
  const nPitch = Math.min(15.2, nMaxW / cols);
  const nRect = Number((nPitch - 3).toFixed(1));
  const offsetCol = Math.floor((cols - pix.width) / 2);
  const offsetRow = Math.floor((rows - pix.height) / 2);

  const nameAccent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const namePeak = mode === 'dark' ? t.squares[3] : t.squares[4];

  const baseGridD = [];
  const noiseBuckets = 4;
  const noiseWaves = Array.from({ length: noiseBuckets }, () => new Map());
  const nameBuckets = 10;
  const nameWaves = Array.from({ length: nameBuckets }, () => ({ main: [], peak: [] }));
  const clipNameD = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = nX0 + c * nPitch;
      const y = nY0 + r * nPitch;
      const d = fastSqSubpath(x, y, nRect);
      baseGridD.push(d);

      const mr = r - offsetRow;
      const mc = c - offsetCol;
      const isName = mr >= 0 && mr < pix.height && mc >= 0 && mc < pix.width && pix.matrix[mr][mc];

      const h = deterministicHash(r + 7, c + 19);
      const randLevel = h < 44 ? 0 : h < 68 ? 1 : h < 86 ? 2 : 3;

      if (isName) {
        const nb = Math.min(nameBuckets - 1, Math.floor((c / Math.max(1, cols - 1)) * nameBuckets));
        if (r === offsetRow) nameWaves[nb].peak.push(d);
        else nameWaves[nb].main.push(d);
        clipNameD.push(d);
      } else if (randLevel > 0) {
        const gb = Math.min(noiseBuckets - 1, Math.floor(((r + c) / (rows + cols)) * noiseBuckets));
        if (!noiseWaves[gb].has(randLevel)) noiseWaves[gb].set(randLevel, []);
        noiseWaves[gb].get(randLevel).push(d);
      }
    }
  }

  const noiseMarkup = noiseWaves
    .map((byLvl, b) => {
      if (!byLvl.size) return '';
      const paths = [];
      for (const [lvl, parts] of byLvl.entries()) {
        paths.push(`<path d="${parts.join('')}" fill="${t.squares[lvl]}"/>`);
      }
      return `<g class="bg-noise gn${b}">${paths.join('')}</g>`;
    })
    .join('');

  const nameMarkup = nameWaves
    .map((group, b) => {
      if (!group.main.length && !group.peak.length) return '';
      const parts = [];
      if (group.main.length) parts.push(`<path d="${group.main.join('')}" fill="${nameAccent}"/>`);
      if (group.peak.length) parts.push(`<path d="${group.peak.join('')}" fill="${namePeak}"/>`);
      return `<g class="nw hold-vis nw${b}">${parts.join('')}</g>`;
    })
    .join('');

  const gridW = cols * nPitch;
  const gridH = rows * nPitch;

  const pDelays = Array.from({ length: pBuckets }, (_, i) => `.pw${i}{animation-delay:${(i * 0.09).toFixed(2)}s;}`).join('');
  const nDelays = Array.from({ length: nameBuckets }, (_, i) => `.nw${i}{animation-delay:${(0.85 + i * 0.11).toFixed(2)}s;}`).join('');
  const gDelays = Array.from({ length: noiseBuckets }, (_, i) => `.gn${i}{animation-delay:${(i * 0.08).toFixed(2)}s;}`).join('');

  const handleText = `@${config.username}`;
  const legendLess = 'Less';
  const legendMore = 'More';

  const css = `
    .pw{animation:pw-loop 12s ease-out infinite both;}
    .nw{animation:nw-loop 12s ease-out infinite both;}
    .bg-noise{opacity:.1;animation:noise-loop 12s ease-in-out infinite both;}
    .sheen-bar{opacity:0;animation:sheen-sweep 12s ease-in-out infinite;}
    .meta-fade{animation:meta-loop 12s ease-out infinite both;}
    ${pDelays}
    ${nDelays}
    ${gDelays}
    @keyframes pw-loop{
      0%{opacity:0;}
      6%,82%{opacity:1;}
      90%,100%{opacity:0;}
    }
    @keyframes noise-loop{
      0%,7%{opacity:.85;}
      16%,82%{opacity:.1;}
      91%,100%{opacity:.85;}
    }
    @keyframes nw-loop{
      0%,4%{opacity:.22;}
      11%,82%{opacity:1;}
      90%,100%{opacity:.22;}
    }
    @keyframes sheen-sweep{
      0%,23%{transform:translateX(${(nX0 - 220).toFixed(0)}px);opacity:0;}
      26%{opacity:.85;}
      38%{transform:translateX(${(nX0 + gridW + 100).toFixed(0)}px);opacity:.85;}
      41%,100%{transform:translateX(${(nX0 + gridW + 100).toFixed(0)}px);opacity:0;}
    }
    @keyframes meta-loop{
      0%,10%{opacity:0;}
      18%,83%{opacity:1;}
      92%,100%{opacity:0;}
    }
  `;

  const legX = 1094;
  const legY = 353;
  const legSquares = t.squares
    .map((c, idx) => `<rect x="${legX + 38 + idx * 14}" y="${legY - 10}" width="11" height="11" rx="2.2" fill="${c}"/>`)
    .join('');

  const body = `
    <defs>
      <clipPath id="name-clip">
        <path d="${clipNameD.join('')}"/>
      </clipPath>
      <linearGradient id="sheen-grad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
        <stop offset="50%" stop-color="#FFFFFF" stop-opacity="${mode === 'dark' ? '0.6' : '0.72'}"/>
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
      </linearGradient>
    </defs>

    <!-- Left 40x40 portrait matrix frame -->
    <rect x="28" y="22" width="374" height="374" rx="12" fill="${t.card}" stroke="${t.border}" stroke-width="1"/>
    ${portraitMarkup.join('')}

    <!-- Right top header line -->
    <rect x="${nX0}" y="38" width="9" height="9" rx="2" fill="${nameAccent}"/>
    <text x="${nX0 + 18}" y="47" font-size="13" font-weight="700" fill="${t.secondary}">${esc(handleText)}</text>
    <text x="1244" y="47" text-anchor="end" font-size="12" font-weight="400" fill="${t.secondary}">40x40 // contribution-grid</text>

    <!-- Pixel-font name matrix -->
    <path d="${baseGridD.join('')}" fill="${t.squares[0]}"/>
    ${noiseMarkup}
    ${nameMarkup}
    <g clip-path="url(#name-clip)">
      <rect class="sheen-bar" x="0" y="${(nY0 - 16).toFixed(0)}" width="150" height="${(gridH + 32).toFixed(0)}" fill="url(#sheen-grad)"/>
    </g>

    <!-- Role & Location -->
    <line x1="${nX0}" y1="268" x2="1244" y2="268" stroke="${t.border}" stroke-width="1"/>
    <g class="meta-fade hold-vis">
      <text x="${nX0}" y="314" font-size="19" font-weight="700" fill="${t.text}">${esc(config.role)}</text>
      <g transform="translate(${nX0},340)" fill="none" stroke="${nameAccent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M8 14s5-4.3 5-8a5 5 0 1 0-10 0c0 3.7 5 8 5 8Z"/>
        <circle cx="8" cy="6" r="1.7"/>
      </g>
      <text x="${nX0 + 24}" y="353" font-size="15" font-weight="400" fill="${t.secondary}">${esc(config.location)}</text>
      <text x="${legX + 30}" y="${legY}" text-anchor="end" font-size="11.5" font-weight="400" fill="${t.secondary}">${legendLess}</text>
      ${legSquares}
      <text x="${legX + 114}" y="${legY}" font-size="11.5" font-weight="400" fill="${t.secondary}">${legendMore}</text>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — ${config.role}`,
    t,
    css,
    body,
    regularText: `${config.location} 40x40 // contribution-grid ${legendLess} ${legendMore}`,
    boldText: `${handleText} ${config.role}`
  });
}

/* ===========================
 * 2. ABOUT CARD (1280 x 276)
 * =========================== */
async function renderAboutCard(config, mode, t) {
  const W = 1280;
  const H = 276;
  const commits = (config.about || []).slice(0, 4);
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const nodeShades = [t.squares[4], t.squares[3], t.squares[2], t.squares[1]];

  const startY = 92;
  const rowStep = 48;
  const branchX = 52;
  const lineLen = Math.max(1, (commits.length - 1) * rowStep);

  let regularText = '$ git log --graph --oneline -n 4 main ';
  let boldText = 'ABOUT (HEAD -> main) ';

  const rowsMarkup = commits
    .map((item, idx) => {
      const y = startY + idx * rowStep;
      const hash = shortHash(`${item.message}:${item.date}`);
      const isHead = idx === 0;
      const msgX = isHead ? 298 : 158;
      regularText += `${item.message} ${item.date} `;
      boldText += `${hash} `;

      const headBadge = isHead
        ? `<rect x="156" y="${y - 16}" width="128" height="23" rx="5" fill="${t.squares[0]}" stroke="${accent}" stroke-width="1"/>
           <text x="220" y="${y - 0.5}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${accent}">(HEAD -&gt; main)</text>`
        : '';

      return `
        <g class="commit-row hold-vis cr${idx}">
          <rect x="${branchX - 6}" y="${y - 10}" width="12" height="12" rx="3" fill="${nodeShades[idx] || accent}" stroke="${t.card}" stroke-width="2"/>
          <text x="80" y="${y}" font-size="14" font-weight="700" fill="${accent}">${hash}</text>
          ${headBadge}
          <text x="${msgX}" y="${y}" font-size="15" font-weight="400" fill="${t.text}">${esc(item.message)}</text>
          <text x="1244" y="${y}" text-anchor="end" font-size="13.5" font-weight="400" fill="${t.secondary}">${esc(item.date)}</text>
        </g>
      `;
    })
    .join('');

  const rowDelays = commits.map((_, i) => `.cr${i}{animation-delay:${(0.3 + i * 0.4).toFixed(2)}s;}`).join('');

  const css = `
    .git-branch{stroke-dasharray:${lineLen + 4};stroke-dashoffset:${lineLen + 4};animation:branch-draw 11.5s ease-in-out infinite both;}
    .commit-row{animation:row-in 11.5s ease-out infinite both;}
    ${rowDelays}
    @keyframes branch-draw{
      0%,3%{stroke-dashoffset:${lineLen + 4};}
      21%,82%{stroke-dashoffset:0;}
      91%,100%{stroke-dashoffset:${lineLen + 4};}
    }
    @keyframes row-in{
      0%{opacity:0;transform:translateX(-8px);}
      6%,80%{opacity:1;transform:translateX(0);}
      88%,100%{opacity:0;transform:translateX(-4px);}
    }
  `;

  const body = `
    <rect x="36" y="28" width="10" height="10" rx="2.5" fill="${accent}"/>
    <text x="56" y="37" font-size="13" font-weight="700" fill="${t.text}">ABOUT</text>
    <text x="120" y="37" font-size="13" font-weight="400" fill="${t.secondary}">$ git log --graph --oneline -n ${commits.length}</text>
    <rect x="1184" y="22" width="60" height="22" rx="5" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
    <text x="1214" y="37" text-anchor="middle" font-size="11.5" font-weight="400" fill="${t.secondary}">main</text>
    <line x1="36" y1="56" x2="1244" y2="56" stroke="${t.border}" stroke-width="1"/>

    <line x1="${branchX}" y1="${startY - 4}" x2="${branchX}" y2="${startY + lineLen - 4}" stroke="${t.squares[0]}" stroke-width="2.5" stroke-linecap="round"/>
    <line class="git-branch" x1="${branchX}" y1="${startY - 4}" x2="${branchX}" y2="${startY + lineLen - 4}" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/>

    ${rowsMarkup}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'About — git log',
    t,
    css,
    body,
    regularText,
    boldText
  });
}

/* ===========================
 * 3. STACK CARD (1280 x 336)
 * Uses explicit pixel transform-origin per tile (no fill-box)
 * =========================== */
async function renderStackCard(config, mode, t) {
  const W = 1280;
  const H = 336;
  const items = (config.stack || []).slice(0, 16);
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const iconColor = t.text;

  const cols = 8;
  const padX = 36;
  const tileW = 138;
  const tileH = 112;
  const gapX = (W - padX * 2 - cols * tileW) / (cols - 1);
  const startY = 72;
  const gapY = 16;

  let regularText = `${items.length} tools `;
  let boldText = 'STACK ';

  const tileRules = [];
  const tilesMarkup = items
    .map((tool, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = padX + c * (tileW + gapX);
      const y = startY + r * (tileH + gapY);
      const cx = (x + tileW / 2).toFixed(1);
      const cy = (y + tileH / 2).toFixed(1);
      const pipFill = t.squares[1 + ((idx + r) % 4)];
      regularText += `${tool.name} `;

      tileRules.push(`.st${idx}{transform-origin:${cx}px ${cy}px;animation-delay:${(idx * 0.08).toFixed(2)}s;}`);

      const iconSvg = renderIcon(tool.icon || tool.name, {
        x: x + (tileW - 34) / 2,
        y: y + 24,
        size: 34,
        color: iconColor
      });

      return `
        <g class="stack-tile hold-vis st${idx}">
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${tileW}" height="${tileH}" rx="12" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
          <rect x="${(x + tileW - 16).toFixed(1)}" y="${(y + 10).toFixed(1)}" width="6" height="6" rx="1.5" fill="${pipFill}"/>
          ${iconSvg}
          <text x="${cx}" y="${(y + 88).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="400" fill="${t.text}">${esc(tool.name)}</text>
        </g>
      `;
    })
    .join('');

  const css = `
    .stack-tile{animation:tile-flip 12s ease-out infinite both;}
    ${tileRules.join('')}
    @keyframes tile-flip{
      0%{opacity:0;transform:scaleX(.12);}
      6%,82%{opacity:1;transform:scaleX(1);}
      90%,100%{opacity:0;transform:scaleX(.12);}
    }
  `;

  const body = `
    <rect x="36" y="28" width="10" height="10" rx="2.5" fill="${accent}"/>
    <text x="56" y="37" font-size="13" font-weight="700" fill="${t.text}">STACK</text>
    <text x="1244" y="37" text-anchor="end" font-size="12.5" font-weight="400" fill="${t.secondary}">${items.length} tools</text>
    <line x1="36" y1="54" x2="1244" y2="54" stroke="${t.border}" stroke-width="1"/>
    ${tilesMarkup}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'Tech Stack',
    t,
    css,
    body,
    regularText,
    boldText
  });
}

/* ===========================
 * 4. STATS CARD (630 x 360)
 * =========================== */
async function renderStatsCard(data, mode, t) {
  const W = 630;
  const H = 360;
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const stats = data.stats;

  const metrics = [
    { label: 'Commits', value: stats.commits },
    { label: 'PRs', value: stats.prs },
    { label: 'Issues', value: stats.issues },
    { label: 'Stars', value: stats.stars },
    { label: 'Repos', value: stats.repos }
  ];

  const maxVal = Math.max(10, ...metrics.map((m) => m.value));
  const maxLog = Math.log10(maxVal + 1);
  const maxBlocks = 10;
  const baseY = 294;
  const blockW = 64;
  const blockH = 14;
  const blockGap = 4;
  const stepY = blockH + blockGap;
  const colCenters = [92, 204, 315, 426, 538];

  const badge = sampleBadge(594, 22, t, data.isSample);
  let regularText = `log scale ${badge.text} `;
  let boldText = 'STATS ';

  const slotD = [];
  const towersMarkup = [];
  const delayRules = [];
  let blockId = 0;

  metrics.forEach((m, colIdx) => {
    const cx = colCenters[colIdx];
    const x = cx - blockW / 2;
    const count =
      m.value <= 0
        ? 0
        : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(m.value + 1) / maxLog) * (maxBlocks - 1)) + 1));

    const valStr = formatNumber(m.value);
    regularText += `${m.label} `;
    boldText += `${valStr} `;

    for (let s = 0; s < maxBlocks; s++) {
      const sy = baseY - (s + 1) * stepY + blockGap;
      slotD.push(`M${x + 3},${sy}h${blockW - 6}q3,0 3,3v${blockH - 6}q0,3 -3,3h-${blockW - 6}q-3,0 -3,-3v-${blockH - 6}q0,-3 3,-3z`);
    }

    if (count === 0) {
      const sy = baseY - stepY + blockGap;
      towersMarkup.push(
        `<rect x="${x}" y="${sy}" width="${blockW}" height="${blockH}" rx="3" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>`
      );
    } else {
      for (let b = 0; b < count; b++) {
        const sy = baseY - (b + 1) * stepY + blockGap;
        const frac = count === 1 ? 1 : b / (count - 1);
        const shadeIdx = Math.min(4, Math.max(1, Math.round(1 + frac * 3)));
        const delay = (colIdx * 0.16 + b * 0.065).toFixed(3);
        delayRules.push(`.sb${blockId}{animation-delay:${delay}s;}`);
        towersMarkup.push(
          `<rect class="sblk hold-vis sb${blockId}" x="${x}" y="${sy}" width="${blockW}" height="${blockH}" rx="3" fill="${t.squares[shadeIdx]}"/>`
        );
        blockId++;
      }
    }

    const topY = baseY - Math.max(1, count) * stepY - 8;
    const numDelay = (colIdx * 0.16 + Math.max(1, count) * 0.065 + 0.08).toFixed(3);
    delayRules.push(`.sn${colIdx}{animation-delay:${numDelay}s;}`);
    towersMarkup.push(
      `<text class="snum hold-vis sn${colIdx}" x="${cx}" y="${topY}" text-anchor="middle" font-size="17" font-weight="700" fill="${t.text}">${esc(valStr)}</text>`
    );
    towersMarkup.push(
      `<text x="${cx}" y="324" text-anchor="middle" font-size="13" font-weight="400" fill="${t.secondary}">${esc(m.label)}</text>`
    );
  });

  const css = `
    .sblk{animation:blk-drop 11.5s ease-out infinite both;}
    .snum{animation:num-pop 11.5s ease-out infinite both;}
    ${delayRules.join('')}
    @keyframes blk-drop{
      0%{opacity:0;transform:translateY(-18px);}
      6%,82%{opacity:1;transform:translateY(0);}
      90%,100%{opacity:0;transform:translateY(6px);}
    }
    @keyframes num-pop{
      0%{opacity:0;transform:translateY(-6px);}
      6%,82%{opacity:1;transform:translateY(0);}
      90%,100%{opacity:0;transform:translateY(-3px);}
    }
  `;

  const body = `
    <rect x="36" y="28" width="10" height="10" rx="2.5" fill="${accent}"/>
    <text x="56" y="37" font-size="13" font-weight="700" fill="${t.text}">STATS</text>
    ${data.isSample ? badge.svg : `<text x="594" y="37" text-anchor="end" font-size="12" font-weight="400" fill="${t.secondary}">log scale</text>`}
    <line x1="36" y1="54" x2="594" y2="54" stroke="${t.border}" stroke-width="1"/>
    <line x1="48" y1="${baseY + 4}" x2="582" y2="${baseY + 4}" stroke="${t.border}" stroke-width="1"/>
    <path d="${slotD.join('')}" fill="${t.squares[0]}" opacity="0.45"/>
    ${towersMarkup.join('')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'GitHub Stats',
    t,
    css,
    body,
    regularText,
    boldText
  });
}

/* =========================================================
 * 5. LANGUAGES CARD (630 x 360)
 * 100 squares merged into 1 base <path> + 20 half-row wave
 * groups (pure opacity — 5x fewer animated nodes, zero lag)
 * ========================================================= */
async function renderLanguagesCard(data, mode, t) {
  const W = 630;
  const H = 360;
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const langs = apportionLanguages(data.languages);

  const palette =
    mode === 'dark'
      ? [t.squares[4], t.squares[3], t.squares[2], t.squares[1], '#6D5451']
      : [t.squares[3], t.squares[4], t.squares[2], t.squares[1], '#B89B95'];

  const cells = [];
  langs.forEach((lang, idx) => {
    const color = palette[idx % palette.length];
    for (let k = 0; k < lang.squares; k++) cells.push(color);
  });
  while (cells.length < 100) cells.push(t.squares[0]);

  const gX0 = 36;
  const gY0 = 84;
  const cellPitch = 24;
  const cellSize = 20;

  const baseGridD = [];
  const buckets = 20;
  const waveMaps = Array.from({ length: buckets }, () => new Map());

  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gX0 + c * cellPitch;
    const y = gY0 + r * cellPitch;
    const d = roundedSqSubpath(x, y, cellSize, 4);
    baseGridD.push(d);

    const b = Math.floor(i / 5);
    const col = cells[i];
    if (!waveMaps[b].has(col)) waveMaps[b].set(col, []);
    waveMaps[b].get(col).push(d);
  }

  const gridWavesMarkup = waveMaps
    .map((byCol, b) => {
      const paths = [];
      for (const [col, parts] of byCol.entries()) {
        paths.push(`<path d="${parts.join('')}" fill="${col}"/>`);
      }
      return `<g class="lw hold-vis lb${b}">${paths.join('')}</g>`;
    })
    .join('');

  const badge = sampleBadge(594, 22, t, data.isSample);
  let regularText = `1 square = 1% ${badge.text} `;
  let boldText = 'LANGUAGES ';

  const legX = 310;
  const legY0 = 104;
  const legStep = 44;
  const barMaxW = 282;

  const legendMarkup = langs
    .map((lang, idx) => {
      const y = legY0 + idx * legStep;
      const color = palette[idx % palette.length];
      const pct = `${lang.percent}%`;
      regularText += `${lang.name} `;
      boldText += `${pct} `;
      const barW = Math.max(4, Math.round((lang.percent / 100) * barMaxW));
      return `
        <g class="lleg hold-vis ll${idx}">
          <rect x="${legX}" y="${y - 12}" width="14" height="14" rx="3.2" fill="${color}"/>
          <text x="${legX + 24}" y="${y}" font-size="14.5" font-weight="400" fill="${t.text}">${esc(lang.name)}</text>
          <text x="594" y="${y}" text-anchor="end" font-size="14.5" font-weight="700" fill="${t.text}">${pct}</text>
          <rect x="${legX}" y="${y + 10}" width="${barMaxW}" height="5" rx="2.5" fill="${t.squares[0]}"/>
          <rect x="${legX}" y="${y + 10}" width="${barW}" height="5" rx="2.5" fill="${color}"/>
        </g>
      `;
    })
    .join('');

  const bDelays = Array.from({ length: buckets }, (_, i) => `.lb${i}{animation-delay:${(i * 0.08).toFixed(2)}s;}`).join('');
  const lDelays = langs.map((_, i) => `.ll${i}{animation-delay:${(0.35 + i * 0.2).toFixed(2)}s;}`).join('');

  const css = `
    .lw{animation:lw-pop 12s ease-out infinite both;}
    .lleg{animation:lleg-in 12s ease-out infinite both;}
    ${bDelays}
    ${lDelays}
    @keyframes lw-pop{
      0%{opacity:0;}
      5%,82%{opacity:1;}
      90%,100%{opacity:0;}
    }
    @keyframes lleg-in{
      0%{opacity:0;transform:translateX(6px);}
      6%,82%{opacity:1;transform:translateX(0);}
      90%,100%{opacity:0;transform:translateX(4px);}
    }
  `;

  const body = `
    <rect x="36" y="28" width="10" height="10" rx="2.5" fill="${accent}"/>
    <text x="56" y="37" font-size="13" font-weight="700" fill="${t.text}">LANGUAGES</text>
    ${data.isSample ? badge.svg : `<text x="594" y="37" text-anchor="end" font-size="12" font-weight="400" fill="${t.secondary}">1 square = 1%</text>`}
    <line x1="36" y1="54" x2="594" y2="54" stroke="${t.border}" stroke-width="1"/>
    <path d="${baseGridD.join('')}" fill="${t.squares[0]}"/>
    ${gridWavesMarkup}
    <g>${legendMarkup}</g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'Languages breakdown',
    t,
    css,
    body,
    regularText,
    boldText
  });
}

/* =========================================================
 * 6. STREAK CARD (1280 x 278)
 * 371 calendar squares merged into 14 week-wave <g> groups
 * with compound <path> + individual day highlight for streak
 * ========================================================= */
async function renderStreakCard(data, mode, t) {
  const W = 1280;
  const H = 278;
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const cal = data.calendar;
  const weeks = (cal.weeks || []).slice(-53);
  const longestDates = cal.streaks?.longest?.dates || [];
  const longestIndexMap = new Map(longestDates.map((d, idx) => [d, idx]));

  const cX0 = 36;
  const cY0 = 92;
  const pitch = 14.8;
  const sqSize = 11.6;

  const badge = sampleBadge(1244, 22, t, data.isSample);
  const rangeLabel = formatRange(cal.startDate, cal.endDate);

  const totalStr = formatNumber(cal.totalContributions);
  const curDays = cal.streaks?.current?.count || 0;
  const longDays = cal.streaks?.longest?.count || 0;
  const curStr = `${curDays} ${curDays === 1 ? 'day' : 'days'}`;
  const longStr = `${longDays} ${longDays === 1 ? 'day' : 'days'}`;
  const curRange = curDays > 0 ? formatRange(cal.streaks.current.start, cal.streaks.current.end) : 'Ready for next commit';
  const longRange = longDays > 0 ? formatRange(cal.streaks.longest.start, cal.streaks.longest.end) : 'No streak yet';

  let regularText = `Less More Longest streak highlighted ${rangeLabel} ${curRange} ${longRange} ${badge.text} `;
  let boldText = `STREAK TOTAL CONTRIBUTIONS CURRENT STREAK LONGEST STREAK ${totalStr} ${curStr} ${longStr} `;

  const monthLabels = [];
  let lastMonth = -1;
  let lastLabelIdx = -10;
  weeks.forEach((week, wIdx) => {
    const first = week[0];
    if (!first?.date) return;
    const m = Number(first.date.slice(5, 7)) - 1;
    if (m !== lastMonth && wIdx < weeks.length - 2) {
      lastMonth = m;
      if (wIdx - lastLabelIdx < 3) return;
      lastLabelIdx = wIdx;
      const lbl = MONTHS[m];
      regularText += `${lbl} `;
      monthLabels.push(
        `<text x="${(cX0 + wIdx * pitch).toFixed(1)}" y="80" font-size="11" font-weight="400" fill="${t.secondary}">${lbl}</text>`
      );
    }
  });

  const weekBuckets = 14;
  const calWaves = Array.from({ length: weekBuckets }, () => new Map());
  const streakSquares = [];
  const streakDelays = [];
  const streakLen = Math.max(1, longestDates.length);

  weeks.forEach((week, wIdx) => {
    const wb = Math.min(weekBuckets - 1, Math.floor((wIdx / Math.max(1, weeks.length - 1)) * weekBuckets));
    week.forEach((day) => {
      const x = cX0 + wIdx * pitch;
      const y = cY0 + day.weekday * pitch;
      const lvl = Math.max(0, Math.min(4, day.level || 0));
      const d = fastSqSubpath(x, y, sqSize);
      if (!calWaves[wb].has(lvl)) calWaves[wb].set(lvl, []);
      calWaves[wb].get(lvl).push(d);

      if (longestIndexMap.has(day.date)) {
        const sIdx = longestIndexMap.get(day.date);
        const stepDur = Math.min(0.18, 2.0 / streakLen);
        const delay = (1.85 + sIdx * stepDur).toFixed(3);
        streakDelays.push(`.ks${sIdx}{animation-delay:${delay}s;}`);
        streakSquares.push(
          `<rect class="ksq hold-vis ks${sIdx}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${sqSize}" height="${sqSize}" rx="2.4" fill="${accent}" stroke="${mode === 'dark' ? '#FFFFFF' : t.text}" stroke-width="1.4"/>`
        );
      }
    });
  });

  const calMarkup = calWaves
    .map((byLvl, b) => {
      if (!byLvl.size) return '';
      const paths = [];
      for (const [lvl, parts] of byLvl.entries()) {
        paths.push(`<path d="${parts.join('')}" fill="${t.squares[lvl]}"/>`);
      }
      return `<g class="cw hold-vis cw${b}">${paths.join('')}</g>`;
    })
    .join('');

  const wDelays = Array.from({ length: weekBuckets }, (_, i) => `.cw${i}{animation-delay:${(i * 0.1).toFixed(2)}s;}`).join('');

  const css = `
    .cw{animation:cal-in 13s ease-out infinite both;}
    .ksq{animation:streak-lit 13s ease-out infinite both;}
    .stat-col{animation:col-in 13s ease-out infinite both;}
    .sc0{animation-delay:.3s;}
    .sc1{animation-delay:.55s;}
    .sc2{animation-delay:.8s;}
    ${wDelays}
    ${streakDelays.join('')}
    @keyframes cal-in{
      0%{opacity:0;}
      5%,83%{opacity:1;}
      91%,100%{opacity:0;}
    }
    @keyframes streak-lit{
      0%{opacity:0;}
      4%,80%{opacity:1;}
      88%,100%{opacity:0;}
    }
    @keyframes col-in{
      0%{opacity:0;transform:translateX(6px);}
      6%,83%{opacity:1;transform:translateX(0);}
      91%,100%{opacity:0;transform:translateX(4px);}
    }
  `;

  const legY = 228;
  const legSquares = t.squares
    .map((c, idx) => `<rect x="${cX0 + 38 + idx * 15}" y="${legY - 10}" width="11" height="11" rx="2.2" fill="${c}"/>`)
    .join('');

  const statX = 876;
  const body = `
    <rect x="36" y="28" width="10" height="10" rx="2.5" fill="${accent}"/>
    <text x="56" y="37" font-size="13" font-weight="700" fill="${t.text}">STREAK</text>
    ${data.isSample ? badge.svg : `<text x="1244" y="37" text-anchor="end" font-size="12" font-weight="400" fill="${t.secondary}">${esc(rangeLabel)}</text>`}
    <line x1="36" y1="54" x2="1244" y2="54" stroke="${t.border}" stroke-width="1"/>

    <g>${monthLabels.join('')}</g>
    ${calMarkup}
    <g>${streakSquares.join('')}</g>

    <text x="${cX0}" y="${legY}" font-size="11.5" font-weight="400" fill="${t.secondary}">Less</text>
    ${legSquares}
    <text x="${cX0 + 118}" y="${legY}" font-size="11.5" font-weight="400" fill="${t.secondary}">More</text>
    <rect x="${cX0 + 186}" y="${legY - 10}" width="11" height="11" rx="2.2" fill="${accent}" stroke="${mode === 'dark' ? '#FFFFFF' : t.text}" stroke-width="1.3"/>
    <text x="${cX0 + 205}" y="${legY}" font-size="11.5" font-weight="400" fill="${t.secondary}">Longest streak highlighted</text>

    <line x1="848" y1="72" x2="848" y2="248" stroke="${t.border}" stroke-width="1"/>

    <g class="stat-col hold-vis sc0">
      <text x="${statX}" y="90" font-size="11" font-weight="700" fill="${t.secondary}">TOTAL CONTRIBUTIONS</text>
      <text x="${statX}" y="118" font-size="24" font-weight="700" fill="${t.text}">${esc(totalStr)}</text>
      <text x="1244" y="116" text-anchor="end" font-size="11.5" font-weight="400" fill="${t.secondary}">${esc(rangeLabel)}</text>
      <line x1="${statX}" y1="132" x2="1244" y2="132" stroke="${t.border}" stroke-width="1"/>
    </g>

    <g class="stat-col hold-vis sc1">
      <text x="${statX}" y="154" font-size="11" font-weight="700" fill="${t.secondary}">CURRENT STREAK</text>
      <text x="${statX}" y="182" font-size="22" font-weight="700" fill="${t.text}">${esc(curStr)}</text>
      <text x="1244" y="180" text-anchor="end" font-size="11.5" font-weight="400" fill="${t.secondary}">${esc(curRange)}</text>
      <line x1="${statX}" y1="196" x2="1244" y2="196" stroke="${t.border}" stroke-width="1"/>
    </g>

    <g class="stat-col hold-vis sc2">
      <text x="${statX}" y="218" font-size="11" font-weight="700" fill="${accent}">LONGEST STREAK</text>
      <text x="${statX}" y="246" font-size="22" font-weight="700" fill="${accent}">${esc(longStr)}</text>
      <text x="1244" y="244" text-anchor="end" font-size="11.5" font-weight="400" fill="${t.secondary}">${esc(longRange)}</text>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'Contribution Streak',
    t,
    css,
    body,
    regularText,
    boldText
  });
}

/* ===========================
 * 7a. PROJECTS HEADING CARD (1280 x 76)
 * =========================== */
async function renderProjectsHeadingCard(config, mode, t) {
  const W = 1280;
  const H = 76;
  const count = (config.projects || []).length;
  const sub = `${count} featured repositories`;

  const pips = t.squares
    .slice(1)
    .map(
      (c, i) =>
        `<rect class="ppip hold-vis pp${i}" x="${36 + i * 16}" y="32" width="12" height="12" rx="2.6" fill="${c}"/>`
    )
    .join('');

  const css = `
    .ppip{animation:pip-pop 11s ease-out infinite both;}
    .pp0{animation-delay:0s;}.pp1{animation-delay:.12s;}.pp2{animation-delay:.24s;}.pp3{animation-delay:.36s;}
    @keyframes pip-pop{
      0%{opacity:0;}
      5%,83%{opacity:1;}
      91%,100%{opacity:0;}
    }
  `;

  const body = `
    ${pips}
    <text x="112" y="43" font-size="15" font-weight="700" fill="${t.text}">PROJECTS</text>
    <text x="1244" y="43" text-anchor="end" font-size="13" font-weight="400" fill="${t.secondary}">${esc(sub)}</text>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'Featured Projects',
    t,
    css,
    body,
    regularText: sub,
    boldText: 'PROJECTS'
  });
}

/* ===========================
 * 7b. PROJECT CARD (630 x 214)
 * =========================== */
async function renderProjectCard(project, index, mode, t) {
  const W = 630;
  const H = 214;
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const lines = wrapText(project.description, 62, 2);
  const tags = (project.tags || []).slice(0, 3);
  const baseDelay = (index * 0.22).toFixed(2);

  let regularText = `${lines.join(' ')} ${tags.join(' ')} `;
  let boldText = `${project.name} ${project.language || ''} `;

  let cursorRight = 594;
  const tagNodes = [];
  for (let i = tags.length - 1; i >= 0; i--) {
    const label = tags[i];
    const pillW = Math.max(54, Math.round(label.length * 7.6 + 22));
    cursorRight -= pillW;
    const x = cursorRight;
    tagNodes.unshift(`
      <g class="ptag hold-vis pt${i}">
        <rect x="${x}" y="158" width="${pillW}" height="24" rx="6" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
        <text x="${x + pillW / 2}" y="174" text-anchor="middle" font-size="11.5" font-weight="400" fill="${t.secondary}">${esc(label)}</text>
      </g>
    `);
    cursorRight -= 8;
  }

  const emblem = [
    `<rect class="pem hold-vis pe0" x="36" y="30" width="9" height="9" rx="2" fill="${t.squares[4]}"/>`,
    `<rect class="pem hold-vis pe1" x="48" y="30" width="9" height="9" rx="2" fill="${t.squares[2]}"/>`,
    `<rect class="pem hold-vis pe2" x="36" y="42" width="9" height="9" rx="2" fill="${t.squares[3]}"/>`,
    `<rect class="pem hold-vis pe3" x="48" y="42" width="9" height="9" rx="2" fill="${t.squares[1]}"/>`
  ].join('');

  const css = `
    .pem,.ptag{animation:p-pop 12.5s ease-out infinite both;}
    .pbody{animation:p-fade 12.5s ease-out infinite both;animation-delay:${(Number(baseDelay) + 0.18).toFixed(2)}s;}
    .pe0{animation-delay:${baseDelay}s;}
    .pe1{animation-delay:${(Number(baseDelay) + 0.08).toFixed(2)}s;}
    .pe2{animation-delay:${(Number(baseDelay) + 0.16).toFixed(2)}s;}
    .pe3{animation-delay:${(Number(baseDelay) + 0.24).toFixed(2)}s;}
    .pt0{animation-delay:${(Number(baseDelay) + 0.42).toFixed(2)}s;}
    .pt1{animation-delay:${(Number(baseDelay) + 0.54).toFixed(2)}s;}
    .pt2{animation-delay:${(Number(baseDelay) + 0.66).toFixed(2)}s;}
    @keyframes p-pop{
      0%{opacity:0;}
      5%,82%{opacity:1;}
      90%,100%{opacity:0;}
    }
    @keyframes p-fade{
      0%{opacity:0;transform:translateY(5px);}
      6%,82%{opacity:1;transform:translateY(0);}
      90%,100%{opacity:0;transform:translateY(3px);}
    }
  `;

  const descSvg = lines
    .map(
      (line, i) =>
        `<text x="36" y="${96 + i * 24}" font-size="14" font-weight="400" fill="${t.secondary}">${esc(line)}</text>`
    )
    .join('');

  const body = `
    ${emblem}
    <text x="72" y="47" font-size="18" font-weight="700" fill="${t.text}">${esc(project.name)}</text>
    <g transform="translate(576,32)" fill="none" stroke="${t.secondary}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 13 13 5"/><path d="M6 5h7v7"/>
    </g>
    <line x1="36" y1="66" x2="594" y2="66" stroke="${t.border}" stroke-width="1"/>

    <g class="pbody hold-vis">
      ${descSvg}
    </g>

    <rect x="36" y="164" width="11" height="11" rx="2.5" fill="${accent}"/>
    <text x="56" y="174" font-size="13" font-weight="700" fill="${t.text}">${esc(project.language || 'Code')}</text>
    ${tagNodes.join('')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${project.name} — ${project.description}`,
    t,
    css,
    body,
    regularText,
    boldText
  });
}

/* ===========================
 * 8. LINK CARD (305 x 88)
 * =========================== */
async function renderLinkCard(link, index, mode, t) {
  const W = 305;
  const H = 88;
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const delay = (index * 0.16).toFixed(2);

  const iconSvg = renderIcon(link.icon || link.label, {
    x: 29,
    y: 32,
    size: 24,
    color: accent
  });

  const css = `
    .lwrap{animation:link-pop 11s ease-out infinite both;animation-delay:${delay}s;}
    @keyframes link-pop{
      0%{opacity:0;transform:translateY(5px);}
      6%,83%{opacity:1;transform:translateY(0);}
      91%,100%{opacity:0;transform:translateY(3px);}
    }
  `;

  const body = `
    <g class="lwrap hold-vis">
      <rect x="18" y="21" width="46" height="46" rx="10" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
      ${iconSvg}
      <text x="78" y="42" font-size="15.5" font-weight="700" fill="${t.text}">${esc(link.label)}</text>
      <text x="78" y="61" font-size="12" font-weight="400" fill="${t.secondary}">${esc(link.handle || '')}</text>
      <g transform="translate(268,35)" fill="none" stroke="${t.secondary}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 12 12 4"/><path d="M5 4h7v7"/>
      </g>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${link.label} — ${link.handle || link.url}`,
    t,
    css,
    body,
    regularText: link.handle || '',
    boldText: link.label
  });
}

/* ===========================
 * 9. FOOTER CARD (1280 x 112)
 * Base bar merged into 1 <path>, 16 paired bar chunks (opacity only)
 * =========================== */
async function renderFooterCard(mode, t) {
  const W = 1280;
  const H = 112;
  const accent = mode === 'dark' ? t.squares[4] : t.squares[3];
  const cmdText = '$ git push origin main';
  const doneText = 'Everything up-to-date';

  const barCount = 32;
  const barX0 = 336;
  const barY = 49;
  const pitch = 18;
  const size = 14;

  const baseBarsD = [];
  const fillGroups = [];
  const barDelays = [];

  for (let i = 0; i < barCount; i += 2) {
    const x1 = barX0 + i * pitch;
    const x2 = barX0 + (i + 1) * pitch;
    const d1 = roundedSqSubpath(x1, barY, size, 3);
    const d2 = roundedSqSubpath(x2, barY, size, 3);
    baseBarsD.push(d1, d2);

    const gIdx = i / 2;
    const shadeIdx = Math.min(4, Math.max(1, 1 + Math.floor((i / barCount) * 4)));
    barDelays.push(`.fb${gIdx}{animation-delay:${(0.45 + gIdx * 0.14).toFixed(2)}s;}`);
    fillGroups.push(`<path class="fbar hold-vis fb${gIdx}" d="${d1}${d2}" fill="${t.squares[shadeIdx]}"/>`);
  }

  const css = `
    .fbar{animation:fbar-fill 11s ease-out infinite both;}
    .fdone{animation:fdone-in 11s ease-out infinite both;animation-delay:2.8s;}
    ${barDelays.join('')}
    @keyframes fbar-fill{
      0%{opacity:0;}
      4%,80%{opacity:1;}
      88%,100%{opacity:0;}
    }
    @keyframes fdone-in{
      0%{opacity:0;transform:translateX(6px);}
      6%,80%{opacity:1;transform:translateX(0);}
      88%,100%{opacity:0;transform:translateX(4px);}
    }
  `;

  const body = `
    <text x="36" y="61" font-size="15.5" font-weight="700" fill="${t.text}">${esc(cmdText)}</text>
    <rect x="256" y="48" width="9" height="16" rx="2" fill="${accent}"/>

    <path d="${baseBarsD.join('')}" fill="${t.squares[0]}"/>
    ${fillGroups.join('')}

    <g class="fdone hold-vis">
      <rect x="942" y="48" width="16" height="16" rx="3.5" fill="${accent}"/>
      <path d="M946.2 56.2 L949 59 L954 53.3" fill="none" stroke="${mode === 'dark' ? '#140A0B' : '#FBF3EC'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="968" y="61" font-size="15.5" font-weight="700" fill="${t.text}">${esc(doneText)}</text>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'git push origin main — Everything up-to-date',
    t,
    css,
    body,
    regularText: '',
    boldText: `${cmdText} ${doneText}`
  });
}

function inlinePicture(name, alt, width) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" /><img alt="${esc(alt)}" src="profile/cards/${name}-dark.svg" width="${width}" /></picture>`;
}

function buildReadme(config) {
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  const projectPair1 = [projects[0], projects[1]]
    .filter(Boolean)
    .map((p, i) => `<a href="${esc(p.url)}">${inlinePicture(`project-${i + 1}`, `${p.name} — ${p.description}`, '49%')}</a>`)
    .join('&nbsp;\n  ');

  const projectPair2 = [projects[2], projects[3]]
    .filter(Boolean)
    .map((p, i) => `<a href="${esc(p.url)}">${inlinePicture(`project-${i + 3}`, `${p.name} — ${p.description}`, '49%')}</a>`)
    .join('&nbsp;\n  ');

  const linksRow = links
    .map((l, i) => `<a href="${esc(l.url)}">${inlinePicture(`link-${i + 1}`, `${l.label} (${l.handle || l.url})`, '23%')}</a>`)
    .join('&nbsp;\n  ');

  return [
    `<!-- Generated by profile/render.mjs from profile/config.json — do not edit manually -->`,
    ``,
    `<p align="center">`,
    `  ${inlinePicture('header', `${config.name} — ${config.role}`, '100%')}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${inlinePicture('about', `About ${config.username} — git log`, '100%')}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${inlinePicture('stack', `${config.username} tech stack`, '100%')}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${inlinePicture('stats', `${config.username} GitHub statistics`, '49%')}&nbsp;`,
    `  ${inlinePicture('languages', `${config.username} top programming languages`, '49%')}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${inlinePicture('streak', `${config.username} GitHub contribution graph and streaks`, '100%')}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${inlinePicture('projects-heading', 'Featured projects', '100%')}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${projectPair1}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${projectPair2}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${linksRow}`,
    `</p>`,
    ``,
    `<p align="center">`,
    `  ${inlinePicture('footer', 'git push origin main — Everything up-to-date', '100%')}`,
    `</p>`,
    ``
  ].join('\n');
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));

  let githubData;
  if (fsSync.existsSync(DATA_PATH)) {
    const raw = JSON.parse(await fs.readFile(DATA_PATH, 'utf8'));
    githubData = { ...raw, isSample: false };
    console.log(`Loaded live GitHub data from profile/data/github.json (fetched ${raw.fetchedAt}).`);
  } else {
    githubData = getSampleGitHubData(config.username);
    console.log('No profile/data/github.json found — rendering Stats/Languages/Streak with labeled Sample data.');
  }

  const avatarPath = path.resolve(ROOT, config.avatar || 'profile/avatar.jpg');
  const avatarGrids = await buildAvatarGrid(avatarPath, config.avatarCrop, 40);

  await fs.mkdir(CARDS_DIR, { recursive: true });

  const written = [];
  for (const mode of ['light', 'dark']) {
    const t = config.theme[mode];

    const outputs = [
      ['header', await renderHeaderCard(config, avatarGrids, mode, t)],
      ['about', await renderAboutCard(config, mode, t)],
      ['stack', await renderStackCard(config, mode, t)],
      ['stats', await renderStatsCard(githubData, mode, t)],
      ['languages', await renderLanguagesCard(githubData, mode, t)],
      ['streak', await renderStreakCard(githubData, mode, t)],
      ['projects-heading', await renderProjectsHeadingCard(config, mode, t)],
      ['footer', await renderFooterCard(mode, t)]
    ];

    const projects = (config.projects || []).slice(0, 4);
    for (let i = 0; i < projects.length; i++) {
      outputs.push([`project-${i + 1}`, await renderProjectCard(projects[i], i, mode, t)]);
    }

    const links = (config.links || []).slice(0, 4);
    for (let i = 0; i < links.length; i++) {
      outputs.push([`link-${i + 1}`, await renderLinkCard(links[i], i, mode, t)]);
    }

    for (const [name, svg] of outputs) {
      const filePath = path.join(CARDS_DIR, `${name}-${mode}.svg`);
      await fs.writeFile(filePath, svg, 'utf8');
      written.push(filePath);
    }
  }

  const readme = buildReadme(config);
  await fs.writeFile(README_PATH, readme, 'utf8');

  console.log(`Rendered ${written.length} SVG cards into profile/cards/ and updated README.md.`);
}

main().catch((err) => {
  console.error('render.mjs error:', err);
  process.exit(1);
});
