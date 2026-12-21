import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import { renderIcon } from './lib/icons.mjs';
import { textToBitmap } from './lib/pixelfont.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const DATA_PATH = path.join(ROOT, 'profile', 'data', 'github.json');
const CARDS_DIR = path.join(ROOT, 'profile', 'cards');
const README_PATH = path.join(ROOT, 'README.md');

const FONT_REGULAR_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-400-normal.woff2',
);
const FONT_BOLD_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-700-normal.woff2',
);

function escapeXml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function shortHash(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 7);
}

function formatNumber(n) {
  return new Intl.NumberFormat('en-US').format(n);
}

function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function wrapText(text, maxChars) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function createSampleData(username) {
  const rng = seededRandom(20261221);
  const weeks = [];
  const end = new Date('2026-12-21T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 53 * 7 + 1);

  let total = 0;
  const cursor = new Date(start);
  const allDays = [];

  for (let w = 0; w < 53; w += 1) {
    const contributionDays = [];
    for (let d = 0; d < 7; d += 1) {
      const date = cursor.toISOString().slice(0, 10);
      const isStreakWindow = w >= 22 && w <= 24;
      const isRecentWindow = w >= 51;
      let count = 0;
      if (isStreakWindow) {
        count = 2 + Math.floor(rng() * 8);
      } else if (isRecentWindow && d >= 1) {
        count = 1 + Math.floor(rng() * 5);
      } else {
        const r = rng();
        if (r > 0.62) count = 1 + Math.floor(rng() * 2);
        if (r > 0.8) count = 3 + Math.floor(rng() * 4);
        if (r > 0.93) count = 7 + Math.floor(rng() * 6);
      }
      total += count;
      const level =
        count === 0
          ? 'NONE'
          : count <= 2
            ? 'FIRST_QUARTILE'
            : count <= 5
              ? 'SECOND_QUARTILE'
              : count <= 8
                ? 'THIRD_QUARTILE'
                : 'FOURTH_QUARTILE';
      const dayObj = { date, contributionCount: count, contributionLevel: level };
      contributionDays.push(dayObj);
      allDays.push(dayObj);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push({ contributionDays });
  }

  let longest = { length: 0, start: null, end: null };
  let runLen = 0;
  let runStart = null;
  for (const day of allDays) {
    if (day.contributionCount > 0) {
      if (runLen === 0) runStart = day.date;
      runLen += 1;
      if (runLen > longest.length) {
        longest = { length: runLen, start: runStart, end: day.date };
      }
    } else {
      runLen = 0;
      runStart = null;
    }
  }

  let currentLen = 0;
  let currentStart = null;
  let currentEnd = null;
  for (let i = allDays.length - 1; i >= 0; i -= 1) {
    if (allDays[i].contributionCount > 0) {
      if (!currentEnd) currentEnd = allDays[i].date;
      currentStart = allDays[i].date;
      currentLen += 1;
    } else {
      break;
    }
  }

  return {
    source: 'sample',
    username,
    stats: {
      commits: 412,
      prs: 28,
      issues: 19,
      stars: 14,
      repos: 11,
      followers: 24,
    },
    languages: [
      { name: 'Java', size: 54000 },
      { name: 'JavaScript', size: 19000 },
      { name: 'Python', size: 15000 },
      { name: 'Shell', size: 7000 },
      { name: 'Other', size: 5000 },
    ],
    contributions: {
      total,
      weeks,
      streaks: {
        current: { length: currentLen, start: currentStart, end: currentEnd },
        longest,
      },
    },
  };
}

async function loadData(username) {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.stats && parsed?.contributions?.weeks?.length) {
      return parsed;
    }
  } catch {
    // Fall back to sample data when profile/data/github.json does not exist.
  }
  return createSampleData(username);
}

