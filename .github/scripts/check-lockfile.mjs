// Verifies every package in package-lock.json is fetched over HTTPS from
// registry.npmjs.org and carries a SHA-512 integrity hash.
//
// Usage: node .github/scripts/check-lockfile.mjs [path/to/package-lock.json]

import { readFileSync } from 'node:fs';

const REGISTRY_HOST = 'registry.npmjs.org';
const path = process.argv[2] ?? 'package-lock.json';
const lock = JSON.parse(readFileSync(path, 'utf8'));

const problems = [];

function checkEntry(name, entry) {
  if (entry.link === true) {
    // Workspace links point at local directories and carry no registry data.
    return;
  }

  if (typeof entry.resolved !== 'string') {
    problems.push(`${name}: no "resolved" URL`);
  } else {
    let url;
    try {
      url = new URL(entry.resolved);
    } catch {
      problems.push(`${name}: "resolved" is not a valid URL: ${entry.resolved}`);
    }
    if (url && (url.protocol !== 'https:' || url.hostname !== REGISTRY_HOST)) {
      problems.push(`${name}: fetched from ${entry.resolved} (must be https://${REGISTRY_HOST})`);
    }
  }

  if (typeof entry.integrity !== 'string' || entry.integrity.trim() === '') {
    problems.push(`${name}: no "integrity" hash`);
  } else {
    // An SRI string may list several hashes separated by whitespace; every one
    // must be SHA-512, so that no weaker hash can be used to satisfy the check.
    for (const token of entry.integrity.trim().split(/\s+/)) {
      if (!token.startsWith('sha512-')) {
        problems.push(`${name}: integrity "${token.slice(0, 12)}..." is weaker than sha512`);
      }
    }
  }
}

// lockfileVersion 2 and 3: flat "packages" map, keyed by install path.
if (lock.packages && typeof lock.packages === 'object') {
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (key === '') continue; // the root project itself
    checkEntry(key, entry);
  }
}

// lockfileVersion 1 (and the legacy "dependencies" section of version 2):
// nested tree, walked recursively.
function walkLegacy(tree, prefix) {
  for (const [name, entry] of Object.entries(tree ?? {})) {
    const label = `${prefix}${name}`;
    checkEntry(label, entry);
    walkLegacy(entry.dependencies, `${label} > `);
  }
}
if (lock.lockfileVersion < 3) {
  walkLegacy(lock.dependencies, '');
}

if (problems.length > 0) {
  console.error(`${path}: ${problems.length} problem(s) found:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const count = Object.keys(lock.packages ?? {}).filter((k) => k !== '').length;
console.log(`${path}: all ${count} packages come from https://${REGISTRY_HOST} with sha512 integrity.`);
