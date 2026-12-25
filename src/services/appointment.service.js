import { AppointmentRepository } from '../database/repositories/appointment.repository.js';

const halfHour = 30 * 60 * 1000;
const clinicOffset = 3 * 60 * 60 * 1000;
const lastClinicYear = Date.parse('9999-12-31T23:59:59.999+03:00');

export class AppointmentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function clinicDate(time) {
  return new Date(time + clinicOffset).toISOString().slice(0, 10);
}

function slots(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const start = Date.parse(date + 'T09:00:00+03:00');
  if (!Number.isFinite(start) || clinicDate(start) !== date) return [];
  return Array.from({ length: 16 }, (_, index) => start + index * halfHour);
}

function invalidTransition() {
  return new AppointmentError(409, 'Randevunun zamanı veya durumu bu işleme uygun değil.');
}

function readReason(value) {
  if (value === undefined || value === null) return null;
  const reason = typeof value === 'string' ? value.trim() : null;
  if (reason === null || reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) {
    throw new AppointmentError(400, 'Neden en fazla 200 karakterlik tek satır metin olabilir.');
  }
  return reason || null;
}

function freeSlots(times, busy, now) {
  return times.filter((time) => time > now && !busy.has(time));
}

function nextFreeSlot(busy, now) {
  for (let day = now; day <= lastClinicYear; day += 24 * 60 * 60 * 1000) {
    const [first] = freeSlots(slots(clinicDate(day)), busy, now);
    if (first) return first;
  }
  return null;
}

export class AppointmentService {
  constructor(database) {
    this.database = database;
    this.repo = new AppointmentRepository(database);
  }

  list(userId, role) {
    const query = role === 'doctor' ? this.repo.doctorList : this.repo.patientList;
    return { now: Date.now(), appointments: query.all(userId) };
  }

  doctors() {
    const now = Date.now();
    // Dolu saatler tek sorguda okunur, doktor sayısı sorgu sayısını artırmaz.
    const busy = new Map();
    for (const { doctorId, startsAt } of this.repo.allBusy.all(now)) {
      if (!busy.has(doctorId)) busy.set(doctorId, new Set());
      busy.get(doctorId).add(startsAt);
    }
    const none = new Set();
    const doctors = this.repo.doctors.all().map((doctor) => ({
      ...doctor, nextSlot: nextFreeSlot(busy.get(doctor.id) ?? none, now),
    }));
    return { today: clinicDate(now), doctors };
  }

  departments() {
    return this.repo.departments.all().sort((left, right) => left.localeCompare(right, 'tr'));
  }

  checkDoctor(id) {
    if (!Number.isSafeInteger(id) || id < 1 || !this.repo.doctor.get(id)) {
      throw new AppointmentError(400, 'Geçerli bir doktor seçin.');
    }
  }

  availability(doctorId, date) {
    this.checkDoctor(doctorId);
    return this.daySlots(doctorId, date);
  }

  daySlots(doctorId, date, patientId) {
    const times = slots(date);
    const now = Date.now();
    if (!times.length || date < clinicDate(now)) {
      throw new AppointmentError(400, 'Bugün veya ileri bir tarih seçin.');
    }
    const busy = new Set(this.repo.busy.all(doctorId, times[0], times.at(-1)));
    if (patientId) {
      for (const time of this.repo.patientBusyDay.all(patientId, times[0], times.at(-1))) busy.add(time);
    }
    return { slots: freeSlots(times, busy, now), allSlots: times };
  }

  checkSlot(startsAt, now) {
    if (!Number.isSafeInteger(startsAt) || startsAt <= now || startsAt > lastClinicYear
      || !slots(clinicDate(startsAt)).includes(startsAt)) {
      throw new AppointmentError(400, 'Gelecekteki uygun bir saat seçin.');
    }
  }

  book(patientId, doctorId, startsAt) {
    return this.database.transaction(() => {
      this.checkDoctor(doctorId);
      const now = Date.now();
      this.checkSlot(startsAt, now);
      if (this.repo.patientBusy.get(patientId, startsAt)) {
        throw new AppointmentError(409, 'Bu saatte başka bir randevunuz var.');
      }
      const status = this.repo.approvalMode.get(doctorId) === 'auto' ? 'scheduled' : 'pending';
      const result = this.repo.insert.get({ patientId, doctorId, startsAt, status, now });
      if (!result) throw new AppointmentError(409, 'Bu saat artık dolu. Başka bir saat seçin.');
      return result;
    }).immediate();
  }

  transition(userId, role, id, action, reasonText) {
    const update = this.repo.transitions[role][action];
    const reason = role === 'doctor' ? readReason(reasonText) : null;
    this.database.transaction(() => {
      if (update.run({ id, userId, reason, now: Date.now() }).changes) return;
      const owned = role === 'doctor' ? this.repo.doctorAppointment : this.repo.patientOwns;
      if (!owned.get(id, userId)) throw new AppointmentError(404, 'Randevu bulunamadı.');
      throw invalidTransition();
    }).immediate();
  }

  // Doktor yalnızca taşıyabileceği kendi randevusu için boş saatleri görür.
  moveOptions(doctorId, id, date) {
    const { patientId } = this.movable(doctorId, id, Date.now());
    return this.daySlots(doctorId, date, patientId);
  }

  movable(doctorId, id, now) {
    const appointment = this.repo.doctorAppointment.get(id, doctorId);
    if (!appointment) throw new AppointmentError(404, 'Randevu bulunamadı.');
    if (appointment.status !== 'scheduled' || appointment.startsAt <= now) throw invalidTransition();
    return appointment;
  }

  reschedule(doctorId, id, from, startsAt) {
    this.database.transaction(() => {
      const now = Date.now();
      const { patientId, startsAt: current } = this.movable(doctorId, id, now);
      if (!Number.isSafeInteger(from)) throw new AppointmentError(400, 'Randevunun mevcut saati eksik.');
      if (from !== current) {
        throw new AppointmentError(409, 'Randevunun saati bu sırada değişti. Listeyi kontrol edin.');
      }
      this.checkSlot(startsAt, now);
      if (startsAt === current) throw new AppointmentError(400, 'Mevcut saatten farklı bir saat seçin.');
      if (this.repo.busy.get(doctorId, startsAt, startsAt) || this.repo.patientBusy.get(patientId, startsAt)) {
        throw new AppointmentError(409, 'Bu saat artık dolu. Başka bir saat seçin.');
      }
      if (!this.repo.move.run({ id, userId: doctorId, from, startsAt, now }).changes) throw invalidTransition();
    }).immediate();
  }
}
