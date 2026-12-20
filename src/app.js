import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import session from 'express-session';
import { UserRepository } from './database/repositories/user.repository.js';
import { PasskeyRepository } from './database/repositories/passkey.repository.js';
import { SecurityEventRepository } from './database/repositories/securityEvent.repository.js';
import { createRegistrationRouter } from './routes/registration.routes.js';
import { RegistrationService } from './services/registration.service.js';
import { ChallengeService } from './services/challenge.service.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(currentDirectory, '../public');

export function createApp({
  database,
  registrationService: injectedRegistrationService,
  challengeService: injectedChallengeService,
  registrationRateLimitOptions,
  trustProxy = config.trustProxy,
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }
  const helmetOptions = config.nodeEnv === 'production'
    ? {}
    : { strictTransportSecurity: false };
  app.use(helmet(helmetOptions));
  app.use(express.json({ limit: '16kb' }));
  app.use('/api', healthRoutes);

  if (database) {
    const challengeService = injectedChallengeService ?? new ChallengeService();
    const registrationService = injectedRegistrationService ?? new RegistrationService({
      database,
      userRepository: new UserRepository(database),
      passkeyRepository: new PasskeyRepository(database),
      securityEventRepository: new SecurityEventRepository(database),
      challengeService,
    });

    app.locals.database = database;
    app.locals.challengeService = challengeService;
    app.locals.registrationService = registrationService;
    app.use('/api/auth/register', session({
      name: 'passkey.health.sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'strict',
        secure: config.nodeEnv === 'production',
        maxAge: 5 * 60 * 1000,
        path: '/',
      },
    }));
    app.use('/api/auth/register', createRegistrationRouter({
      registrationService,
      challengeService,
      rateLimitOptions: registrationRateLimitOptions,
    }));
  }

  app.use(express.static(publicDirectory));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}