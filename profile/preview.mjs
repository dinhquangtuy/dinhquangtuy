import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CARDS_DIR = path.join(__dirname, 'cards');
const CONFIG_PATH = path.join(__dirname, 'config.json');

export async function validateCards() {
  const files = (await fs.readdir(CARDS_DIR)).filter((f) => f.endsWith('.svg')).sort();
  if (!files.length) throw new Error('No SVG files found in profile/cards/');

  const results = [];
  let errors = 0;

  for (const file of files) {
    const content = await fs.readFile(path.join(CARDS_DIR, file), 'utf8');
    const issues = [];
    if (!content.startsWith('<svg ') || !content.trimEnd().endsWith('</svg>')) {
      issues.push('Missing <svg> root wrapper');
    }
    if (/<script[\s>]/i.test(content)) issues.push('Contains forbidden <script>');
    if (/https?:\/\//i.test(content.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, ''))) {
      issues.push('Contains external URL inside SVG');
    }
    if (!content.includes('@font-face') || !content.includes('data:font/woff2;base64,')) {
      issues.push('Missing embedded base64 JetBrains Mono font');
    }
    if (!content.includes('prefers-reduced-motion')) {
      issues.push('Missing prefers-reduced-motion media query');
    }
    // Verify balanced open/close tags for critical elements
    const opens = (content.match(/<g[\s>]/g) || []).length;
    const closes = (content.match(/<\/g>/g) || []).length;
    if (opens !== closes) issues.push(`Unbalanced <g> tags (${opens} open vs ${closes} close)`);

    if (issues.length) errors++;
    results.push({ file, bytes: Buffer.byteLength(content, 'utf8'), issues });
  }

  return { files: results, errors };
}

function buildPreviewHtml(config) {
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  function renderStack(mode) {
    const card = (name, w) => `<img src="/cards/${name}-${mode}.svg" alt="${name}" style="width:${w};display:block;border-radius:10px;"/>`;
    const pair = (a, b) => `<div class="row-2">${a}${b}</div>`;
    const p1 = projects[0] ? `<a href="${projects[0].url}" target="_blank">${card('project-1', '100%')}</a>` : '';
    const p2 = projects[1] ? `<a href="${projects[1].url}" target="_blank">${card('project-2', '100%')}</a>` : '';
    const p3 = projects[2] ? `<a href="${projects[2].url}" target="_blank">${card('project-3', '100%')}</a>` : '';
    const p4 = projects[3] ? `<a href="${projects[3].url}" target="_blank">${card('project-4', '100%')}</a>` : '';
    const linkHtml = links
      .map((l, i) => `<a href="${l.url}" target="_blank">${card(`link-${i + 1}`, '100%')}</a>`)
      .join('');

    return `
      <div class="gh-readme gh-${mode}">
        <div class="gh-header">${config.username} / README.md — ${mode.toUpperCase()} MODE (GitHub 896px width)</div>
        <div class="stack">
          ${card('header', '100%')}
          ${card('about', '100%')}
          ${card('stack', '100%')}
          ${pair(card('stats', '100%'), card('languages', '100%'))}
          ${card('streak', '100%')}
          ${card('projects-heading', '100%')}
          ${pair(p1, p2)}
          ${pair(p3, p4)}
          <div class="row-4">${linkHtml}</div>
          ${card('footer', '100%')}
        </div>
      </div>
    `;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${config.username} — GitHub Profile README Preview</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#090b0f;color:#e6edf3;padding:24px;}
    .toolbar{max-width:896px;margin:0 auto 20px;display:flex;gap:10px;align-items:center;justify-content:space-between;}
    .btns{display:flex;gap:8px;}
    button{background:#161b22;color:#e6edf3;border:1px solid #30363d;padding:8px 14px;border-radius:8px;cursor:pointer;font-family:inherit;font-size:13px;}
    button.active{background:#E1141A;border-color:#FF5A5E;color:#fff;}
    .wrap{display:flex;flex-direction:column;gap:28px;align-items:center;}
    .gh-readme{width:896px;max-width:100%;border-radius:12px;padding:24px;border:1px solid #30363d;}
    .gh-dark{background:#0d1117;color:#e6edf3;}
    .gh-light{background:#ffffff;color:#1f2328;border-color:#d0d7de;}
    .gh-header{font-size:12px;opacity:.7;margin-bottom:16px;padding-bottom:10px;border-bottom:1px solid currentColor;}
    .stack{display:flex;flex-direction:column;gap:12px;}
    .row-2{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
    .row-4{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;}
    a{display:block;text-decoration:none;}
    body.mode-dark .gh-light{display:none;}
    body.mode-light .gh-dark{display:none;}
    body.mode-light{background:#f6f8fa;color:#1f2328;}
  </style>
</head>
<body class="mode-both">
  <div class="toolbar">
    <strong>GitHub Profile README Preview — @${config.username}</strong>
    <div class="btns">
      <button id="b-both" class="active" onclick="setMode('both')">Both</button>
      <button id="b-dark" onclick="setMode('dark')">Dark</button>
      <button id="b-light" onclick="setMode('light')">Light</button>
    </div>
  </div>
  <div class="wrap">
    ${renderStack('dark')}
    ${renderStack('light')}
  </div>
  <script>
    function setMode(m){
      document.body.className='mode-'+m;
      document.querySelectorAll('button').forEach(b=>b.classList.remove('active'));
      document.getElementById('b-'+m).classList.add('active');
    }
  </script>
</body>
</html>`;
}

async function main() {
  const { files, errors } = await validateCards();
  const totalBytes = files.reduce((a, f) => a + f.bytes, 0);
  console.log(`Validated ${files.length} SVGs (${(totalBytes / 1024).toFixed(1)} KB total), errors: ${errors}`);
  for (const f of files) {
    if (f.issues.length) console.error(`  FAIL ${f.file}: ${f.issues.join('; ')}`);
  }
  if (errors > 0) process.exit(1);

  if (process.argv.includes('--validate-only')) {
    process.exit(0);
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const html = buildPreviewHtml(config);
  const port = Number(process.env.PORT || 4173);

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/' || urlPath === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (urlPath.startsWith('/cards/')) {
      const safeName = path.basename(urlPath);
      const filePath = path.join(CARDS_DIR, safeName);
      try {
        const data = await fs.readFile(filePath);
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
    }
    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`Preview server running at http://127.0.0.1:${port}`);
  });
}

main().catch((err) => {
  console.error('preview.mjs error:', err);
  process.exit(1);
});
