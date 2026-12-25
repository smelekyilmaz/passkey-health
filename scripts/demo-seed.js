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
  const columns = database.pragma('table_info(users)').map((column) => column.name);
  if (!columns.includes('approval_mode')) {
    throw new Error('Veritabanı güncel değil. Önce npm run db:migrate çalıştırın.');
  }
  const { added, updated, skipped } = seedDemoDoctors(database);
  console.log(`Kurgusal doktorlar: ${added} eklendi, ${updated} otomatik onaya geçti, ${skipped} zaten hazırdı.`);
} finally {
  database.close();
}
