#!/usr/bin/env node
// Verifies that every package in an npm lockfile (v1, v2 or v3) is fetched over
// HTTPS from registry.npmjs.org and carries only sha512 integrity hashes.
//
// Usage: node scripts/check-lockfile.mjs [path/to/package-lock.json]

import { readFileSync } from 'node:fs';

const ALLOWED_ORIGIN = 'https://registry.npmjs.org';
const SHA512_TOKEN = /^sha512-[A-Za-z0-9+/]{86}==$/;

const file = process.argv[2] ?? 'package-lock.json';
const lock = JSON.parse(readFileSync(file, 'utf8'));
const problems = [];
let checked = 0;

function checkEntry(name, entry) {
  // Nothing is fetched for workspace links, and bundled dependencies ship inside
  // their parent's tarball, which is checked on its own entry.
  if (entry.link || entry.inBundle || entry.bundled) return;
  checked++;

  if (typeof entry.resolved !== 'string') {
    problems.push(`${name}: no "resolved" URL`);
  } else {
    let url = null;
    try {
      url = new URL(entry.resolved);
    } catch {
      // handled below
    }
    if (
      !url ||
      url.protocol !== 'https:' ||
      url.hostname !== 'registry.npmjs.org' ||
      url.username ||
      url.password ||
      url.port
    ) {
      problems.push(`${name}: resolved "${entry.resolved}" is not ${ALLOWED_ORIGIN}/...`);
    }
  }

  const tokens = typeof entry.integrity === 'string' ? entry.integrity.trim().split(/\s+/) : [];
  if (tokens.length === 0 || tokens[0] === '') {
    problems.push(`${name}: no "integrity" hash`);
  }
  for (const token of tokens) {
    if (!SHA512_TOKEN.test(token)) {
      problems.push(`${name}: integrity "${token.slice(0, 16)}..." is not a sha512 hash`);
    }
  }
}

if (lock.packages && typeof lock.packages === 'object') {
  // lockfileVersion 2 and 3
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path === '') continue; // root project
    checkEntry(path, entry);
  }
} else if (lock.dependencies && typeof lock.dependencies === 'object') {
  // lockfileVersion 1
  const walk = (deps, prefix) => {
    for (const [name, entry] of Object.entries(deps)) {
      const path = `${prefix}${name}`;
      checkEntry(path, entry);
      if (entry.dependencies) walk(entry.dependencies, `${path} > `);
    }
  };
  walk(lock.dependencies, '');
}

if (checked === 0) {
  problems.push(`no packages found in ${file}`);
}

if (problems.length > 0) {
  console.error(`${file}: ${problems.length} problem(s) found:`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`${file}: all ${checked} packages are fetched over HTTPS from registry.npmjs.org with sha512 integrity.`);
