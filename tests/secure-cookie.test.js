import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import { openDatabase } from '../src/database/connection.js';
import { applyMigrations } from '../src/database/migrate.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';

it('cookie Secure ayarı ortama uyar ve güvenilmeyen proxy başlığı yok sayılır', async () => {
  const database = openDatabase({ databasePath: ':memory:' });
  try {
    applyMigrations(database);
    const options = (trustProxy) => request(createApp({ database, trustProxy }))
      .post('/api/auth/login/options')
      .set('Origin', config.expectedOrigin)
      .set('X-Forwarded-Proto', 'https')
      .send({}).expect(200);
    const trusted = await options(1);
    const direct = await options(false);
    const production = config.nodeEnv === 'production';
    assert.equal(trusted.headers['set-cookie'][0].includes('Secure'), production);
    assert.equal(Boolean(direct.headers['set-cookie']), !production);
  } finally {
    database.close();
  }
});
