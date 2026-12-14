#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const {
  onlineBackup,
  parseArgs,
  resolvePath,
  timestamp,
  verifyDatabase
} = require('./sqlite-tools.cjs');

const HELP = `Flowra verified SQLite restore

Usage:
  node scripts/restore-sqlite.cjs --backup <file> --target <file> [options]

Options:
  --backup <file>       Backup database to verify/restore (required)
  --target <file>       Restore destination (required)
  --apply               Write the restored database; default is validation-only
  --replace             Permit replacement when target exists
  --confirm-stopped     Confirm Flowra/PM2 is stopped before replacement
  --help                Show this help

Safe defaults:
  Without --apply, the script only verifies and reports its plan.
  A new target is never overwritten. Replacing requires --apply --replace
  --confirm-stopped. Existing DB/WAL/SHM files are archived, never deleted.`;

function archiveExisting(target, suffix) {
  const archived = [];
  for (const candidate of [target, `${target}-wal`, `${target}-shm`]) {
    if (!fs.existsSync(candidate)) continue;
    const archive = `${candidate}.pre-restore-${suffix}`;
    if (fs.existsSync(archive)) throw new Error(`Archive path already exists: ${archive}`);
    fs.renameSync(candidate, archive);
    archived.push([candidate, archive]);
  }
  return archived;
}

function rollbackArchives(archived) {
  for (const [original, archive] of [...archived].reverse()) {
    if (!fs.existsSync(original) && fs.existsSync(archive)) fs.renameSync(archive, original);
  }
}

function preserveFailedRestore(target, suffix) {
  if (!fs.existsSync(target)) return null;
  const failed = `${target}.failed-restore-${suffix}`;
  fs.renameSync(target, failed);
  return failed;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return;
  }
  if (!args.backup || !args.target) throw new Error('--backup and --target are required');

  const backup = resolvePath(args.backup);
  const target = resolvePath(args.target);
  if (!fs.existsSync(backup)) throw new Error(`Backup does not exist: ${backup}`);
  if (backup === target) throw new Error('Backup and target must be different files');

  const details = verifyDatabase(backup);
  const existingArtifacts = [target, `${target}-wal`, `${target}-shm`].filter(candidate => fs.existsSync(candidate));
  const targetExists = existingArtifacts.length > 0;
  console.log(`Backup verified: ${backup}`);
  console.log(`SHA-256: ${details.sha256}`);
  console.log(`Target: ${target}${targetExists ? ' (exists)' : ' (new)'}`);

  if (!args.apply) {
    console.log('Validation only; no files changed. Add --apply to restore.');
    return;
  }
  if (targetExists && (!args.replace || !args['confirm-stopped'])) {
    throw new Error('Existing target requires both --replace and --confirm-stopped');
  }

  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const stage = `${target}.restore-partial-${process.pid}`;
  const suffix = timestamp();
  let archived = [];
  try {
    if (fs.existsSync(stage)) throw new Error(`Staging path already exists: ${stage}`);
    await onlineBackup(backup, stage);
    const stagedDetails = verifyDatabase(stage);
    if (stagedDetails.sha256 !== details.sha256) {
      throw new Error('Staged restore checksum differs from verified backup');
    }
    if (targetExists) archived = archiveExisting(target, suffix);
    fs.renameSync(stage, target);
    verifyDatabase(target);
    console.log(`Restore complete and verified: ${target}`);
    for (const [, archive] of archived) console.log(`Preserved previous file: ${archive}`);
  } catch (error) {
    if (fs.existsSync(stage)) fs.rmSync(stage, { force: true });
    const failedRestore = archived.length ? preserveFailedRestore(target, suffix) : null;
    rollbackArchives(archived);
    if (failedRestore) console.error(`Preserved failed restored file: ${failedRestore}`);
    throw error;
  }
}

main().catch(error => {
  console.error(`Restore failed: ${error.message}`);
  process.exitCode = 1;
});
