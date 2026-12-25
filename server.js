import { createApp } from './src/app.js';
import { config } from './src/config/env.js';
import { closeDatabase, openDatabase } from './src/database/connection.js';
import { applyMigrations } from './src/database/migrate.js';

let database;
try {
  database = openDatabase();
  const migrations = applyMigrations(database);
  console.log(`Veritabanı hazır (${migrations.length} migration).`);
} catch {
  closeDatabase(database);
  console.error('Veritabanı başlatılamadı; HTTP sunucusu güvenli biçimde başlatılmadı.');
  process.exitCode = 1;
}

if (database?.open) {
  const app = createApp({ database });
  const server = app.listen(config.port, config.host, () => {
    console.log(`Passkey Health http://${config.host}:${config.port} adresinde çalışıyor.`);
  });

  let isShuttingDown = false;

  function shutdown(signal) {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    console.log(`${signal} alındı; sunucu bağlantıları kapatılıyor.`);

    server.close((error) => {
      app.locals.challengeService?.close();
      app.locals.sessionStore?.stop();
      closeDatabase(database);
      if (error) {
        console.error('Sunucu kapatılırken hata oluştu.');
        process.exitCode = 1;
      }
    });
  }

  server.on('error', () => {
    app.locals.challengeService?.close();
    app.locals.sessionStore?.stop();
    closeDatabase(database);
    console.error('HTTP sunucusu başlatılamadı.');
    process.exitCode = 1;
  });

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}