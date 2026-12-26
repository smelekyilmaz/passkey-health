import { addDays, bookableSlots, bookingClosure, bookingDates, clinicClosure, clinicDate } from '../services/clinicCalendar.js';
import { AppointmentEventRepository } from './repositories/appointmentEvent.repository.js';
import { UserRepository } from './repositories/user.repository.js';

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;
const pastDays = 42;

// Bu kişiler kurgusaldır. Hesapların Passkey'i yoktur, bu nedenle giriş yapılamaz.
export const demoPatients = [
  ['demo.hasta.lale', 'Lale Pınarbaşlı'],
  ['demo.hasta.onur', 'Onur Sarıkavaklı'],
  ['demo.hasta.nehir', 'Nehir Çaylıdere'],
  ['demo.hasta.ruzgar', 'Rüzgar Tepelioğlu'],
  ['demo.hasta.ipek', 'İpek Dalgakıranlı'],
].map(([username, displayName]) => ({ username, email: username + '@example.test', displayName }));

const visitReasons = { first: ['Muayene (kurgusal)'], control: ['Kontrol (kurgusal)', 'Sonuç görüşmesi (kurgusal)'] };
const doctorReason = 'Program değişikliği (kurgusal)';

// Geçmiş randevuların eskiden yeniye sonucu: 14 tamamlanmış (4'ü ödeme bekler), 2 iptal, 1 ret, 1 gelmedi.
const pastResults = [
  'paid', 'paid', 'paid', 'patientCancelled', 'paid', 'unpaid', 'paid', 'rejected', 'paid',
  'paid', 'doctorCancelled', 'paid', 'unpaid', 'paid', 'paid', 'noShow', 'unpaid', 'unpaid',
];
// Sıra numarası pastResults içindeki tamamlanmış randevuyu gösterir.
const scores = new Map([[1, 5], [4, 4], [8, 5], [11, 4], [14, 5]]);
const upcomingStatuses = ['scheduled', 'pending', 'scheduled', 'pending', 'scheduled', 'pending', 'scheduled'];

// Aynı ada veya e-postaya sahip ama Passkey'i olan hesap kurgusal sayılmaz.
function findDemoPatients(database) {
  const find = database.prepare(`
    SELECT id FROM users WHERE username = @username AND email = @email AND role = 'patient'
      AND NOT EXISTS (SELECT 1 FROM passkeys WHERE user_id = users.id)
  `).pluck();
  return demoPatients.map(({ username, email }) => find.get({ username, email })).filter(Boolean);
}

function findDoctor(database, username) {
  const doctor = database.prepare(`
    SELECT id, approval_mode AS approvalMode, consultation_fee AS fee
    FROM users WHERE username = ? AND role = 'doctor'
  `).get(username.trim().toLowerCase());
  if (!doctor) throw new Error('Bu kullanıcı adıyla kayıtlı bir doktor bulunamadı.');
  if (doctor.fee === null) {
    throw new Error('Doktorun muayene ücreti boş. Önce doktor hesabıyla Ayarlar > Profil ekranından ücreti girin.');
  }
  // Otomatik onaylayan kurgusal doktorda bekleyen talep ve ret oluşamaz.
  if (doctor.approvalMode !== 'manual') {
    throw new Error('Bu komut talepleri elle onaylayan doktor hesabı içindir, kurgusal demo doktorlarında çalışmaz.');
  }
  return doctor;
}

function planPast(freeSlots, today) {
  const dates = Array.from({ length: pastDays }, (_, index) => addDays(today, index - pastDays))
    .filter((date) => !clinicClosure(date) && freeSlots(date).length);
  if (dates.length < pastResults.length) throw new Error('Son 6 haftada yeterli boş gün yok. Hiçbir kayıt eklenmedi.');
  return pastResults.map((result, index) => {
    const slots = freeSlots(dates[Math.floor(index * dates.length / pastResults.length)]);
    return { result, startsAt: slots[index * 5 % slots.length], score: scores.get(index) };
  });
}

