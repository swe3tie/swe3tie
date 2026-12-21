import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function buildStackHtml(config, mode) {
  const pair = (name, alt, pct) =>
    `<img src="/profile/cards/${name}-${mode}.svg" alt="${alt}" style="width:${pct}%; height:auto; display:block;" />`;

  const projects = (config.projects ?? []).map((p, i) => {
    const slug = `project-${i}-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return `<a href="${p.url}" target="_blank" rel="noreferrer" style="width:49%; display:block;">${pair(slug, p.name, 100)}</a>`;
  });

  const linkCount = (config.links ?? []).length;
  const linkCols = linkCount % 3 === 0 ? 3 : linkCount % 4 === 0 ? 4 : Math.min(4, Math.max(1, linkCount));
  const linkWidth = linkCols === 3 ? '32%' : linkCols === 2 ? '49%' : linkCols === 1 ? '100%' : '23%';
  const links = (config.links ?? []).map((l) => {
    const slug = `link-${l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return `<a href="${l.url}" target="_blank" rel="noreferrer" style="width:${linkWidth}; display:block;">${pair(slug, l.name, 100)}</a>`;
  });

  return `
    <div class="stack ${mode}">
      ${pair('header', config.name, 100)}
      ${pair('about', 'About', 100)}
      ${pair('stack', 'Stack', 100)}
      <div class="row center">
        ${pair('stats', 'Stats', 49)}
        ${pair('languages', 'Languages', 49)}
      </div>
      ${pair('streak', 'Streak', 100)}
      ${pair('projects-header', 'Projects', 100)}
      <div class="row center wrap">
        ${projects.join('\n')}
      </div>
      <div class="row center wrap">
        ${links.join('\n')}
      </div>
      ${pair('footer', 'Footer', 100)}
    </div>
  `;
}

function buildHtml(config) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${config.name} — GitHub Profile Cards Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      background: #e9ecef;
      color: #1f2328;
    }
    header.bar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 24px;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid #d0d7de;
    }
    header.bar h1 { margin: 0; font-size: 14px; font-weight: 600; }
    .controls { display: flex; gap: 8px; }
    button {
      border: 1px solid #d0d7de;
      background: #fff;
      color: #1f2328;
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 13px;
      cursor: pointer;
    }
    button.active { background: #1f2328; color: #fff; border-color: #1f2328; }
    main {
      padding: 28px 16px 56px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 28px;
    }
    .panel {
      width: 100%;
      max-width: 928px;
      padding: 16px;
      border-radius: 12px;
      border: 1px solid #d0d7de;
    }
    .panel.light { background: #ffffff; color: #1f2328; }
    .panel.dark { background: #0d1117; color: #e6edf3; border-color: #30363d; }
    .panel-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin: 0 0 10px;
      opacity: 0.7;
    }
    .stack {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      max-width: 896px;
      margin: 0 auto;
    }
    .row { display: flex; gap: 8px; align-items: stretch; }
    .row.center { justify-content: center; }
    .row.wrap { flex-wrap: wrap; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <header class="bar">
    <h1>${config.name} — GitHub README Preview (896px width)</h1>
    <div class="controls">
      <button data-view="both" class="active">Both</button>
      <button data-view="light">Light</button>
      <button data-view="dark">Dark</button>
    </div>
  </header>
  <main>
    <section class="panel light" id="panel-light">
      <div class="panel-label">Light Mode</div>
      ${buildStackHtml(config, 'light')}
    </section>
    <section class="panel dark" id="panel-dark">
      <div class="panel-label">Dark Mode</div>
      ${buildStackHtml(config, 'dark')}
    </section>
  </main>
  <script>
    const buttons = document.querySelectorAll('button[data-view]');
    const light = document.getElementById('panel-light');
    const dark = document.getElementById('panel-dark');
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        buttons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const v = btn.dataset.view;
        light.classList.toggle('hidden', v === 'dark');
        dark.classList.toggle('hidden', v === 'light');
      });
    });
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  try {
    if (urlPath === '/' || urlPath === '/index.html') {
      const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end(buildHtml(config));
      return;
    }

    const safePath = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = path.join(ROOT, safePath);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://127.0.0.1:${PORT}`);
});
