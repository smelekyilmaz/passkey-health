import { config } from '../src/config/env.js';
import { openDatabase } from '../src/database/connection.js';

const [username, email, specialty = 'Genel Tıp'] = process.argv.slice(2);
if (config.nodeEnv !== 'development' || !['localhost', '127.0.0.1'].includes(config.host)
  || config.rpId !== 'localhost' || !username || !email || !specialty.trim() || specialty.length > 80) {
  throw new Error('Yalnızca yerel geliştirmede demo kullanıcı adı ve e-postasıyla çalıştırın.');
}
const database = openDatabase();
try {
  const result = database.prepare(`
    UPDATE users SET role = 'doctor', specialty = ?, updated_at = ?
    WHERE username = ? AND email = ? AND role = 'patient' AND last_login_at IS NOT NULL
  `).run(specialty.trim(), Date.now(), username.trim().toLowerCase(), email.trim().toLowerCase());
  if (!result.changes) throw new Error('Giriş yapmış eşleşen hasta bulunamadı.');
  console.log('Demo doktor rolü verildi.');
} finally {
  database.close();
}