async function loadAvatarGrid(avatarConfig) {
  const gridSize = avatarConfig?.gridSize ?? 40;
  const tol = avatarConfig?.backgroundTolerance ?? 26;
  const crop = avatarConfig?.crop;
  const fullPath = path.join(ROOT, avatarConfig?.path ?? 'profile/avatar.png');

  let img = sharp(fullPath);
  const meta = await img.metadata();
  if (crop && meta.width && meta.height) {
    const left = Math.max(0, Math.min(crop.left, meta.width - 1));
    const top = Math.max(0, Math.min(crop.top, meta.height - 1));
    const width = Math.min(crop.width, meta.width - left);
    const height = Math.min(crop.height, meta.height - top);
    img = img.extract({ left, top, width, height });
  }

  const { data } = await img
    .resize(gridSize, gridSize, { fit: 'cover' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Sample background colors per row from left/right edges and top border to handle sky gradients.
  const rowBg = [];
  for (let y = 0; y < gridSize; y += 1) {
    const samples = [];
    for (const sx of [0, 1, gridSize - 2, gridSize - 1]) {
      const i = (y * gridSize + sx) * 3;
      samples.push([data[i], data[i + 1], data[i + 2]]);
    }
    const avg = samples
      .reduce((acc, s) => [acc[0] + s[0], acc[1] + s[1], acc[2] + s[2]], [0, 0, 0])
      .map((v) => v / samples.length);
    rowBg.push(avg);
  }

  const cells = [];
  const luminances = [];
  for (let y = 0; y < gridSize; y += 1) {
    const bg = rowBg[y];
    for (let x = 0; x < gridSize; x += 1) {
      const idx = (y * gridSize + x) * 3;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
      const isBg = dist < tol;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      cells.push({ x, y, r, g, b, lum, isBg });
      if (!isBg) luminances.push(lum);
    }
  }

  // Stretch contrast across the foreground luminance range so facial features stay crisp.
  luminances.sort((a, b) => a - b);
  const lo = luminances[Math.floor(luminances.length * 0.04)] ?? 0;
  const hi = luminances[Math.floor(luminances.length * 0.96)] ?? 255;
  const span = Math.max(1, hi - lo);

  for (const c of cells) {
    if (c.isBg) {
      c.shade = -1;
    } else {
      const norm = Math.max(0, Math.min(1, (c.lum - lo) / span));
      // 0 = brightest, 6 = darkest
      c.shade = Math.min(6, Math.max(0, Math.floor((1 - norm) * 7)));
    }
  }

  return { gridSize, colorMix: avatarConfig?.colorMix ?? 0, cells };
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixHexAndRgb(hex, rgb, amount) {
  const [hr, hg, hb] = hexToRgb(hex);
  const r = Math.round(hr * (1 - amount) + rgb[0] * amount);
  const g = Math.round(hg * (1 - amount) + rgb[1] * amount);
  const b = Math.round(hb * (1 - amount) + rgb[2] * amount);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function buildFontSubsetCache(regularBuf, boldBuf) {
  const cache = new Map();
  return async function getFontCss(text) {
    const uniqueChars = [...new Set([...String(text), ' '])].sort().join('');
    if (cache.has(uniqueChars)) return cache.get(uniqueChars);

    const [regSub, boldSub] = await Promise.all([
      subsetFont(regularBuf, uniqueChars, { targetFormat: 'woff2' }),
      subsetFont(boldBuf, uniqueChars, { targetFormat: 'woff2' }),
    ]);

    const css = `
      @font-face {
        font-family: 'JetBrains Mono';
        font-style: normal;
        font-weight: 400;
        font-display: block;
        src: url(data:font/woff2;base64,${Buffer.from(regSub).toString('base64')}) format('woff2');
      }
      @font-face {
        font-family: 'JetBrains Mono';
        font-style: normal;
        font-weight: 700;
        font-display: block;
        src: url(data:font/woff2;base64,${Buffer.from(boldSub).toString('base64')}) format('woff2');
      }
    `;
    cache.set(uniqueChars, css);
    return css;
  };
}

function sampleBadge(x, y, theme) {
  return `
    <g>
      <rect x="${x}" y="${y}" width="86" height="22" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      <text x="${x + 43}" y="${y + 15}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${theme.secondaryText}">Sample data</text>
    </g>
  `;
}

function wrapSvg({ width, height, title, theme, fontCss, styles, body }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
  <title>${escapeXml(title)}</title>
  <style>
    ${fontCss}
    svg, text {
      font-family: 'JetBrains Mono', monospace;
    }
    ${styles}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  </style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  ${body}
</svg>
`;
}

function cardHeader(config, theme, avatarGrid, getFontCss) {
  const width = 1280;
  const height = 420;
  const gridSize = avatarGrid.gridSize;
  const colorMix = avatarGrid.colorMix ?? 0;
  const avatarGap = gridSize <= 20 ? 4 : 2;
  const targetBox = 356;
  const avatarCell = Math.floor((targetBox - (gridSize - 1) * avatarGap) / gridSize);
  const avatarStep = avatarCell + avatarGap;
  const avatarW = gridSize * avatarStep - avatarGap;
  const avatarX = 36;
  const avatarY = Math.round((height - avatarW) / 2);

  // Flip shades between light and dark mode so the portrait always reads clearly.
  const shades = [...theme.avatarShades];

  const avatarRects = avatarGrid.cells
    .map((c) => {
      const rx = avatarX + c.x * avatarStep;
      const ry = avatarY + c.y * avatarStep;
      let fill;
      if (c.shade < 0) {
        fill = theme.squares[0];
      } else {
        const baseHex = shades[theme === config.colors.dark ? 6 - c.shade : c.shade];
        fill = colorMix > 0 ? mixHexAndRgb(baseHex, [c.r, c.g, c.b], colorMix) : baseHex;
      }
      const delay = ((c.x + c.y) / (gridSize * 2)) * 1.4;
      const cls = c.shade < 0 ? 'av-bg' : 'av-px';
      const radius = gridSize <= 20 ? 4 : 1.6;
      return `<rect class="${cls}" x="${rx}" y="${ry}" width="${avatarCell}" height="${avatarCell}" rx="${radius}" fill="${fill}" style="animation-delay:${delay.toFixed(2)}s"/>`;
    })
    .join('\n');

  // Name in 5x7 pixel font on a grid of squares.
  const bitmap = textToBitmap(config.name);
  const padX = 2;
  const padY = 1;
  const cols = bitmap.width + padX * 2;
  const rows = bitmap.height + padY * 2;
  const rightX = 430;
  const rightW = width - rightX - 32;
  const step = Math.floor(rightW / cols);
  const sq = Math.max(8, step - 2.5);
  const gridW = cols * step - (step - sq);
  const gridX = rightX + Math.floor((rightW - gridW) / 2);
  const gridY = 104;

  const rng = seededRandom(133742);
  const nameRects = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const bx = c - padX;
      const by = r - padY;
      const isName = bx >= 0 && by >= 0 && bx < bitmap.width && by < bitmap.height && bitmap.rows[by][bx];
      const x = gridX + c * step;
      const y = gridY + r * step;
      const bgLevel = rng() > 0.72 ? 1 : 0;
      const bgColor = theme.squares[bgLevel];
      if (isName) {
        const delay = (c / cols) * 0.9;
        nameRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${bgColor}"/>` +
          `<rect class="nm-px" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${theme.squares[4]}" style="animation-delay:${delay.toFixed(2)}s"/>`,
        );
      } else {
        const delay = rng() * 0.6;
        nameRects.push(
          `<rect class="nm-bg" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${bgColor}" style="animation-delay:${delay.toFixed(2)}s"/>`,
        );
      }
    }
  }

  const labelText = `$ whoami  # @${config.username}`;
  const roleText = config.role;
  const locText = config.location;
  const textUsed = `${labelText}${roleText}${locText}${config.name}`;

  const styles = `
    .av-px {
      transform-box: fill-box;
      transform-origin: center;
      animation: avPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    .av-bg {
      animation: fadeCycle 12s ease-in-out infinite;
    }
    @keyframes avPop {
      0%, 2% { opacity: 0; transform: scale(0.35); }
      10%, 84% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.5); }
    }
    .nm-bg {
      animation: fadeCycle 12s ease-in-out infinite;
    }
    .nm-px {
      transform-box: fill-box;
      transform-origin: center;
      animation: nameLight 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes nameLight {
      0%, 10% { opacity: 0; transform: scale(0.6); }
      18%, 84% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.6); }
    }
    @keyframes fadeCycle {
      0%, 2% { opacity: 0; }
      10%, 84% { opacity: 1; }
      92%, 100% { opacity: 0; }
    }
    .sweep {
      animation: sweepAcross 12s ease-in-out infinite;
    }
    @keyframes sweepAcross {
      0%, 24% { transform: translateX(-220px); opacity: 0; }
      30% { opacity: 0.45; }
      46% { transform: translateX(${gridW + 220}px); opacity: 0.45; }
      50%, 100% { transform: translateX(${gridW + 220}px); opacity: 0; }
    }
    .hd-meta {
      animation: fadeUp 12s ease-out infinite;
    }
    @keyframes fadeUp {
      0%, 12% { opacity: 0; transform: translateY(8px); }
      20%, 84% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(4px); }
    }
  `;

  const body = `
    <defs>
      <linearGradient id="sweepGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="${theme.card}" stop-opacity="0"/>
        <stop offset="50%" stop-color="${theme.card}" stop-opacity="0.85"/>
        <stop offset="100%" stop-color="${theme.card}" stop-opacity="0"/>
      </linearGradient>
      <clipPath id="nameClip">
        <rect x="${gridX}" y="${gridY}" width="${gridW}" height="${rows * step}"/>
      </clipPath>
    </defs>

    <!-- Avatar frame -->
    <rect x="${avatarX - 6}" y="${avatarY - 6}" width="${avatarW + 12}" height="${avatarW + 12}" rx="8" fill="none" stroke="${theme.border}" stroke-width="1"/>
    ${avatarRects}

    <!-- Top handle -->
    <text class="hd-meta" x="${rightX}" y="86" font-size="19" font-weight="700" fill="${theme.secondaryText}">${escapeXml(labelText)}</text>

    <!-- Pixel name grid + soft sweep -->
    <g>
      ${nameRects.join('\n')}
      <g clip-path="url(#nameClip)">
        <rect class="sweep" x="${gridX}" y="${gridY}" width="160" height="${rows * step}" fill="url(#sweepGrad)"/>
      </g>
    </g>

    <!-- Role & Location -->
    <g class="hd-meta">
      <text x="${rightX}" y="308" font-size="30" font-weight="700" fill="${theme.text}">${escapeXml(roleText)}</text>
      <rect x="${rightX}" y="328" width="14" height="14" rx="2.5" fill="${theme.squares[3]}"/>
      <rect x="${rightX + 5}" y="333" width="4" height="4" rx="1" fill="${theme.card}"/>
      <text x="${rightX + 24}" y="341" font-size="20" font-weight="400" fill="${theme.secondaryText}">${escapeXml(locText)}</text>
    </g>
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({
      width,
      height,
      title: `${config.name} — ${config.role}`,
      theme,
      fontCss,
      styles,
      body,
    }),
  );
}

function truncate(text, maxChars) {
  const s = String(text ?? '');
  return s.length > maxChars ? `${s.slice(0, maxChars - 1).trimEnd()}…` : s;
}

function cardAbout(config, theme, getFontCss) {
  const width = 1280;
  const entries = config.about ?? [];
  const rowH = 42;
  const topY = 86;
  const height = Math.max(134, topY + (entries.length - 1) * rowH + 32);
  const lineEndY = topY + Math.max(0, entries.length - 1) * rowH + 6;
  const lineLen = Math.max(24, lineEndY - 62);

  const linesXml = entries
    .map((entry, idx) => {
      const y = topY + idx * rowH;
      const hash = shortHash(`${entry.message}|${entry.date}`);
      const isHead = idx === 0;
      const delay = 0.2 + idx * 0.18;
      const headTag = isHead ? `(HEAD -> main)` : '';
      const msg = truncate(entry.message, isHead ? 68 : 82);
      return `
        <g class="gl-row" style="animation-delay:${delay.toFixed(2)}s">
          <rect x="30" y="${y - 12}" width="14" height="14" rx="2.5" fill="${isHead ? theme.squares[4] : theme.squares[2]}" stroke="${theme.card}" stroke-width="1.5"/>
          <text x="58" y="${y}" font-size="17" font-weight="700" fill="${theme.secondaryText}">${hash}</text>
          ${isHead ? `<text x="148" y="${y}" font-size="16" font-weight="700" fill="${theme.text}">${escapeXml(headTag)}</text>` : ''}
          <text x="${isHead ? 308 : 148}" y="${y}" font-size="17" font-weight="400" fill="${theme.text}">${escapeXml(msg)}</text>
          <text x="${width - 26}" y="${y}" text-anchor="end" font-size="15.5" font-weight="400" fill="${theme.secondaryText}">${escapeXml(entry.date)}</text>
        </g>
      `;
    })
    .join('\n');

  const heading = '$ git log --graph --oneline --decorate';
  const textUsed = [
    heading,
    '(HEAD -> main)',
    '…',
    ...entries.flatMap((e, idx) => [shortHash(`${e.message}|${e.date}`), truncate(e.message, idx === 0 ? 68 : 82), e.date]),
  ].join('');

  const styles = `
    .gl-line {
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
      animation: drawLine 11s ease-in-out infinite;
    }
    @keyframes drawLine {
      0%, 4% { stroke-dashoffset: ${lineLen}; opacity: 0; }
      14%, 84% { stroke-dashoffset: 0; opacity: 1; }
      92%, 100% { stroke-dashoffset: ${lineLen}; opacity: 0; }
    }
    .gl-row {
      animation: rowIn 11s ease-out infinite;
    }
    @keyframes rowIn {
      0%, 6% { opacity: 0; transform: translateX(-10px); }
      14%, 84% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(6px); }
    }
  `;

  const body = `
    <text x="26" y="36" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(heading)}</text>
    <line x1="26" y1="52" x2="${width - 26}" y2="52" stroke="${theme.border}" stroke-width="1"/>
    <line class="gl-line" x1="37" y1="62" x2="37" y2="${lineEndY}" stroke="${theme.squares[2]}" stroke-width="2" stroke-linecap="round"/>
    ${linesXml}
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: 'About — git log', theme, fontCss, styles, body }),
  );
}

