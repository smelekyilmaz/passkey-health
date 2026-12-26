import { existsSync } from 'node:fs';
import { config } from '../src/config/env.js';
import { openDatabase } from '../src/database/connection.js';
import { cleanDemoVisits, seedDemoVisits } from '../src/database/demoVisits.js';

function run([argument, ...rest]) {
  if (config.nodeEnv !== 'development' || !['localhost', '127.0.0.1'].includes(config.host)
    || config.rpId !== 'localhost') {
    throw new Error('Örnek veri komutları yalnızca yerel geliştirme ortamında çalışır.');
  }
  if (!argument || rest.length) {
    throw new Error('Doktorun kullanıcı adını yazın: npm run demo:visits -- <doktor kullanıcı adı>');
  }
  if (!existsSync(config.databasePath)) {
    throw new Error('Veritabanı bulunamadı. Önce npm run db:migrate çalıştırın.');
  }

  const database = openDatabase();
  try {
    if (!database.pragma('table_info(appointments)').some((column) => column.name === 'visit_type')) {
      throw new Error('Veritabanı güncel değil. Önce npm run db:migrate çalıştırın.');
    }
    if (argument === '--clean') {
      const { patients, appointments } = cleanDemoVisits(database);
      console.log(`Örnek veri silindi: ${patients} kurgusal hasta, ${appointments} randevu.`);
      return;
    }
    const result = seedDemoVisits(database, argument);
    if (!result.added) {
      console.log('Örnek veri zaten var, hiçbir kayıt eklenmedi. Yenilemek için önce npm run demo:visits:clean çalıştırın.');
      return;
    }
    const format = (options) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', ...options });
    const times = result.nextDay.map((time) => format({ hour: '2-digit', minute: '2-digit' }).format(time)).join(', ');
    console.log([
      `Kurgusal örnek veri eklendi: ${result.patients} hasta.`,
      `Geçmiş: ${result.completed} tamamlanmış (${result.paid} ödenmiş), ${result.cancelled} iptal, ${result.rejected} ret, ${result.no_show} gelmedi, ${result.ratings} puan.`,
      `Gelecek: ${result.scheduled} planlanmış, ${result.pending} onay bekleyen.`,
      `Sonraki iş günü ${format({ dateStyle: 'long' }).format(result.nextDay[0])}: ${times}.`,
    ].join('\n'));
  } finally {
    database.close();
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
