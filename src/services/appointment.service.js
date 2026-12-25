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
    const times = slots(date);
    const now = Date.now();
    if (!times.length || date < clinicDate(now)) {
      throw new AppointmentError(400, 'Bugün veya ileri bir tarih seçin.');
    }
    const busy = new Set(this.repo.busy.all(doctorId, times[0], times.at(-1)));
    return { slots: freeSlots(times, busy, now), allSlots: times };
  }

  book(patientId, doctorId, startsAt) {
    return this.database.transaction(() => {
      this.checkDoctor(doctorId);
      const now = Date.now();
      if (!Number.isSafeInteger(startsAt) || startsAt <= now || startsAt > lastClinicYear
        || !slots(clinicDate(startsAt)).includes(startsAt)) {
        throw new AppointmentError(400, 'Gelecekteki uygun bir saat seçin.');
      }
      if (this.repo.patientBusy.get(patientId, startsAt)) {
        throw new AppointmentError(409, 'Bu saatte başka bir randevunuz var.');
      }
      const result = this.repo.insert.get({ patientId, doctorId, startsAt, now });
      if (!result) throw new AppointmentError(409, 'Bu saat artık dolu. Başka bir saat seçin.');
      return result;
    }).immediate();
  }

  transition(userId, id, action) {
    const cancel = action === 'cancel';
    const update = cancel ? this.repo.cancel : this.repo.complete;
    const owns = cancel ? this.repo.patientOwns : this.repo.doctorOwns;
    this.database.transaction(() => {
      if (update.run({ id, userId, now: Date.now() }).changes) return;
      if (!owns.get(id, userId)) throw new AppointmentError(404, 'Randevu bulunamadı.');
      throw new AppointmentError(409, 'Randevunun zamanı veya durumu bu işleme uygun değil.');
    }).immediate();
  }
}