function cardStack(config, theme, getFontCss) {
  const width = 1280;
  const items = config.stack ?? [];
  // Fill the full card width cleanly with no empty slots when there are fewer than 8 items.
  const cols = Math.min(8, Math.max(1, items.length));
  const padX = 26;
  const gap = 12;
  const tile = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols);
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const startY = 62;
  const tileH = 108;
  const height = startY + rows * (tileH + gap) - gap + 22;

  const tilesXml = items
    .map((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = padX + col * (tile + gap);
      const y = startY + row * (tileH + gap);
      const delay = 0.08 * i;
      const cx = x + tile / 2;
      const iconSize = 40;
      const horizontalLayout = cols <= 5;
      if (horizontalLayout) {
        return `
          <g class="st-tile" style="animation-delay:${delay.toFixed(2)}s">
            <rect x="${x}" y="${y}" width="${tile}" height="${tileH}" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
            ${renderIcon(item.icon, { x: x + 28, y: y + Math.round((tileH - iconSize) / 2), size: iconSize, color: theme.text })}
            <text x="${x + 84}" y="${y + Math.round(tileH / 2) + 8}" font-size="23" font-weight="700" fill="${theme.text}">${escapeXml(item.name)}</text>
          </g>
        `;
      }
      return `
        <g class="st-tile" style="animation-delay:${delay.toFixed(2)}s">
          <rect x="${x}" y="${y}" width="${tile}" height="${tileH}" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
          ${renderIcon(item.icon, { x: Math.round(cx - iconSize / 2), y: y + 18, size: iconSize, color: theme.text })}
          <text x="${cx}" y="${y + tileH - 18}" text-anchor="middle" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(item.name)}</text>
        </g>
      `;
    })
    .join('\n');

  const cmd = '$ ls stack/';
  const textUsed = `${cmd}${items.map((i) => i.name).join('')}`;
  const styles = `
    .st-tile {
      transform-box: fill-box;
      transform-origin: center;
      animation: tileFlip 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes tileFlip {
      0%, 4% { opacity: 0; transform: scaleX(0.05); }
      14%, 84% { opacity: 1; transform: scaleX(1); }
      92%, 100% { opacity: 0; transform: scaleX(0.05); }
    }
  `;

  const body = `
    <text x="26" y="36" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(cmd)}</text>
    <line x1="26" y1="50" x2="${width - 26}" y2="50" stroke="${theme.border}" stroke-width="1"/>
    ${tilesXml}
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: 'Stack', theme, fontCss, styles, body }),
  );
}

function cardStats(data, theme, getFontCss) {
  const width = 630;
  const height = 274;
  const s = data.stats;
  const metrics = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.prs },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos },
  ];

  const maxLog = Math.max(1, ...metrics.map((m) => Math.log10(m.value + 1)));
  const maxBlocks = 9;
  const blockW = 78;
  const blockH = 13;
  const blockGap = 3;
  const baseY = 230;
  const colGap = 24;
  const startX = Math.round((width - (metrics.length * blockW + (metrics.length - 1) * colGap)) / 2);

  const towersXml = metrics
    .map((m, i) => {
      const count = m.value <= 0 ? 0 : Math.max(1, Math.round((Math.log10(m.value + 1) / maxLog) * maxBlocks));
      const x = startX + i * (blockW + colGap);
      const blocks = [];
      for (let b = 0; b < maxBlocks; b += 1) {
        const y = baseY - (b + 1) * (blockH + blockGap);
        if (b < count) {
          const shadeIdx = Math.min(4, 1 + Math.floor((b / Math.max(1, maxBlocks - 1)) * 3.9));
          const delay = i * 0.1 + b * 0.05;
          blocks.push(
            `<rect class="blk-drop" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[shadeIdx]}" style="animation-delay:${delay.toFixed(2)}s"/>`,
          );
        } else {
          blocks.push(
            `<rect x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[0]}" opacity="0.45"/>`,
          );
        }
      }
      const numY = baseY - count * (blockH + blockGap) - 8;
      const numDelay = i * 0.1 + count * 0.05 + 0.08;
      return `
        <g>
          ${blocks.join('\n')}
          <text class="blk-num" x="${x + blockW / 2}" y="${numY}" text-anchor="middle" font-size="20" font-weight="700" fill="${theme.text}" style="animation-delay:${numDelay.toFixed(2)}s">${formatNumber(m.value)}</text>
          <text x="${x + blockW / 2}" y="${baseY + 25}" text-anchor="middle" font-size="16" font-weight="400" fill="${theme.secondaryText}">${escapeXml(m.label)}</text>
        </g>
      `;
    })
    .join('\n');

  const cmd = '$ git stats';
  const followersText = `${formatNumber(s.followers)} followers`;
  const textUsed = `${cmd}Sample data${followersText}${metrics.map((m) => `${m.label}${formatNumber(m.value)}`).join('')}`;

  const styles = `
    .blk-drop {
      animation: dropIn 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes dropIn {
      0%, 3% { opacity: 0; transform: translateY(-28px); }
      12%, 84% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(10px); }
    }
    .blk-num {
      animation: numFade 12s ease-out infinite;
    }
    @keyframes numFade {
      0%, 8% { opacity: 0; transform: translateY(6px); }
      16%, 84% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; }
    }
  `;

  const body = `
    <text x="24" y="34" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(cmd)}</text>
    <text x="${data.source === 'sample' ? width - 122 : width - 24}" y="34" text-anchor="end" font-size="15.5" font-weight="400" fill="${theme.secondaryText}">${escapeXml(followersText)}</text>
    ${data.source === 'sample' ? sampleBadge(width - 110, 14, theme) : ''}
    <line x1="24" y1="48" x2="${width - 24}" y2="48" stroke="${theme.border}" stroke-width="1"/>
    ${towersXml}
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: 'Stats', theme, fontCss, styles, body }),
  );
}

function cardLanguages(data, theme, getFontCss) {
  const width = 630;
  const height = 274;
  const raw = data.languages ?? [];
  const top = raw.slice(0, 4);
  const restSize = raw.slice(4).reduce((sum, l) => sum + (l.size ?? 0), 0);
  const items = restSize > 0 ? [...top, { name: 'Other', size: restSize }] : top;
  const totalSize = Math.max(1, items.reduce((sum, l) => sum + (l.size ?? 0), 0));

  // Distribute 100 squares cleanly using largest-remainder rounding.
  const exact = items.map((l) => ((l.size ?? 0) / totalSize) * 100);
  const counts = exact.map((v) => Math.floor(v));
  let rem = 100 - counts.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && rem > 0; k += 1) {
    counts[order[k].i] += 1;
    rem -= 1;
  }

  // Distinct monochrome shades from full to light
  const shadeOrder = [4, 3, 2, 1, 0];
  const cells = [];
  let idx = 0;
  items.forEach((item, li) => {
    const shade = theme.squares[shadeOrder[li % shadeOrder.length]];
    for (let c = 0; c < counts[li]; c += 1) {
      cells.push({ index: idx, shade });
      idx += 1;
    }
  });

  const gridX = 28;
  const gridY = 64;
  const sq = 16;
  const gap = 3;
  const step = sq + gap;

  const rectsXml = cells
    .map((c) => {
      const col = c.index % 10;
      const row = Math.floor(c.index / 10);
      const x = gridX + col * step;
      const y = gridY + row * step;
      const delay = (c.index / 100) * 1.4;
      const isEmptyShade = c.shade === theme.squares[0];
      return `<rect class="lg-sq" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${c.shade}"${isEmptyShade ? ` stroke="${theme.border}" stroke-width="0.8"` : ''} style="animation-delay:${delay.toFixed(2)}s"/>`;
    })
    .join('\n');

  const legendX = 248;
  const legendY = 86;
  const legendXml = items
    .map((item, li) => {
      const y = legendY + li * 36;
      const shade = theme.squares[shadeOrder[li % shadeOrder.length]];
      const pct = `${counts[li]}%`;
      const isEmptyShade = shade === theme.squares[0];
      return `
        <g class="lg-row" style="animation-delay:${(0.15 + li * 0.14).toFixed(2)}s">
          <rect x="${legendX}" y="${y - 12}" width="15" height="15" rx="3" fill="${shade}"${isEmptyShade ? ` stroke="${theme.border}" stroke-width="1"` : ''}/>
          <text x="${legendX + 24}" y="${y + 2}" font-size="18.5" font-weight="700" fill="${theme.text}">${escapeXml(item.name)}</text>
          <text x="${width - 26}" y="${y + 2}" text-anchor="end" font-size="18" font-weight="400" fill="${theme.secondaryText}">${pct}</text>
        </g>
      `;
    })
    .join('\n');

  const cmd = '$ git langs';
  const textUsed = `${cmd}Sample data${items.map((i, idx2) => `${i.name}${counts[idx2]}%`).join('')}`;
  const styles = `
    .lg-sq {
      transform-box: fill-box;
      transform-origin: center;
      animation: lgPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes lgPop {
      0%, 2% { opacity: 0; transform: scale(0.25); }
      10%, 84% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.35); }
    }
    .lg-row {
      animation: lgRow 12s ease-out infinite;
    }
    @keyframes lgRow {
      0%, 6% { opacity: 0; transform: translateX(8px); }
      15%, 84% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; }
    }
  `;

  const body = `
    <text x="24" y="34" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(cmd)}</text>
    ${data.source === 'sample' ? sampleBadge(width - 110, 14, theme) : ''}
    <line x1="24" y1="48" x2="${width - 24}" y2="48" stroke="${theme.border}" stroke-width="1"/>
    ${rectsXml}
    ${legendXml}
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: 'Languages', theme, fontCss, styles, body }),
  );
}

function cardStreak(data, theme, getFontCss) {
  const width = 1280;
  const height = 282;
  const allWeeks = data.contributions?.weeks ?? [];
  const weeks = allWeeks.slice(-32);
  const streaks = data.contributions?.streaks ?? { current: { length: 0 }, longest: { length: 0 } };
  const total = data.contributions?.total ?? 0;

  const levelIndex = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };

  const gridX = 26;
  const gridY = 66;
  const sq = 22;
  const gap = 4;
  const step = sq + gap;

  const longestDates = new Map();
  if (streaks.longest?.start && streaks.longest?.end) {
    let dayIdx = 0;
    for (const w of weeks) {
      for (const d of w.contributionDays ?? []) {
        if (d.date >= streaks.longest.start && d.date <= streaks.longest.end) {
          longestDates.set(d.date, dayIdx);
          dayIdx += 1;
        }
      }
    }
  }

  const rects = [];
  weeks.forEach((w, wi) => {
    (w.contributionDays ?? []).forEach((d, di) => {
      const x = gridX + wi * step;
      const y = gridY + di * step;
      const lvl = levelIndex[d.contributionLevel] ?? 0;
      const delay = (wi / Math.max(1, weeks.length)) * 0.9;
      rects.push(
        `<rect class="cal-sq" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="4" fill="${theme.squares[lvl]}" style="animation-delay:${delay.toFixed(2)}s"/>`,
      );
      if (longestDates.has(d.date)) {
        const sOrder = longestDates.get(d.date);
        const sDelay = 1.6 + sOrder * 0.06;
        rects.push(
          `<rect class="streak-hi" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="4" fill="${theme.squares[4]}" style="animation-delay:${sDelay.toFixed(2)}s"/>`,
        );
      }
    });
  });

  const statsX = 916;
  const curRange = streaks.current?.start ? `${formatShortDate(streaks.current.start)} – ${formatShortDate(streaks.current.end)}` : 'No active streak';
  const longRange = streaks.longest?.start ? `${formatShortDate(streaks.longest.start)} – ${formatShortDate(streaks.longest.end)}` : 'No streak yet';

  const cmd = '$ git streak';
  const textUsed = `${cmd}Sample dataTotal contributionsCurrent streakLongest streakdays${formatNumber(total)}${streaks.current.length}${streaks.longest.length}${curRange}${longRange}LessMore`;

  const styles = `
    .cal-sq {
      animation: calIn 13s ease-out infinite;
    }
    @keyframes calIn {
      0%, 2% { opacity: 0; }
      10%, 86% { opacity: 1; }
      93%, 100% { opacity: 0; }
    }
    .streak-hi {
      transform-box: fill-box;
      transform-origin: center;
      animation: streakPop 13s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes streakPop {
      0%, 10% { opacity: 0; transform: scale(0.5); }
      16%, 86% { opacity: 1; transform: scale(1); }
      93%, 100% { opacity: 0; transform: scale(0.5); }
    }
  `;

  const body = `
    <text x="26" y="36" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(cmd)}</text>
    ${data.source === 'sample' ? sampleBadge(width - 114, 14, theme) : ''}
    <line x1="26" y1="50" x2="${width - 26}" y2="50" stroke="${theme.border}" stroke-width="1"/>
    ${rects.join('\n')}
    <!-- Legend -->
    <text x="${gridX}" y="264" font-size="14" fill="${theme.secondaryText}">Less</text>
    ${theme.squares.map((c, i) => `<rect x="${gridX + 46 + i * 18}" y="251" width="14" height="14" rx="3" fill="${c}"/>`).join('\n')}
    <text x="${gridX + 142}" y="264" font-size="14" fill="${theme.secondaryText}">More</text>

    <!-- Divider -->
    <line x1="884" y1="64" x2="884" y2="262" stroke="${theme.border}" stroke-width="1"/>

    <!-- Side metrics -->
    <text x="${statsX}" y="82" font-size="13.5" font-weight="700" fill="${theme.secondaryText}">TOTAL CONTRIBUTIONS</text>
    <text x="${statsX}" y="114" font-size="32" font-weight="700" fill="${theme.text}">${formatNumber(total)}</text>

    <text x="${statsX}" y="148" font-size="13.5" font-weight="700" fill="${theme.secondaryText}">CURRENT STREAK</text>
    <text x="${statsX}" y="176" font-size="26" font-weight="700" fill="${theme.text}">${streaks.current.length} days</text>
    <text x="${statsX}" y="196" font-size="14" fill="${theme.secondaryText}">${escapeXml(curRange)}</text>

    <text x="${statsX}" y="226" font-size="13.5" font-weight="700" fill="${theme.secondaryText}">LONGEST STREAK</text>
    <text x="${statsX}" y="252" font-size="26" font-weight="700" fill="${theme.text}">${streaks.longest.length} days</text>
    <text x="${statsX}" y="270" font-size="14" fill="${theme.secondaryText}">${escapeXml(longRange)}</text>
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: 'Contribution Streak', theme, fontCss, styles, body }),
  );
}

