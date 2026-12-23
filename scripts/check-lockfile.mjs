import fs from 'node:fs';

const file = process.argv[2] || 'package-lock.json';
const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
const problems = [];

function checkUrl(name, resolved) {
  let url;
  try {
    url = new URL(resolved);
  } catch {
    return `${name}: invalid resolved URL "${resolved}"`;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'registry.npmjs.org' || url.port || url.username || url.password) {
    return `${name}: not fetched over HTTPS from registry.npmjs.org (${resolved})`;
  }
  return null;
}

function checkIntegrity(name, integrity) {
  if (typeof integrity !== 'string' || !integrity.trim()) {
    return `${name}: missing integrity hash`;
  }
  const bad = integrity.trim().split(/\s+/).filter((h) => !/^sha512-[A-Za-z0-9+/]+={0,2}(\?.*)?$/.test(h));
  return bad.length ? `${name}: integrity weaker than SHA-512 or malformed (${integrity})` : null;
}

function check(name, entry) {
  if (entry.link) return;
  if (!entry.resolved) {
    problems.push(`${name}: no resolved URL`);
  } else {
    const p = checkUrl(name, entry.resolved);
    if (p) problems.push(p);
  }
  const p = checkIntegrity(name, entry.integrity);
  if (p) problems.push(p);
}

for (const [name, entry] of Object.entries(lock.packages || {})) {
  if (name === '') continue;
  check(name, entry);
}

(function walk(deps, prefix) {
  for (const [name, entry] of Object.entries(deps || {})) {
    check(prefix + name, entry);
    walk(entry.dependencies, `${prefix}${name} > `);
  }
})(lock.dependencies, '');

if (problems.length) {
  console.error(`${file} has ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`${file}: all packages use https://registry.npmjs.org with SHA-512 integrity.`);
