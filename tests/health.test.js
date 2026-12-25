import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

function contentSecurityPolicy(nodeEnv, expectedOrigin) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { createApp } = await import('./src/app.js');
    const { default: request } = await import('supertest');
    const response = await request(createApp()).get('/login.html');
    console.log('CSP=' + response.headers['content-security-policy']);
  `], {
    env: { ...process.env, NODE_ENV: nodeEnv, EXPECTED_ORIGIN: expectedOrigin },
    encoding: 'utf8',
  });
  assert.equal(status, 0, stderr);
  return stdout.match(/CSP=(.+)/)[1].split(';');
}

describe('Aşama 0 temel HTTP işlevleri', () => {
  it('health endpoint beklenen uygulama durumunu döndürür', async () => {
    const response = await request(app)
      .get('/api/health')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.deepEqual(response.body, {
      success: true,
      status: 'ok',
      application: 'Passkey Health',
      version: '1.0.0',
    });
  });

  it('bulunmayan API adresi 404 yanıtı verir', async () => {
    const response = await request(app)
      .get('/api/not-found')
      .expect('Content-Type', /json/)
      .expect(404);

    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'NOT_FOUND');
  });

  it('başlangıç HTML, CSS ve JavaScript dosyalarını sunar', async () => {
    await request(app).get('/').expect('Content-Type', /html/).expect(200);
    await request(app).get('/css/style.css').expect('Content-Type', /text\/css/).expect(200);
    await request(app).get('/js/app.js').expect('Content-Type', /javascript/).expect(200);
  });

  it('.env dosyasını HTTP üzerinden sunmaz', async () => {
    await request(app).get('/.env').expect(404);
  });

  it('güvenlik başlıklarını etkinleştirir', async () => {
    const response = await request(app).get('/api/health').expect(200);

    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['x-powered-by'], undefined);
    assert.equal(response.headers['strict-transport-security'], undefined);
  });

  it('yerel HTTP geliştirmede yalnızca upgrade-insecure-requests yönergesi gönderilmez', () => {
    const local = contentSecurityPolicy('development', 'http://localhost:3000');
    const production = contentSecurityPolicy('production', 'https://demo.example.test');
    assert.ok(!local.includes('upgrade-insecure-requests'));
    assert.deepEqual(local, production.filter((directive) => directive !== 'upgrade-insecure-requests'));
  });

  it('HTTPS ortamında upgrade-insecure-requests yönergesi korunur', () => {
    for (const nodeEnv of ['production', 'development']) {
      assert.ok(contentSecurityPolicy(nodeEnv, 'https://demo.example.test').includes('upgrade-insecure-requests'));
    }
  });

  it('trust proxy yalnızca açıkça yapılandırılmış tek güvenilen proxy için etkinleşir', () => {
    assert.equal(createApp({ trustProxy: false }).get('trust proxy'), false);
    assert.equal(createApp({ trustProxy: 1 }).get('trust proxy'), 1);

    const valid = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import('./src/config/env.js').then(({config}) => console.log(config.trustProxy))"], {
      cwd: process.cwd(),
      env: { ...process.env, TRUST_PROXY: '1' },
      encoding: 'utf8',
    });
    assert.equal(valid.status, 0);
    assert.match(valid.stdout.replace(/\x1B\[[0-9;]*m/g, '').trim(), /(^|\n)1($|\n)/);

    const invalid = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import('./src/config/env.js')"], {
      cwd: process.cwd(),
      env: { ...process.env, TRUST_PROXY: '2' },
      encoding: 'utf8',
    });
    assert.notEqual(invalid.status, 0);
  });

  it('JSON istek gövdesi 16 KB sınırını aşınca 413 döndürür', async () => {
    const response = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send({ value: 'x'.repeat(17 * 1024) })
      .expect('Content-Type', /json/)
      .expect(413);

    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'REQUEST_ERROR');
  });
});