function planUpcoming(freeSlots, now) {
  const [nextDay, ...laterDays] = bookingDates(now).slice(1).filter((date) => !bookingClosure(date, now));
  const nextSlots = freeSlots(nextDay);
  if (nextSlots.length < 4) {
    throw new Error(`Sonraki iş gününde (${nextDay}) 4 boş saat yok. Hiçbir kayıt eklenmedi.`);
  }
  const openDays = laterDays.filter((date) => freeSlots(date).length).slice(0, upcomingStatuses.length);
  if (openDays.length < upcomingStatuses.length) {
    throw new Error('Sonraki günlerde yeterli boş saat yok. Hiçbir kayıt eklenmedi.');
  }
  // 09.00 ve 09.30 boşsa ilk iki saat bunlardır.
  const chosen = [0, 1, Math.floor(nextSlots.length / 2), nextSlots.length - 1];
  return [
    ...chosen.map((index) => ({ result: 'scheduled', startsAt: nextSlots[index] })),
    ...openDays.map((date, index) => {
      const slots = freeSlots(date);
      return { result: upcomingStatuses[index], startsAt: slots[(index * 5 + 2) % slots.length] };
    }),
  ];
}

// Uygulamadaki işlemlerle aynı sırayı ve aynı hareketleri üretir. Bütün zamanlar now değerinden öncedir.
function buildVisit({ result, startsAt, score }, index, now) {
  const upcoming = startsAt > now;
  const requestedAt = result === 'pending'
    ? now - (index % 5 + 1) * 40 * minute
    : (upcoming ? now - (index % 3 + 1) * day : startsAt - (index % 4 + 3) * day);
  const events = [{ type: 'REQUESTED', actor: 'patient', now: requestedAt }];
  const add = (type, actor, time) => events.push({ type, actor, now: time });
  const visit = { startsAt, score, status: result, closedBy: null, reason: null, paidAt: null, events };
  if (result === 'pending') return visit;
  if (result === 'rejected') {
    add('REJECTED', 'doctor', requestedAt + 2 * hour);
    return Object.assign(visit, { closedBy: 'doctor', reason: doctorReason });
  }
  add('APPROVED', 'doctor', requestedAt + 2 * hour);
  if (result === 'scheduled') return visit;
  if (result === 'patientCancelled' || result === 'doctorCancelled') {
    const closedBy = result === 'patientCancelled' ? 'patient' : 'doctor';
    add('CANCELLED', closedBy, startsAt - day);
    return Object.assign(visit, { status: 'cancelled', closedBy, reason: closedBy === 'doctor' ? doctorReason : null });
  }
  if (result === 'noShow') {
    add('NO_SHOW', 'doctor', startsAt + 30 * minute);
    return Object.assign(visit, { status: 'no_show' });
  }
  add('COMPLETED', 'doctor', startsAt + 30 * minute);
  visit.status = 'completed';
  if (result === 'paid') {
    visit.paidAt = startsAt + 35 * minute;
    add('PAID', 'doctor', visit.paidAt);
  }
  return visit;
}

