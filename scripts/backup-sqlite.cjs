#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const {
  flowraRoot,
  onlineBackup,
  parseArgs,
  resolvePath,
  timestamp,
  verifyDatabase,
  writeManifest
} = require('./sqlite-tools.cjs');

const HELP = `Flowra WAL-safe SQLite backup

Usage:
  node scripts/backup-sqlite.cjs [options]

Options:
  --source <file>       Source DB (default: FLOWRA_DB_PATH or backend/db/database.sqlite)
  --output <file>       Exact backup path (default: backups/flowra-<timestamp>.sqlite)
  --output-dir <dir>    Directory used by the generated backup name
  --help                Show this help

The SQLite online backup API captures a consistent snapshot while WAL mode is active.
Existing output files are never overwritten. A SHA-256 manifest is written beside the DB.`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return;
  }

  const source = args.source
    ? resolvePath(args.source)
    : path.resolve(process.env.FLOWRA_DB_PATH || path.join(flowraRoot, 'backend', 'db', 'database.sqlite'));
  const outputDir = args['output-dir'] ? resolvePath(args['output-dir']) : path.join(flowraRoot, 'backups');
  const output = args.output
    ? resolvePath(args.output)
    : path.join(outputDir, `flowra-${timestamp()}.sqlite`);

  if (!fs.existsSync(source)) throw new Error(`Source database does not exist: ${source}`);
  if (fs.existsSync(output) || fs.existsSync(`${output}.json`)) {
    throw new Error(`Refusing to overwrite existing backup or manifest: ${output}`);
  }
  fs.mkdirSync(path.dirname(output), { recursive: true, mode: 0o700 });

  const partial = `${output}.partial-${process.pid}`;
  try {
    await onlineBackup(source, partial);
    const details = verifyDatabase(partial);
    fs.renameSync(partial, output);
    const manifest = writeManifest(output, details, source);
    console.log(`Backup verified: ${output}`);
    console.log(`SHA-256: ${manifest.sha256}`);
    console.log(`Bytes: ${manifest.bytes}`);
  } catch (error) {
    if (fs.existsSync(partial)) fs.rmSync(partial, { force: true });
    throw error;
  }
}

main().catch(error => {
  console.error(`Backup failed: ${error.message}`);
  process.exitCode = 1;
});
