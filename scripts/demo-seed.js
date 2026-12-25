import { existsSync } from 'node:fs';
import { config } from '../src/config/env.js';
import { openDatabase } from '../src/database/connection.js';
import { seedDemoDoctors } from '../src/database/demoDoctors.js';

if (config.nodeEnv !== 'development' || !['localhost', '127.0.0.1'].includes(config.host)
  || config.rpId !== 'localhost') {
  throw new Error('Demo verisi yalnızca yerel geliştirme ortamında eklenebilir.');
}
if (!existsSync(config.databasePath)) {
  throw new Error('Veritabanı bulunamadı. Önce npm run db:migrate çalıştırın.');
}

const database = openDatabase();
try {
  const { added, skipped } = seedDemoDoctors(database);
  console.log(`Kurgusal doktorlar: ${added} eklendi, ${skipped} zaten kayıtlıydı.`);
} finally {
  database.close();
}
