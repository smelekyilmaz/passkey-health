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
    return { today: clinicDate(Date.now()), doctors: this.repo.doctors.all() };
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
    return times.filter((time) => time > now && !busy.has(time));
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
