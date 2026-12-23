// Fails when a package in a package-lock.json is not fetched over HTTPS from
// registry.npmjs.org, or has a missing/weaker-than-SHA-512 integrity hash.
import fs from 'node:fs';

const problems = [];

function checkEntry(file, name, entry) {
  if (!entry || typeof entry !== 'object' || entry.link) return;
  const resolved = entry.resolved;
  if (resolved === undefined) {
    // Root project, workspaces and bundled deps have no resolved URL.
    if (entry.inBundle || entry.bundled) return;
    if (name === '' || !name.includes('node_modules/')) return;
    problems.push(`${file}: ${name}: no "resolved" URL`);
    return;
  }
  let url;
  try {
    url = new URL(resolved);
  } catch {
    problems.push(`${file}: ${name}: invalid resolved URL ${resolved}`);
    return;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'registry.npmjs.org' ||
      url.username || url.password || url.port) {
    problems.push(`${file}: ${name}: not fetched over HTTPS from registry.npmjs.org (${resolved})`);
  }
  const integrity = entry.integrity;
  if (typeof integrity !== 'string' || !integrity.trim()) {
    problems.push(`${file}: ${name}: missing integrity hash`);
  } else if (!integrity.trim().split(/\s+/).every((h) => /^sha512-[A-Za-z0-9+/]{86}==(\?.*)?$/.test(h))) {
    problems.push(`${file}: ${name}: integrity is not SHA-512 (${integrity})`);
  }
}

function walkV1(file, deps, prefix) {
  for (const [name, dep] of Object.entries(deps || {})) {
    checkEntry(file, prefix + name, dep);
    walkV1(file, dep.dependencies, `${prefix}${name}>`);
  }
}

for (const file of process.argv.slice(2)) {
  const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (lock.packages) {
    for (const [name, entry] of Object.entries(lock.packages)) checkEntry(file, name, entry);
  }
  if (lock.dependencies) walkV1(file, lock.dependencies, '');
}

if (problems.length) {
  for (const p of problems) console.error(`::error::${p}`);
  process.exit(1);
}
console.log('Lockfile check passed');
