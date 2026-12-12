import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { closeDatabase, openDatabase } from './connection.js';

const migrationsDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export function loadMigrations() {
  return readdirSync(migrationsDirectory)
    .filter((fileName) => fileName.endsWith('.sql'))
    .map((fileName) => {
      const match = /^(\d+)_([a-z0-9_-]+)\.sql$/i.exec(fileName);
      if (!match) {
        throw new Error(`Migration dosya adı geçersiz: ${fileName}`);
      }

      return {
        version: Number(match[1]),
        name: match[2],
        sql: readFileSync(path.join(migrationsDirectory, fileName), 'utf8'),
      };
    })
    .sort((left, right) => left.version - right.version);
}

export function applyMigrations(database, migrations = loadMigrations()) {
  const versions = new Set();
  for (const migration of migrations) {
    if (!Number.isInteger(migration.version) || migration.version < 1
      || typeof migration.name !== 'string' || typeof migration.sql !== 'string'
      || versions.has(migration.version)) {
      throw new TypeError('Migration tanımı geçersiz veya sürüm numarası yinelenmiş.');
    }
    versions.add(migration.version);
  }

  const applyPendingMigrations = database.transaction(() => {
    database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY CHECK (version > 0),
        name TEXT NOT NULL UNIQUE,
        applied_at INTEGER NOT NULL CHECK (applied_at >= 0)
      )
    `);

    const hasVersion = database.prepare(
      'SELECT 1 FROM schema_migrations WHERE version = ?',
    );
    const recordVersion = database.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
    );

    for (const migration of migrations) {
      if (hasVersion.get(migration.version)) {
        continue;
      }

      database.exec(migration.sql);
      recordVersion.run(migration.version, migration.name, Date.now());
    }
  });

  applyPendingMigrations.immediate();
  return database.prepare(
    'SELECT version, name, applied_at AS appliedAt FROM schema_migrations ORDER BY version',
  ).all();
}

function isMainModule() {
  return process.argv[1] !== undefined
    && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
}

if (isMainModule()) {
  let database;
  try {
    database = openDatabase();
    const appliedMigrations = applyMigrations(database);
    console.log(`Veritabanı migration kontrolü tamamlandı (${appliedMigrations.length} migration).`);
  } catch (error) {
    console.error('Veritabanı migration işlemi başarısız oldu:', error.message);
    process.exitCode = 1;
  } finally {
    closeDatabase(database);
  }
}