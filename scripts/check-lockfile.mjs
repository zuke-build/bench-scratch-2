// Fails when package-lock.json has a package not fetched over HTTPS from
// registry.npmjs.org, or whose integrity is weaker than SHA-512.
import { readFileSync } from 'node:fs';

const file = process.argv[2] || 'package-lock.json';
const lock = JSON.parse(readFileSync(file, 'utf8'));
const problems = [];

function check(name, entry) {
  if (entry.link || entry.inBundle) return;
  if (typeof entry.resolved !== 'string') {
    problems.push(`${name}: no "resolved" URL`);
  } else {
    let url;
    try {
      url = new URL(entry.resolved);
    } catch {
      problems.push(`${name}: invalid resolved URL ${entry.resolved}`);
    }
    if (url && (url.protocol !== 'https:' || url.hostname !== 'registry.npmjs.org' ||
        url.port || url.username || url.password)) {
      problems.push(`${name}: not fetched over HTTPS from registry.npmjs.org (${entry.resolved})`);
    }
  }
  const hashes = typeof entry.integrity === 'string' ? entry.integrity.trim().split(/\s+/) : [];
  if (!hashes.length || !hashes.every((h) => /^sha512-[A-Za-z0-9+/]{86}==(\?.*)?$/.test(h))) {
    problems.push(`${name}: integrity is missing or weaker than SHA-512 (${entry.integrity})`);
  }
}

for (const [path, entry] of Object.entries(lock.packages || {})) {
  if (path !== '') check(path, entry);
}
(function walk(deps, prefix) {
  for (const [n, e] of Object.entries(deps || {})) {
    check(prefix + n, e);
    walk(e.dependencies, `${prefix}${n} > `);
  }
})(lock.dependencies, '');

if (problems.length) {
  for (const p of problems) console.error(`::error file=${file}::${p}`);
  process.exit(1);
}
console.log(`${file}: all packages use https://registry.npmjs.org with SHA-512 integrity`);
