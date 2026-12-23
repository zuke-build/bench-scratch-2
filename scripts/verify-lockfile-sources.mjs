#!/usr/bin/env node
// Verifies that every package in a package-lock.json is fetched over HTTPS from
// registry.npmjs.org and carries a SHA-512 (or stronger) integrity hash.
//
// Usage: node scripts/verify-lockfile-sources.mjs [path/to/package-lock.json]
// Exits with status 1 and lists every violation when the lockfile fails the check.

import { readFileSync } from 'node:fs';

const ALLOWED_PROTOCOL = 'https:';
const ALLOWED_HOST = 'registry.npmjs.org';
const REQUIRED_INTEGRITY_PREFIX = 'sha512-';

const lockfilePath = process.argv[2] || 'package-lock.json';
const lock = JSON.parse(readFileSync(lockfilePath, 'utf8'));

const problems = [];

function checkResolved(name, entry) {
  if (typeof entry.resolved !== 'string' || entry.resolved === '') {
    problems.push(`${name}: no "resolved" URL`);
    return;
  }

  let url;
  try {
    url = new URL(entry.resolved);
  } catch {
    problems.push(`${name}: "resolved" is not a valid URL (${entry.resolved})`);
    return;
  }

  if (
    url.protocol !== ALLOWED_PROTOCOL ||
    url.hostname !== ALLOWED_HOST ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== ''
  ) {
    problems.push(`${name}: fetched from ${entry.resolved}, expected https://${ALLOWED_HOST}/`);
  }
}

function checkIntegrity(name, entry) {
  if (typeof entry.integrity !== 'string' || entry.integrity.trim() === '') {
    problems.push(`${name}: no "integrity" hash`);
    return;
  }

  // An integrity field may list several hashes separated by whitespace.
  // Every one of them must be SHA-512, so no weaker hash can be used.
  const hashes = entry.integrity.trim().split(/\s+/);
  const weak = hashes.filter((hash) => !hash.startsWith(REQUIRED_INTEGRITY_PREFIX));
  if (weak.length > 0) {
    problems.push(`${name}: integrity is weaker than SHA-512 (${weak.join(' ')})`);
  }
}

function checkEntry(name, entry) {
  // Workspace links point at local folders and are not downloaded from a registry.
  if (entry.link === true) {
    return;
  }
  checkResolved(name, entry);
  checkIntegrity(name, entry);
}

// lockfileVersion 2 and 3 keep every package in "packages", keyed by install path.
// The empty key is the root project itself and is not downloaded.
if (lock.packages && typeof lock.packages === 'object') {
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (key === '') {
      continue;
    }
    checkEntry(key, entry);
  }
}

// lockfileVersion 1 keeps packages in a nested "dependencies" tree.
function walkV1(dependencies, prefix) {
  for (const [name, entry] of Object.entries(dependencies)) {
    const path = `${prefix}${name}`;
    checkEntry(path, entry);
    if (entry.dependencies) {
      walkV1(entry.dependencies, `${path} > `);
    }
  }
}

if (lock.dependencies && typeof lock.dependencies === 'object') {
  walkV1(lock.dependencies, '');
}

if (problems.length > 0) {
  console.error(`${lockfilePath} failed the source and integrity check:`);
  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }
  process.exit(1);
}

console.log(`${lockfilePath}: every package is fetched from https://${ALLOWED_HOST}/ with a SHA-512 integrity hash.`);
