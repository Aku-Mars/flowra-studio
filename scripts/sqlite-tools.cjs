const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const flowraRoot = path.resolve(__dirname, '..');
const backendRequire = createRequire(path.join(flowraRoot, 'backend', 'package.json'));
const Database = backendRequire('better-sqlite3');

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function resolvePath(value) {
  return path.resolve(process.cwd(), value);
}

function sha256(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

function verifyDatabase(file) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma('integrity_check');
    const integrityErrors = integrity.filter(row => Object.values(row)[0] !== 'ok');
    const foreignKeyErrors = db.pragma('foreign_key_check');
    if (integrityErrors.length || foreignKeyErrors.length) {
      throw new Error(
        `SQLite verification failed: ${integrityErrors.length} integrity error(s), ` +
        `${foreignKeyErrors.length} foreign-key error(s)`
      );
    }
    return {
      bytes: fs.statSync(file).size,
      sha256: sha256(file),
      integrity: 'ok',
      foreignKeyErrors: 0
    };
  } finally {
    db.close();
  }
}

async function onlineBackup(source, destination) {
  const sourceDb = new Database(source, { readonly: true, fileMustExist: true });
  try {
    await sourceDb.backup(destination);
  } finally {
    sourceDb.close();
  }
}

function writeManifest(databaseFile, details, source) {
  const manifest = {
    format: 'flowra-sqlite-backup-v1',
    createdAt: new Date().toISOString(),
    source: path.basename(source),
    database: path.basename(databaseFile),
    ...details
  };
  fs.writeFileSync(`${databaseFile}.json`, `${JSON.stringify(manifest, null, 2)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
    mode: 0o600
  });
  return manifest;
}

function parseArgs(argv) {
  const args = { positional: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith('--')) {
      args.positional.push(value);
      continue;
    }
    const [rawKey, inlineValue] = value.slice(2).split('=', 2);
    if (inlineValue !== undefined) {
      args[rawKey] = inlineValue;
    } else if (argv[index + 1] && !argv[index + 1].startsWith('--')) {
      args[rawKey] = argv[index + 1];
      index += 1;
    } else {
      args[rawKey] = true;
    }
  }
  return args;
}

module.exports = {
  Database,
  flowraRoot,
  onlineBackup,
  parseArgs,
  resolvePath,
  timestamp,
  verifyDatabase,
  writeManifest
};
