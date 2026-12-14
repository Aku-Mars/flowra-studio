#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const tracked = spawnSync('git', ['ls-files', '-z', '--', 'flowra'], {
  cwd: path.dirname(root),
  encoding: 'utf8'
});
if (tracked.status !== 0) throw new Error('Unable to list tracked files');

const patterns = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['GitHub token', /\bgh[opsu]_[A-Za-z0-9]{30,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{30,}\b/],
  ['generic assigned secret', /(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*[:=]\s*['"][A-Za-z0-9_-]{24,}['"]/i]
];
const allowedExtensions = new Set(['.cjs', '.js', '.json', '.md', '.yaml', '.yml', '.env', '.example', '.html', '.css']);
const findings = [];

for (const relative of tracked.stdout.split('\0').filter(Boolean)) {
  const file = path.resolve(path.dirname(root), relative);
  const extension = path.extname(file).toLowerCase();
  if (!allowedExtensions.has(extension) && path.basename(file) !== '.env.example') continue;
  const buffer = fs.readFileSync(file);
  if (buffer.includes(0)) continue;
  const lines = buffer.toString('utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const [label, pattern] of patterns) {
      if (pattern.test(line)) findings.push(`${relative}:${index + 1}: ${label}`);
    }
  });
}

if (findings.length) {
  console.error('Potential secrets found (values intentionally suppressed):');
  findings.forEach(finding => console.error(finding));
  process.exitCode = 1;
} else {
  console.log('Secret scan passed: no high-confidence credential patterns in tracked text files');
}