function cardProjectsHeader(config, theme, getFontCss) {
  const width = 1280;
  const height = 52;
  const cmd = '$ ls projects/';
  const count = `${config.projects?.length ?? 0} selected`;
  const textUsed = `${cmd}${count}`;
  const styles = `
    .ph-sq {
      animation: phPulse 12s ease-in-out infinite;
    }
    @keyframes phPulse {
      0%, 4% { opacity: 0.25; }
      14%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.25; }
    }
  `;
  const body = `
    ${[0, 1, 2].map((i) => `<rect class="ph-sq" x="${26 + i * 16}" y="20" width="12" height="12" rx="2.5" fill="${theme.squares[i + 2]}" style="animation-delay:${(i * 0.12).toFixed(2)}s"/>`).join('\n')}
    <text x="82" y="33" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(cmd)}</text>
    <text x="${width - 26}" y="33" text-anchor="end" font-size="16" fill="${theme.secondaryText}">${escapeXml(count)}</text>
  `;
  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: 'Projects', theme, fontCss, styles, body }),
  );
}

function cardProject(project, config, theme, getFontCss) {
  const width = 630;
  const height = 152;
  const descLines = wrapText(project.description, 56).slice(0, 2);
  const lang = project.language || 'Other';
  const langColor = config.languageColors?.[lang] ?? config.languageColors?.Other ?? theme.squares[3];
  const tags = (project.tags ?? []).slice(0, 4);

  let tagX = 24;
  const tagsXml = tags
    .map((tag, i) => {
      const tw = Math.max(66, tag.length * 10.2 + 24);
      const xml = `
        <g class="pr-tag" style="animation-delay:${(0.2 + i * 0.1).toFixed(2)}s">
          <rect x="${tagX}" y="108" width="${tw}" height="28" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
          <text x="${tagX + tw / 2}" y="127" text-anchor="middle" font-size="15" font-weight="700" fill="${theme.secondaryText}">${escapeXml(tag)}</text>
        </g>
      `;
      tagX += tw + 8;
      return xml;
    })
    .join('\n');

  const textUsed = `${project.name}${descLines.join('')}${lang}${tags.join('')}`;
  const styles = `
    .pr-bar {
      transform-box: fill-box;
      transform-origin: left;
      animation: barGrow 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes barGrow {
      0%, 3% { transform: scaleX(0); opacity: 0; }
      14%, 84% { transform: scaleX(1); opacity: 1; }
      92%, 100% { transform: scaleX(0); opacity: 0; }
    }
    .pr-tag {
      animation: tagIn 12s ease-out infinite;
    }
    @keyframes tagIn {
      0%, 6% { opacity: 0; transform: translateY(4px); }
      15%, 84% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; }
    }
  `;

  const body = `
    <rect class="pr-bar" x="24" y="20" width="42" height="4.5" rx="2.2" fill="${theme.squares[4]}"/>
    <text x="24" y="56" font-size="28" font-weight="700" fill="${theme.text}">${escapeXml(project.name)}</text>
    <circle cx="${width - 28 - lang.length * 10.8 - 12}" cy="48" r="5.5" fill="${langColor}"/>
    <text x="${width - 24}" y="53" text-anchor="end" font-size="17.5" font-weight="700" fill="${theme.secondaryText}">${escapeXml(lang)}</text>
    ${descLines.map((line, idx) => `<text x="24" y="${84 + idx * 21}" font-size="18" fill="${theme.secondaryText}">${escapeXml(line)}</text>`).join('\n')}
    ${tagsXml}
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: `${project.name} — ${project.description}`, theme, fontCss, styles, body }),
  );
}

function cardLink(link, index, theme, getFontCss) {
  const width = 414;
  const height = 74;
  const label = link.label || link.name;
  const textUsed = `${link.name}${label}`;
  const delay = (index * 0.12).toFixed(2);
  const styles = `
    .lk-inner {
      animation: lkIn 12s ease-out infinite;
    }
    @keyframes lkIn {
      0%, 4% { opacity: 0; transform: translateY(5px); }
      14%, 84% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; }
    }
  `;
  const body = `
    <g class="lk-inner" style="animation-delay:${delay}s">
      <rect x="14" y="14" width="46" height="46" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      ${renderIcon(link.icon, { x: 24, y: 24, size: 26, color: theme.text })}
      <text x="76" y="34" font-size="22" font-weight="700" fill="${theme.text}">${escapeXml(link.name)}</text>
      <text x="76" y="57" font-size="17.5" fill="${theme.secondaryText}">${escapeXml(label)}</text>
    </g>
  `;
  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: `${link.name} (${label})`, theme, fontCss, styles, body }),
  );
}

function cardFooter(theme, getFontCss) {
  const width = 1280;
  const height = 64;
  const count = 24;
  const sq = 13;
  const gap = 4;
  const barX = 350;
  const barY = 26;
  const rects = [];
  for (let i = 0; i < count; i += 1) {
    const x = barX + i * (sq + gap);
    const delay = (i / count) * 1.3;
    const shade = theme.squares[Math.min(4, 2 + Math.floor((i / count) * 2.9))];
    rects.push(
      `<rect x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="2.5" fill="${theme.squares[0]}"/>` +
      `<rect class="ft-sq" x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="2.5" fill="${shade}" style="animation-delay:${delay.toFixed(2)}s"/>`,
    );
  }

  const cmd = '$ git push origin main';
  const done = 'Everything up-to-date';
  const textUsed = `${cmd}${done}`;
  const styles = `
    .ft-sq {
      transform-box: fill-box;
      transform-origin: center;
      animation: ftPop 11s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes ftPop {
      0%, 4% { opacity: 0; transform: scale(0.4); }
      14%, 84% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.4); }
    }
    .ft-done {
      animation: ftDone 11s ease-out infinite;
    }
    @keyframes ftDone {
      0%, 16% { opacity: 0; }
      24%, 84% { opacity: 1; }
      92%, 100% { opacity: 0; }
    }
  `;

  const body = `
    <text x="26" y="40" font-size="19" font-weight="700" fill="${theme.text}">${escapeXml(cmd)}</text>
    ${rects.join('\n')}
    <text class="ft-done" x="${width - 26}" y="40" text-anchor="end" font-size="19" font-weight="700" fill="${theme.secondaryText}">${escapeXml(done)}</text>
  `;

  return getFontCss(textUsed).then((fontCss) =>
    wrapSvg({ width, height, title: 'git push origin main — Everything up-to-date', theme, fontCss, styles, body }),
  );
}

function pictureTag(name, alt, widthPct) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <img alt="${escapeXml(alt)}" src="profile/cards/${name}-light.svg" width="${widthPct}%">
</picture>`;
}

