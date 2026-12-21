import assert from 'node:assert/strict';
import { it } from 'node:test';
import { errorHandler } from '../src/middleware/errorHandler.js';

it('beklenmeyen hata ayrıntılarını yanıta veya sunucu günlüğüne yazmaz', (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const marker = 'synthetic-private-marker';
  const error = Object.assign(new Error(marker), { body: marker });
  const response = {
    status(code) {
      assert.equal(code, 500);
      return this;
    },
    json(body) { return body; },
  };
  const body = errorHandler(error, { path: '/api/appointments' }, response);
  assert.ok(!JSON.stringify(body).includes(marker));
  for (const { arguments: args } of log.mock.calls) {
    assert.ok(!args.some((arg) => String(arg).includes(marker) || JSON.stringify(arg)?.includes(marker)));
  }
});
