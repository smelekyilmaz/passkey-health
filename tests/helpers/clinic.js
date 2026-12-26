import request from 'supertest';
import { createApp } from '../../src/app.js';
import { openDatabase } from '../../src/database/connection.js';
import { applyMigrations } from '../../src/database/migrate.js';
import { UserRepository } from '../../src/database/repositories/user.repository.js';
import { PasskeyRepository } from '../../src/database/repositories/passkey.repository.js';
import { SecurityEventRepository } from '../../src/database/repositories/securityEvent.repository.js';
import { config } from '../../src/config/env.js';
import { AuthenticationService } from '../../src/services/authentication.service.js';
import { ChallengeService } from '../../src/services/challenge.service.js';

export const base = '/api/appointments';
const origin = config.expectedOrigin;
export const date = '2030-06-10';
export const startsAt = Date.parse(date + 'T09:00:00+03:00');

// Doktorlar otomatik onaylıdır, elle onay akışını sınayan testler approvalMode verir.
export async function setup(t, approvalMode = 'auto') {
  t.mock.timers.enable({ apis: ['Date'], now: startsAt - 60000 });
  const database = openDatabase({ databasePath: ':memory:' });
  applyMigrations(database);
  const users = new UserRepository(database);
  const keys = new PasskeyRepository(database);
  const challengeService = new ChallengeService();
  const authenticationService = new AuthenticationService({
    database, userRepository: users, passkeyRepository: keys, challengeService,
    securityEventRepository: new SecurityEventRepository(database),
    webauthn: {
      verifyAuthentication: async () => ({
        verified: true, authenticationInfo: { userVerified: true, newCounter: 0 },
      }),
    },
  });
  const app = createApp({ database, authenticationService, authenticationChallengeService: challengeService });
  t.after(() => {
    challengeService.close();
    app.locals.challengeService.close();
    database.close();
  });

  async function login(username, role) {
    const user = users.createUser({ username, email: username + '@example.test' });
    if (role === 'doctor') {
      database.prepare("UPDATE users SET role = 'doctor', specialty = 'Göz', approval_mode = ? WHERE id = ?")
        .run(approvalMode, user.id);
    }
    keys.createPasskey({
      userId: user.id, name: 'Demo', credentialId: username, publicKey: new Uint8Array([1]),
    });
    const agent = request.agent(app);
    const { body } = await agent.post('/api/auth/login/options').set('Origin', origin).send({}).expect(200);
    await agent.post('/api/auth/login/verify').set('Origin', origin)
      .set('X-Authentication-CSRF', body.csrfToken)
      .send({ flowId: body.flowId, response: { id: username, response: { userHandle: user.webAuthnUserId } } })
      .expect(200);
    // Giriş bildirimi kendi testinde sınanır, burada randevu bildirimlerini saymayı karıştırmasın.
    database.prepare('DELETE FROM notifications WHERE user_id = ? AND security_event_id IS NOT NULL').run(user.id);
    const profile = await agent.get('/api/auth/profile').expect(200);
    const write = (method, path, data) => agent[method](base + path).set('Origin', origin)
      .set('X-CSRF-Token', profile.body.csrfToken).send(data);
    return {
      id: user.id,
      get: (path = '') => agent.get(base + path),
      book: (data = {}) => write('post', '', { doctorId: doctor.id, startsAt, visitType: 'control', expectedFee: null, ...data }),
      setFee: (fee) => write('patch', '/fee', { fee }),
      close: (data) => write('patch', '/calendar/close', data),
      open: (data) => write('patch', '/calendar/open', data),
      notices: async () => (await agent.get('/api/notifications').expect(200)).body,
      raw: (path) => agent.get(path),
      read: (path, data = {}) => agent.patch('/api/notifications' + path).set('Origin', origin)
        .set('X-CSRF-Token', profile.body.csrfToken).send(data),
      note: (id, note) => agent.patch(`/api/doctor/visits/${id}/note`).set('Origin', origin)
        .set('X-CSRF-Token', profile.body.csrfToken).send({ note }),
      choose: (method, path, data = {}) => agent[method]('/api/patient' + path).set('Origin', origin)
        .set('X-CSRF-Token', profile.body.csrfToken).send(data),
      introduce: (data) => agent.patch('/api/doctor/profile').set('Origin', origin)
        .set('X-CSRF-Token', profile.body.csrfToken).send(data),
      saveProfile: (data, headers = {}) => agent.patch('/api/auth/profile')
        .set({ Origin: origin, 'X-CSRF-Token': profile.body.csrfToken, ...headers }).send(data),
      change: (id, action, data = {}) => write('patch', '/' + id + '/' + action, data),
    };
  }
  const doctor = await login('doctor', 'doctor');
  const patient = await login('patient', 'patient');
  return { app, patient, doctor, database, login };
}
