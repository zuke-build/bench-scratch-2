#!/usr/bin/env node
// Gzipped bundle-size report for pull requests into v1.x.
//
// Usage:
//   node scripts/bundle-size.mjs measure <packageRoot>   # JSON of gzip sizes for the bundles
//   node scripts/bundle-size.mjs latest-1x               # highest published 1.x version on npm
//   node scripts/bundle-size.mjs render <pr.json> <baseline.json>  # Markdown comment body
//
// Only Node built-ins are used; this file is part of the repo, so keep it dependency-free.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const MARKER = '<!-- axios-bundle-size -->';

export const BUNDLES = [
  'dist/axios.js',
  'dist/axios.min.js',
  'dist/browser/axios.cjs',
  'dist/node/axios.cjs',
];

const GZIP_LEVEL = 9;

export function gzipSize(buffer) {
  return zlib.gzipSync(buffer, { level: GZIP_LEVEL }).length;
}

export function measure(packageRoot) {
  const sizes = {};
  for (const rel of BUNDLES) {
    const file = path.join(packageRoot, rel);
    // Fail loudly: a missing bundle means the build changed and the comment would be wrong.
    sizes[rel] = gzipSize(fs.readFileSync(file));
  }
  return sizes;
}

function parseSemver(v) {
  return v.split('.').map(Number);
}

export function latestOneX(versionsJson) {
  const all = [].concat(JSON.parse(versionsJson));
  const stable = all.filter((v) => /^1\.\d+\.\d+$/.test(v));
  if (stable.length === 0) {
    throw new Error('no 1.x release found on npm');
  }
  stable.sort((a, b) => {
    const [x, y] = [parseSemver(a), parseSemver(b)];
    for (let i = 0; i < 3; i++) {
      if (x[i] !== y[i]) return x[i] - y[i];
    }
    return 0;
  });
  return stable[stable.length - 1];
}

function formatBytes(n) {
  return `${n.toLocaleString('en-US')} B`;
}

function formatDelta(pr, base) {
  const diff = pr - base;
  if (diff === 0) return '0 B (0.00%)';
  const pct = base === 0 ? 0 : (diff / base) * 100;
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff.toLocaleString('en-US')} B (${sign}${pct.toFixed(2)}%)`;
}

export function render(pr, base, baseVersion) {
  const rows = BUNDLES.map((rel) => {
    const p = pr[rel];
    const b = base[rel];
    return `| \`${rel}\` | ${formatBytes(b)} | ${formatBytes(p)} | ${formatDelta(p, b)} |`;
  });
  return [
    MARKER,
    '### Bundle size (gzipped)',
    '',
    `Compared against the latest 1.x release on npm (\`axios@${baseVersion}\`). Sizes are gzip level ${GZIP_LEVEL}.`,
    '',
    `| File | axios@${baseVersion} | This PR | Change |`,
    '| --- | ---: | ---: | ---: |',
    ...rows,
    '',
  ].join('\n');
}

function main(argv) {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case 'measure':
      process.stdout.write(JSON.stringify(measure(args[0] || '.')) + '\n');
      break;
    case 'latest-1x': {
      const out = execFileSync('npm', ['view', 'axios@1', 'version', '--json'], {
        encoding: 'utf8',
      });
      process.stdout.write(latestOneX(out) + '\n');
      break;
    }
    case 'render': {
      const [prFile, baseFile, baseVersion] = args;
      const pr = JSON.parse(fs.readFileSync(prFile, 'utf8'));
      const base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
      process.stdout.write(render(pr, base, baseVersion));
      break;
    }
    default:
      process.stderr.write(
        'usage: bundle-size.mjs measure <root> | latest-1x | render <pr.json> <base.json> <version>\n',
      );
      process.exit(2);
  }
}

main(process.argv.slice(2));