export function seedDemoVisits(database, doctorUsername, now = Date.now()) {
  const users = new UserRepository(database);
  const events = new AppointmentEventRepository(database);
  const taken = database.prepare(`
    SELECT starts_at FROM appointments
    WHERE doctor_id = @doctorId AND status IN ('pending', 'scheduled', 'completed') AND starts_at BETWEEN @from AND @to
    UNION SELECT starts_at FROM doctor_blocks WHERE doctor_id = @doctorId AND starts_at BETWEEN @from AND @to
  `).pluck();
  const datePatient = database.prepare('UPDATE users SET created_at = @time, updated_at = @time WHERE id = @id');
  const insertVisit = database.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, starts_at, status, created_at, updated_at,
      closed_by, reason, visit_type, visit_reason, fee, paid_at)
    VALUES (@patientId, @doctorId, @startsAt, @status, @createdAt, @updatedAt,
      @closedBy, @reason, @visitType, @visitReason, @fee, @paidAt)
  `);
  const insertRating = database.prepare('INSERT INTO ratings (appointment_id, score, updated_at) VALUES (?, ?, ?)');

  return database.transaction(() => {
    const doctor = findDoctor(database, doctorUsername);
    if (findDemoPatients(database).length === demoPatients.length) return { added: false };
    if (demoPatients.some(({ username, email }) => users.findUserByUsername(username) || users.findUserByEmail(email))) {
      throw new Error('Kurgusal hasta adlarından biri başka bir hesapta kullanılıyor. Hiçbir kayıt eklenmedi.');
    }

    const freeSlots = (date) => {
      const times = bookableSlots(date);
      const busy = new Set(taken.all({ doctorId: doctor.id, from: times[0], to: times.at(-1) }));
      return times.filter((time) => !busy.has(time));
    };
    const visits = [...planPast(freeSlots, clinicDate(now)), ...planUpcoming(freeSlots, now)]
      // Ücretsiz muayenede ödeme işareti olmaz.
      .map((plan) => (plan.result === 'paid' && doctor.fee === 0 ? { ...plan, result: 'unpaid' } : plan))
      .map((plan, index) => buildVisit(plan, index, now));

    const patientIds = demoPatients.map((patient) => {
      const { id } = users.createUser(patient);
      datePatient.run({ id, time: now - (pastDays + 10) * day });
      return id;
    });
    const summary = { completed: 0, cancelled: 0, rejected: 0, no_show: 0, scheduled: 0, pending: 0, paid: 0, ratings: 0 };
    const treated = new Set();
    for (const [index, visit] of visits.entries()) {
      const { startsAt, status, closedBy, reason, paidAt, score } = visit;
      const patientId = patientIds[index % patientIds.length];
      // Tamamlanmış ilk muayeneden sonrakiler kontroldür.
      const visitType = treated.has(patientId) ? 'control' : 'first';
      if (status === 'completed') treated.add(patientId);
      const reasons = visitReasons[visitType];
      const appointmentId = insertVisit.run({
        patientId, visitType, doctorId: doctor.id, startsAt, status, closedBy, reason, paidAt,
        createdAt: visit.events[0].now, updatedAt: visit.events.at(-1).now,
        visitReason: reasons[index % reasons.length], fee: doctor.fee,
      }).lastInsertRowid;
      for (const event of visit.events) {
        // Eski işlemler bildirim listesini doldurmaz, doktora yalnızca bekleyen talepler bildirilir.
        events.record({ ...event, appointmentId, startsAt, notify: status === 'pending' ? doctor.id : null });
      }
      if (score) {
        insertRating.run(appointmentId, score, startsAt + 3 * hour);
        summary.ratings += 1;
      }
      summary[status] += 1;
      if (paidAt) summary.paid += 1;
    }
    const nextDay = visits.slice(pastResults.length, pastResults.length + 4).map(({ startsAt }) => startsAt);
    return { added: true, patients: patientIds.length, ...summary, nextDay };
  }).immediate();
}

export function cleanDemoVisits(database) {
  return database.transaction(() => {
    const ids = JSON.stringify(findDemoPatients(database));
    const patients = '(SELECT value FROM json_each(?))';
    const visits = `(SELECT id FROM appointments WHERE patient_id IN ${patients})`;
    const remove = (sql) => database.prepare(sql).run(ids).changes;
    remove(`DELETE FROM notifications WHERE event_id IN
      (SELECT id FROM appointment_events WHERE appointment_id IN ${visits})`);
    remove(`DELETE FROM notifications WHERE user_id IN ${patients}`);
    for (const table of ['appointment_events', 'doctor_notes', 'ratings']) {
      remove(`DELETE FROM ${table} WHERE appointment_id IN ${visits}`);
    }
    const appointments = remove(`DELETE FROM appointments WHERE patient_id IN ${patients}`);
    for (const table of ['favorites', 'waitlist']) remove(`DELETE FROM ${table} WHERE patient_id IN ${patients}`);
    return { appointments, patients: remove(`DELETE FROM users WHERE id IN ${patients}`) };
  }).immediate();
}
