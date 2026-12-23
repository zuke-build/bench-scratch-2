#!/usr/bin/env node
// Measures the gzipped size of the published browser/node bundles for a
// pull request build and for the latest 1.x release of axios on npm, then
// writes a JSON summary and a Markdown report.
//
// Usage: node .github/scripts/bundle-size.mjs <pr-root> <out-dir>
//   <pr-root>  directory containing the freshly built dist/ (the PR checkout)
//   <out-dir>  receives bundle-size.json and bundle-size-comment.md
//
// The Markdown report is also written to stdout.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const MARKER = '<!-- axios-bundle-size -->';

const FILES = [
  'dist/axios.js',
  'dist/axios.min.js',
  'dist/browser/axios.cjs',
  'dist/node/axios.cjs',
];

const [prRoot = '.', outDir = 'bundle-size'] = process.argv.slice(2);

function gzipSize(file) {
  // Level 9 keeps the number stable and independent of the runner's gzip binary.
  return gzipSync(readFileSync(file), { level: 9 }).length;
}

function measure(root) {
  return Object.fromEntries(FILES.map((f) => [f, gzipSize(path.join(root, f))]));
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

// Highest stable 1.x release on npm (prereleases such as 1.7.0-beta.2 are excluded).
function latest1xVersion() {
  const out = execFileSync('npm', ['view', 'axios@1', 'version', '--json'], {
    encoding: 'utf8',
  });
  const versions = [JSON.parse(out)].flat().filter((v) => /^1\.\d+\.\d+$/.test(v));
  if (versions.length === 0) {
    throw new Error('No stable 1.x release of axios found on npm');
  }
  return versions.sort(compareVersions).at(-1);
}

// Extracts the published tarball into its own fresh directory and returns the package root.
function fetchPublishedPackage(version) {
  const dir = mkdtempSync(path.join(tmpdir(), 'axios-baseline-'));
  execFileSync(
    'npm',
    ['pack', `axios@${version}`, '--pack-destination', dir, '--ignore-scripts', '--loglevel=error'],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const tarball = readdirSync(dir).find((f) => f.endsWith('.tgz'));
  if (!tarball) {
    throw new Error(`npm pack did not produce a tarball for axios@${version}`);
  }
  execFileSync('tar', ['-xzf', path.join(dir, tarball), '-C', dir]);
  return path.join(dir, 'package');
}

function formatBytes(n) {
  return n.toLocaleString('en-US');
}

function formatChange(delta, base) {
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
  const pct = base === 0 ? 0 : (delta / base) * 100;
  const pctText = `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(2)}%`;
  if (delta === 0) return '0 B (0.00%)';
  return `${sign}${formatBytes(Math.abs(delta))} B (${pctText})`;
}

function renderReport(version, pr, base) {
  const rows = FILES.map((f) => {
    const delta = pr[f] - base[f];
    return `| \`${f}\` | ${formatBytes(pr[f])} | ${formatBytes(base[f])} | ${formatChange(delta, base[f])} |`;
  });
  return [
    MARKER,
    '### Bundle size (gzip, bytes)',
    '',
    `This PR compared with \`axios@${version}\`, the latest \`1.x\` release on npm.`,
    '',
    `| File | This PR | axios@${version} | Change |`,
    '| --- | ---: | ---: | ---: |',
    ...rows,
    '',
    'Sizes are gzip level 9 of the files built from this pull request and of the published tarball.',
    '',
  ].join('\n');
}

const version = latest1xVersion();
const prSizes = measure(prRoot);
const baseSizes = measure(fetchPublishedPackage(version));

const report = renderReport(version, prSizes, baseSizes);

writeFileSync(
  path.join(outDir, 'bundle-size.json'),
  JSON.stringify({ baseline: { version }, pr: prSizes, base: baseSizes }, null, 2) + '\n',
);
writeFileSync(path.join(outDir, 'bundle-size-comment.md'), report);
process.stdout.write(report);
