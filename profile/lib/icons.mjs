import * as simpleIcons from 'simple-icons';

const SIMPLE_ICON_MAP = {
  python: 'siPython',
  fastapi: 'siFastapi',
  postgresql: 'siPostgresql',
  sqlalchemy: 'siSqlalchemy',
  pydantic: 'siPydantic',
  sqlite: 'siSqlite',
  docker: 'siDocker',
  pytest: 'siPytest',
  ruff: 'siRuff',
  git: 'siGit',
  githubactions: 'siGithubactions',
  dotnet: 'siDotnet',
  cplusplus: 'siCplusplus',
  linux: 'siLinux',
  openjdk: 'siOpenjdk',
  github: 'siGithub',
  instagram: 'siInstagram',
  gmail: 'siGmail',
  discord: 'siDiscord',
  telegram: 'siTelegram',
  facebook: 'siFacebook',
  x: 'siX',
  redis: 'siRedis',
  nginx: 'siNginx',
  html5: 'siHtml5',
  javascript: 'siJavascript',
  css: 'siCss',
  gnubash: 'siGnubash',
  typescript: 'siTypescript',
  react: 'siReact',
  nodedotjs: 'siNodedotjs'
};

// Crisp 24x24 fallback line icons when simple-icons does not ship a logo
const CUSTOM_LINE_ICONS = {
  alembic: {
    stroke: true,
    markup:
      '<path d="M9 3h6"/><path d="M10 3v5.5L5.2 17.6A2.2 2.2 0 0 0 7.1 21h9.8a2.2 2.2 0 0 0 1.9-3.4L14 8.5V3"/><path d="M7.5 15h9"/>'
  },
  csharp: {
    stroke: true,
    markup:
      '<path d="M11 7.5A4.8 4.8 0 0 0 4.5 12a4.8 4.8 0 0 0 6.5 4.5"/><path d="M15.5 7.5v9"/><path d="M19.5 7.5v9"/><path d="M13.5 10.5h8"/><path d="M13.5 13.5h8"/>'
  },
  java: {
    stroke: true,
    markup:
      '<path d="M6 10h10v5a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4v-5Z"/><path d="M16 11h2.2a1.8 1.8 0 0 1 0 3.6H16"/><path d="M9 4c0 1.4 1.5 1.8 1.5 3"/><path d="M13 4c0 1.4 1.5 1.8 1.5 3"/><path d="M5 21h12"/>'
  },
  linkedin: {
    stroke: true,
    markup:
      '<rect x="3" y="3" width="18" height="18" rx="3.5"/><path d="M8 11v5"/><circle cx="8" cy="8" r="0.8" fill="currentColor" stroke="none"/><path d="M12 16v-5"/><path d="M12 13a2.2 2.2 0 0 1 4.4 0v3"/>'
  },
  email: {
    stroke: true,
    markup:
      '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.8 6.5 12 13l8.2-6.5"/>'
  },
  repos: {
    stroke: true,
    markup:
      '<path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v16H7.5A2.5 2.5 0 0 0 5 20.5V4.5Z"/><path d="M5 18.5A2.5 2.5 0 0 1 7.5 16H19"/><path d="M9 7h6"/><path d="M9 11h4"/>'
  },
  activity: {
    stroke: true,
    markup:
      '<rect x="3" y="3" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="3" width="4.5" height="4.5" rx="1"/><rect x="16.5" y="3" width="4.5" height="4.5" rx="1"/><rect x="3" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="16.5" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="3" y="16.5" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="16.5" width="4.5" height="4.5" rx="1"/><rect x="16.5" y="16.5" width="4.5" height="4.5" rx="1"/>'
  },
  website: {
    stroke: true,
    markup:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a13.5 13.5 0 0 1 0 18"/><path d="M12 3a13.5 13.5 0 0 0 0 18"/>'
  },
  generic: {
    stroke: true,
    markup:
      '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9z"/>'
  }
};

export function renderIcon(iconKey, { x, y, size, color }) {
  const key = String(iconKey || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const siKey = SIMPLE_ICON_MAP[key];
  const si = siKey ? simpleIcons[siKey] : null;
  const scale = size / 24;

  if (si && si.path) {
    return `<g transform="translate(${x.toFixed(2)},${y.toFixed(2)}) scale(${scale.toFixed(4)})"><path d="${si.path}" fill="${color}"/></g>`;
  }

  const custom = CUSTOM_LINE_ICONS[key] || CUSTOM_LINE_ICONS.generic;
  return `<g transform="translate(${x.toFixed(2)},${y.toFixed(2)}) scale(${scale.toFixed(4)})" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" color="${color}">${custom.markup}</g>`;
}
