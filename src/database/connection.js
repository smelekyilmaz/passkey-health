import Database from 'better-sqlite3';
import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const publicDirectory = path.join(projectRoot, 'public');

function isWithinPublicDirectory(filePath) {
  const relativePath = path.relative(publicDirectory, filePath);
  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
}

export function openDatabase({ databasePath = config.databasePath } = {}) {
  if (typeof databasePath !== 'string' || databasePath.length === 0) {
    throw new TypeError('DATABASE_PATH geçerli bir dosya yolu olmalıdır.');
  }

  const isMemoryDatabase = databasePath === ':memory:';
  const resolvedPath = isMemoryDatabase
    ? databasePath
    : path.isAbsolute(databasePath)
      ? path.normalize(databasePath)
      : path.resolve(projectRoot, databasePath);
  if (!isMemoryDatabase && isWithinPublicDirectory(resolvedPath)) {
    throw new Error('Veritabanı public klasörünün dışında tutulmalıdır.');
  }

  let database;
  try {
    if (!isMemoryDatabase) {
      mkdirSync(path.dirname(resolvedPath), { recursive: true, mode: 0o700 });
    }

    database = new Database(resolvedPath);
    database.pragma('foreign_keys = ON');
    database.pragma('busy_timeout = 5000');

    if (!isMemoryDatabase) {
      database.pragma('journal_mode = WAL');
      database.pragma('synchronous = NORMAL');
      chmodSync(resolvedPath, 0o600);
    }

    return database;
  } catch (error) {
    if (database?.open) {
      database.close();
    }
    throw new Error('Veritabanı bağlantısı kurulamadı.', { cause: error });
  }
}

export function closeDatabase(database) {
  if (database?.open) {
    database.close();
  }
}