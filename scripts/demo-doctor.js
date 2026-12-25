import { config } from '../src/config/env.js';
import { openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { DoctorInviteRepository } from '../src/database/repositories/doctorInvite.repository.js';

if (config.nodeEnv !== 'development' || !['localhost', '127.0.0.1'].includes(config.host)
  || config.rpId !== 'localhost' || config.databasePath === ':memory:'
  || process.argv.length !== 2 || !process.stdout.isTTY) {
  throw new Error('Yerel geliştirme terminalinde parametresiz node scripts/demo-doctor.js çalıştırın.');
}

const database = openDatabase();
try {
  applyMigrations(database);
  const code = new DoctorInviteRepository(database).issue();
  process.stdout.write(`Tek kullanımlık doktor daveti (30 dakika geçerli)\n${code}\n`);
} finally {
  database.close();
}