function buildReadme(config) {
  const projectBlocks = (config.projects ?? []).map((p, i) => {
    const slug = `project-${i}-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return `<a href="${escapeXml(p.url)}">${pictureTag(slug, `${p.name}: ${p.description}`, 49)}</a>`;
  });

  const projectRows = [];
  for (let i = 0; i < projectBlocks.length; i += 2) {
    const pair = projectBlocks.slice(i, i + 2).join('\n');
    projectRows.push(`<p align="center">\n${pair}\n</p>`);
  }

  const linkCount = (config.links ?? []).length;
  const linkCols = linkCount % 3 === 0 ? 3 : linkCount % 4 === 0 ? 4 : Math.min(4, Math.max(1, linkCount));
  const linkWidthPct = linkCols === 3 ? 32 : linkCols === 2 ? 49 : linkCols === 1 ? 100 : 23;
  const linkBlocks = (config.links ?? []).map((l) => {
    const slug = `link-${l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return `<a href="${escapeXml(l.url)}">${pictureTag(slug, `${l.name} (${l.label || l.name})`, linkWidthPct)}</a>`;
  });

  const linkRows = [];
  for (let i = 0; i < linkBlocks.length; i += linkCols) {
    linkRows.push(`<p align="center">\n${linkBlocks.slice(i, i + linkCols).join('\n')}\n</p>`);
  }

  return `${pictureTag('header', `${config.name} — ${config.role} in ${config.location}`, 100)}

${pictureTag('about', 'About — git log', 100)}

${pictureTag('stack', 'Tech stack', 100)}

<p align="center">
${pictureTag('stats', 'GitHub stats', 49)}
${pictureTag('languages', 'Top languages', 49)}
</p>

${pictureTag('streak', 'Contribution streak', 100)}

${pictureTag('projects-header', 'Projects', 100)}

${projectRows.join('\n\n')}

${linkRows.join('\n\n')}

${pictureTag('footer', 'git push origin main — Everything up-to-date', 100)}
`;
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const data = await loadData(config.username);
  const avatarGrid = await loadAvatarGrid(config.avatar);

  const [regBuf, boldBuf] = await Promise.all([
    fs.readFile(FONT_REGULAR_PATH),
    fs.readFile(FONT_BOLD_PATH),
  ]);
  const getFontCss = buildFontSubsetCache(regBuf, boldBuf);

  await fs.rm(CARDS_DIR, { recursive: true, force: true });
  await fs.mkdir(CARDS_DIR, { recursive: true });

  const jobs = [
    ['header', (theme) => cardHeader(config, theme, avatarGrid, getFontCss)],
    ['about', (theme) => cardAbout(config, theme, getFontCss)],
    ['stack', (theme) => cardStack(config, theme, getFontCss)],
    ['stats', (theme) => cardStats(data, theme, getFontCss)],
    ['languages', (theme) => cardLanguages(data, theme, getFontCss)],
    ['streak', (theme) => cardStreak(data, theme, getFontCss)],
    ['projects-header', (theme) => cardProjectsHeader(config, theme, getFontCss)],
    ...(config.projects ?? []).map((p, i) => [
      `project-${i}-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      (theme) => cardProject(p, config, theme, getFontCss),
    ]),
    ...(config.links ?? []).map((l, i) => [
      `link-${l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      (theme) => cardLink(l, i, theme, getFontCss),
    ]),
    ['footer', (theme) => cardFooter(theme, getFontCss)],
  ];

  const written = [];
  for (const [name, renderFn] of jobs) {
    for (const mode of ['light', 'dark']) {
      const svg = await renderFn(config.colors[mode]);
      const outFile = path.join(CARDS_DIR, `${name}-${mode}.svg`);
      await fs.writeFile(outFile, svg, 'utf8');
      written.push(outFile);
    }
  }

  await fs.writeFile(README_PATH, buildReadme(config), 'utf8');
  console.log(`Rendered ${written.length} SVG cards (${data.source} data) and updated README.md.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
