import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT, 1 ile 65535 arasında bir tam sayı olmalıdır.');
}

const sessionSecret = process.env.SESSION_SECRET ?? '';
if (Buffer.byteLength(sessionSecret, 'utf8') < 32) {
  throw new Error('SESSION_SECRET en az 32 bayt olmalıdır. .env dosyasını yapılandırın.');
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const expectedOrigin = process.env.EXPECTED_ORIGIN ?? 'http://localhost:3000';
const configuredDatabasePath = process.env.DATABASE_PATH ?? './data/passkey.sqlite';
const configuredTrustProxy = process.env.TRUST_PROXY;
if (configuredTrustProxy !== undefined && configuredTrustProxy !== '1') {
  throw new Error('TRUST_PROXY yalnızca tek güvenilen proxy için 1 olabilir.');
}
if (nodeEnv === 'production' && new URL(expectedOrigin).protocol !== 'https:') {
  throw new Error('Üretim ortamında EXPECTED_ORIGIN HTTPS kullanmalıdır.');
}

export const config = Object.freeze({
  nodeEnv,
  port,
  host: process.env.HOST ?? 'localhost',
  rpName: process.env.RP_NAME ?? 'Passkey Health',
  rpId: process.env.RP_ID ?? 'localhost',
  expectedOrigin,
  sessionSecret,
  sessionIdleMs: 30 * 60 * 1000,
  sessionAbsoluteMs: 8 * 60 * 60 * 1000,
  trustProxy: configuredTrustProxy === '1' ? 1 : false,
  databasePath: configuredDatabasePath === ':memory:'
    ? configuredDatabasePath
    : path.resolve(projectRoot, configuredDatabasePath),
});