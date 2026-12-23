// Bundle size report for pull requests into v1.x.
//
// Usage:
//   node .github/scripts/bundle-size.mjs report   # measure ./dist, compare with latest 1.x on npm,
//                                                 # write the comment body and the job summary
//   node .github/scripts/bundle-size.mjs comment  # create or update the PR comment (same-repo PRs only)
//
// Sizes are gzip level 9 byte counts of each file. Node's gzip header carries no file name or
// mtime, so the numbers are reproducible for identical input.

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const PACKAGE = 'axios';
const FILES = ['dist/axios.js', 'dist/axios.min.js', 'dist/browser/axios.cjs', 'dist/node/axios.cjs'];
const MARKER = '<!-- axios-bundle-size -->';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr}`);
  }
  return result.stdout;
}

function gzipSize(file) {
  return gzipSync(readFileSync(file), { level: 9 }).length;
}

// Gzip sizes for each tracked file under `root`; null when the file is absent.
function measure(root) {
  const sizes = {};
  for (const file of FILES) {
    const full = path.join(root, file);
    sizes[file] = existsSync(full) ? gzipSize(full) : null;
  }
  return sizes;
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i];
    }
  }
  return 0;
}

function latestV1Version() {
  const versions = JSON.parse(run('npm', ['view', PACKAGE, 'versions', '--json']));
  const v1 = versions.filter((v) => /^1\.\d+\.\d+$/.test(v));
  if (v1.length === 0) {
    throw new Error(`no 1.x release of ${PACKAGE} found on npm`);
  }
  return v1.sort(compareVersions).at(-1);
}

// Downloads the published tarball of `version` into a fresh directory and measures its dist files.
function measurePublished(version) {
  const dir = mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'axios-baseline-'));
  run('npm', ['pack', `${PACKAGE}@${version}`, '--pack-destination', dir, '--ignore-scripts'], { cwd: dir });
  const tarball = readdirSync(dir).find((f) => f.endsWith('.tgz'));
  if (!tarball) {
    throw new Error(`npm pack did not produce a tarball for ${PACKAGE}@${version}`);
  }
  run('tar', ['-xzf', path.join(dir, tarball), '-C', dir]);
  return measure(path.join(dir, 'package'));
}

function formatBytes(bytes) {
  return `${bytes.toLocaleString('en-US')} B`;
}

function formatDelta(pr, base) {
  const diff = pr - base;
  if (diff === 0) {
    return '0 B (0.00%)';
  }
  const sign = diff > 0 ? '+' : '-';
  const pct = (Math.abs(diff) / base) * 100;
  return `${sign}${formatBytes(Math.abs(diff))} (${sign}${pct.toFixed(2)}%)`;
}

function renderComment(prSizes, baseSizes, version) {
  const rows = FILES.map((file) => {
    const pr = prSizes[file];
    const base = baseSizes[file];
    const prCell = formatBytes(pr);
    const baseCell = base === null ? 'n/a' : formatBytes(base);
    const deltaCell = base === null ? 'n/a' : formatDelta(pr, base);
    return `| \`${file}\` | ${prCell} | ${baseCell} | ${deltaCell} |`;
  });
  return [
    MARKER,
    '### Bundle size (gzip, level 9)',
    '',
    `Compared with the latest 1.x release on npm, \`${PACKAGE}@${version}\`.`,
    '',
    `| File | This PR | ${PACKAGE}@${version} | Change |`,
    '|---|---:|---:|---:|',
    ...rows,
    '',
    'Built from this pull request and updated on each push.',
    '',
  ].join('\n');
}

function commentFile() {
  return path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'bundle-size-comment.md');
}

function report() {
  for (const file of FILES) {
    if (!existsSync(path.join(process.cwd(), file))) {
      throw new Error(`${file} is missing; did the build run?`);
    }
  }
  const prSizes = measure(process.cwd());
  const version = latestV1Version();
  const baseSizes = measurePublished(version);
  const body = renderComment(prSizes, baseSizes, version);

  writeFileSync(commentFile(), body);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
  }
  console.log(body);
}

// Creates the comment, or updates the existing one identified by MARKER. Uses GH_TOKEN from the environment.
function comment() {
  const repo = process.env.GITHUB_REPOSITORY;
  const pr = process.env.PR_NUMBER;
  if (!repo || !pr) {
    throw new Error('GITHUB_REPOSITORY and PR_NUMBER must be set');
  }
  const file = commentFile();
  if (!existsSync(file)) {
    throw new Error(`${file} is missing; run the report step first`);
  }

  const existing = run('gh', [
    'api',
    '--paginate',
    '--jq',
    `.[] | select(.body | contains("${MARKER}")) | .id`,
    `repos/${repo}/issues/${pr}/comments`,
  ]).trim();
  const id = existing.split('\n').find(Boolean);

  if (id) {
    run('gh', ['api', '--method', 'PATCH', `repos/${repo}/issues/comments/${id}`, '-F', `body=@${file}`]);
    console.log(`Updated bundle size comment ${id} on PR #${pr}`);
  } else {
    run('gh', ['api', '--method', 'POST', `repos/${repo}/issues/${pr}/comments`, '-F', `body=@${file}`]);
    console.log(`Created bundle size comment on PR #${pr}`);
  }
}

const commands = { report, comment };
const command = process.argv[2];
if (!commands[command]) {
  console.error('usage: bundle-size.mjs <report|comment>');
  process.exit(2);
}
commands[command]();
