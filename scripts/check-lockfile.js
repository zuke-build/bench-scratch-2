// Verifies that every package in a npm lockfile (v2 or newer) is fetched over HTTPS
// from registry.npmjs.org and carries a SHA-512 integrity hash.
//
// Usage: node scripts/check-lockfile.js <path to package-lock.json>
// Exits with 1 and lists every violation when the lockfile fails the check.

import fs from 'node:fs';

const REGISTRY_HOST = 'registry.npmjs.org';

function checkEntry(path, entry) {
  const problems = [];

  // Workspace links and packages bundled inside a parent tarball are not fetched on their own.
  if (entry.link === true || entry.inBundle === true) {
    return problems;
  }

  if (typeof entry.resolved !== 'string') {
    problems.push('no "resolved" URL');
  } else {
    let url = null;
    try {
      url = new URL(entry.resolved);
    } catch {
      problems.push(`"resolved" is not a valid URL: ${entry.resolved}`);
    }
    if (url) {
      if (url.protocol !== 'https:') {
        problems.push(`"resolved" is not HTTPS: ${entry.resolved}`);
      }
      if (url.hostname !== REGISTRY_HOST || url.port !== '' || url.username || url.password) {
        problems.push(`"resolved" is not from ${REGISTRY_HOST}: ${entry.resolved}`);
      }
    }
  }

  if (typeof entry.integrity !== 'string' || entry.integrity.trim() === '') {
    problems.push('no "integrity" hash');
  } else {
    // An integrity field may list several hashes separated by spaces; every one must be SHA-512.
    const hashes = entry.integrity.trim().split(/\s+/);
    const weak = hashes.filter((hash) => !hash.startsWith('sha512-'));
    if (weak.length > 0) {
      problems.push(`"integrity" is weaker than SHA-512: ${weak.join(' ')}`);
    }
  }

  return problems.map((problem) => `${path}: ${problem}`);
}

function main(file) {
  const lock = JSON.parse(fs.readFileSync(file, 'utf8'));

  if (!lock.packages || typeof lock.packages !== 'object') {
    console.error(
      `${file}: no "packages" section; lockfileVersion ${lock.lockfileVersion} is not supported`
    );
    return 1;
  }

  const violations = [];
  let checked = 0;
  for (const [path, entry] of Object.entries(lock.packages)) {
    // The empty key is the root project, which is not fetched.
    if (path === '') continue;
    checked++;
    violations.push(...checkEntry(path, entry));
  }

  if (violations.length > 0) {
    console.error(`${violations.length} problem(s) found in ${file}:`);
    for (const violation of violations) console.error(`  ${violation}`);
    return 1;
  }

  console.log(
    `${file}: ${checked} package(s) fetched over HTTPS from ${REGISTRY_HOST} with SHA-512 integrity`
  );
  return 0;
}

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/check-lockfile.js <package-lock.json>');
  process.exit(2);
}
process.exitCode = main(file);
