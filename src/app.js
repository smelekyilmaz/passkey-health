import { createAppointmentRouter } from './routes/appointment.routes.js';
import { createDepartmentRouter } from './routes/department.routes.js';
import { createDoctorRouter } from './routes/doctor.routes.js';
import { createNotificationRouter } from './routes/notification.routes.js';
import { createPatientRouter } from './routes/patient.routes.js';
import { createPublicDoctorRouter } from './routes/publicDoctor.routes.js';
import { createPasskeyRouter } from './routes/passkey.routes.js';
import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import session from 'express-session';
import { cookieName, cookieOptions } from './middleware/authorization.js';
import { UserRepository } from './database/repositories/user.repository.js';
import { PasskeyRepository } from './database/repositories/passkey.repository.js';
import { SecurityEventRepository } from './database/repositories/securityEvent.repository.js';
import { createRegistrationRouter } from './routes/registration.routes.js';
import { createAuthenticationRouter, createSessionRouter } from './routes/authentication.routes.js';
import { RegistrationService } from './services/registration.service.js';
import { AuthenticationService } from './services/authentication.service.js';
import { ChallengeService } from './services/challenge.service.js';
import { SessionStore } from './services/sessionStore.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(currentDirectory, '../public');

function createSessionMiddleware(store) {
  return session({
    name: cookieName,
    secret: config.sessionSecret,
    store,
    rolling: true,
    resave: false,
    saveUninitialized: false,
    cookie: {
      ...cookieOptions,
      maxAge: 5 * 60 * 1000,
    },
  });
}

export function createApp({
  database,
  registrationService: injectedRegistrationService,
  challengeService: injectedChallengeService,
  authenticationService: injectedAuthenticationService,
  authenticationChallengeService: injectedAuthenticationChallengeService,
  managementWebauthn,
  registrationRateLimitOptions,
  authenticationRateLimitOptions,
  publicRateLimitOptions,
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
  // Safari, localhost dosyalarını da HTTPS'e yükselttiği için yerel HTTP'de sayfa yüklenmez.
  if (config.nodeEnv !== 'production' && new URL(config.expectedOrigin).protocol === 'http:') {
    helmetOptions.contentSecurityPolicy = { directives: { upgradeInsecureRequests: null } };
  }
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
    const authenticationChallengeService = injectedAuthenticationChallengeService
      ?? new ChallengeService();
    const authenticationService = injectedAuthenticationService ?? new AuthenticationService({
      database,
      userRepository: new UserRepository(database),
      passkeyRepository: new PasskeyRepository(database),
      securityEventRepository: new SecurityEventRepository(database),
      challengeService: authenticationChallengeService,
    });

    const sessionStore = new SessionStore();
    app.locals.sessionStore = sessionStore;
    app.locals.database = database;
    app.locals.challengeService = challengeService;
    app.locals.registrationService = registrationService;
    app.locals.authenticationChallengeService = authenticationChallengeService;
    app.locals.authenticationService = authenticationService;
    app.use(['/api/auth', '/api/passkeys', '/api/appointments', '/api/notifications', '/api/doctor', '/api/patient'],
      createSessionMiddleware(sessionStore));
    app.use('/api/departments', createDepartmentRouter(database));
    app.use('/api/doctors', createPublicDoctorRouter(database, { rateLimitOptions: publicRateLimitOptions }));
    app.use('/api/appointments', createAppointmentRouter(database));
    app.use('/api/patient', createPatientRouter(database));
    app.use('/api/doctor', createDoctorRouter(database));
    app.use('/api/notifications', createNotificationRouter(database));
    app.use('/api/passkeys', createPasskeyRouter(database, challengeService, managementWebauthn));
    app.use('/api/auth/register', createRegistrationRouter({
      registrationService,
      challengeService,
      rateLimitOptions: registrationRateLimitOptions,
    }));
    app.use('/api/auth/login', createAuthenticationRouter({
      authenticationService,
      challengeService: authenticationChallengeService,
      rateLimitOptions: authenticationRateLimitOptions,
    }));
    app.use('/api/auth', createSessionRouter(database));
  }

  app.use(express.static(publicDirectory));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}