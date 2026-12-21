import * as simpleIcons from 'simple-icons';

const SIMPLE_ICON_MAP = {
  github: simpleIcons.siGithub,
  facebook: simpleIcons.siFacebook,
  instagram: simpleIcons.siInstagram,
  tiktok: simpleIcons.siTiktok,
  claudecode: simpleIcons.siClaudecode,
  claude: simpleIcons.siClaude,
  anthropic: simpleIcons.siAnthropic,
  openrouter: simpleIcons.siOpenrouter,
};

// Simple line icons (24x24 viewBox) for tools not present in simple-icons.
const LINE_ICONS = {
  antigravity: `
    <path d="M12 4L20 19H16.2L12 11L7.8 19H4L12 4Z" fill="none" stroke="CURRENT" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M8.5 15.5C10.5 13.8 13.5 13.8 15.5 15.5" fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round"/>
  `,
  codex: `
    <rect x="3.5" y="4.5" width="17" height="15" rx="3" fill="none" stroke="CURRENT" stroke-width="1.8"/>
    <path d="M8 9.5L11 12L8 14.5" fill="none" stroke="CURRENT" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12.8 14.5H16" fill="none" stroke="CURRENT" stroke-width="1.9" stroke-linecap="round"/>
  `,
  '9router': `
    <circle cx="9.5" cy="9.5" r="3.5" fill="none" stroke="CURRENT" stroke-width="1.9"/>
    <path d="M13 9.5V14.5C13 17.5 11.2 19.5 8.5 19.5H6.5" fill="none" stroke="CURRENT" stroke-width="1.9" stroke-linecap="round"/>
    <circle cx="17.5" cy="8" r="1.8" fill="none" stroke="CURRENT" stroke-width="1.7"/>
    <circle cx="17.5" cy="16" r="1.8" fill="none" stroke="CURRENT" stroke-width="1.7"/>
    <path d="M13 12H15.8M15.8 12L17.5 9.8M15.8 12L17.5 14.2" fill="none" stroke="CURRENT" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  email: `
    <rect x="3" y="5.5" width="18" height="13" rx="2.5" fill="none" stroke="CURRENT" stroke-width="1.8"/>
    <path d="M4.2 7L12 12.6L19.8 7" fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  website: `
    <circle cx="12" cy="12" r="8.5" fill="none" stroke="CURRENT" stroke-width="1.8"/>
    <ellipse cx="12" cy="12" rx="3.8" ry="8.5" fill="none" stroke="CURRENT" stroke-width="1.5"/>
    <path d="M4 9.2H20M4 14.8H20" fill="none" stroke="CURRENT" stroke-width="1.5" stroke-linecap="round"/>
  `,
  default: `
    <rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="CURRENT" stroke-width="1.8"/>
    <path d="M9 12H15M12 9V15" fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="round"/>
  `,
};

export function renderIcon(name, { x = 0, y = 0, size = 24, color = '#1A1A1A' } = {}) {
  const key = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const scale = size / 24;

  const si = SIMPLE_ICON_MAP[key];
  if (si) {
    return `<g transform="translate(${x} ${y}) scale(${scale.toFixed(4)})"><path d="${si.path}" fill="${color}"/></g>`;
  }

  const raw = LINE_ICONS[key] ?? LINE_ICONS.default;
  const content = raw.replaceAll('CURRENT', color);
  return `<g transform="translate(${x} ${y}) scale(${scale.toFixed(4)})">${content}</g>`;
}
