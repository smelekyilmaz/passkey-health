import { AppointmentRepository } from '../database/repositories/appointment.repository.js';
import { AppointmentEventRepository } from '../database/repositories/appointmentEvent.repository.js';
import { WaitlistRepository } from '../database/repositories/waitlist.repository.js';
import { createCalendarFile } from './appointmentCalendarFile.js';
import {
  addDays, bookableSlots, bookingClosure, bookingDates, clinicClosure, clinicDate, daySlots, isLunchBreak,
} from './clinicCalendar.js';

const lastClinicYear = Date.parse('9999-12-31T23:59:59.999+03:00');

export class AppointmentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function invalidTransition() {
  return new AppointmentError(409, 'Randevunun zamanı veya durumu bu işleme uygun değil.');
}

function movedMeanwhile() {
  return new AppointmentError(409, 'Randevunun saati bu sırada değişti. Listeyi kontrol edin.');
}

function readReason(value) {
  if (value === undefined || value === null) return null;
  const reason = typeof value === 'string' ? value.trim() : null;
  if (reason === null || reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) {
    throw new AppointmentError(400, 'Neden en fazla 200 karakterlik tek satır metin olabilir.');
  }
  return reason || null;
}

const lunchMessage = 'Klinik 12.00–13.00 arasında öğle arasındadır.';

// İşlemi yapan kişiye bildirim gitmez. Tamamlama, gelmeme ve ödeme yalnızca hareketlere yazılır.
const transitionEvents = {
  approve: { type: 'APPROVED', notifies: true },
  reject: { type: 'REJECTED', notifies: true },
  withdraw: { type: 'WITHDRAWN', notifies: true },
  cancel: { type: 'CANCELLED', notifies: true },
  complete: { type: 'COMPLETED' },
  'no-show': { type: 'NO_SHOW' },
  pay: { type: 'PAID' },
  unpay: { type: 'UNPAID' },
};

const maxFee = 100000;

function feeText(fee) {
  if (fee === null) return 'Ücret belirtilmedi';
  return fee === 0 ? 'Ücretsiz' : fee.toLocaleString('tr-TR') + ' TL';
}

function freeSlots(times, busy, now) {
  return times.filter((time) => time > now && !busy.has(time));
}

function nextFreeSlot(openDates, busy, now) {
  for (const date of openDates) {
    const [first] = freeSlots(bookableSlots(date), busy, now);
    if (first) return first;
  }
  return null;
}

export class AppointmentService {
  constructor(database) {
    this.database = database;
    this.repo = new AppointmentRepository(database);
    this.events = new AppointmentEventRepository(database);
    this.waitlist = new WaitlistRepository(database);
  }

  list(userId, role) {
    const query = role === 'doctor' ? this.repo.doctorList : this.repo.patientList;
    return { now: Date.now(), appointments: query.all(userId) };
  }

  detail(userId, id) {
    const appointment = this.repo.detail.get({ id, userId });
    if (!appointment) throw new AppointmentError(404, 'Randevu bulunamadı.');
    const events = this.events.history.all(id);
    // Talebi kayıtlı olmayan randevu, hareketler tutulmaya başlamadan önce alınmıştır.
    const historySince = events[0]?.type === 'REQUESTED' ? null : this.events.recordingSince.get();
    return { now: Date.now(), ...appointment, events, historySince };
  }

  calendarFile(userId, id) {
    const appointment = this.detail(userId, id);
    if (appointment.status !== 'scheduled' || appointment.startsAt <= appointment.now) throw invalidTransition();
    return createCalendarFile(appointment, appointment.now);
  }

  // Boş ücret null gönderilir ve "belirtilmedi" anlamına gelir.
  setFee(doctorId, fee) {
    if (fee !== null && (!Number.isSafeInteger(fee) || fee < 0 || fee > maxFee)) {
      throw new AppointmentError(400, 'Ücret 0 ile 100.000 TL arasında bir tam sayı olmalıdır.');
    }
    this.repo.setFee.run(fee, Date.now(), doctorId);
  }

  doctors(patientId = null) {
    const now = Date.now();
    // Dolu ve kapalı saatler birer sorguda okunur, doktor sayısı sorgu sayısını artırmaz.
    const busy = new Map();
    for (const { doctorId, startsAt } of [...this.repo.allBusy.all(now), ...this.repo.allBlocks.all(now)]) {
      if (!busy.has(doctorId)) busy.set(doctorId, new Set());
      busy.get(doctorId).add(startsAt);
    }
    const openDates = bookingDates(now).filter((date) => !bookingClosure(date, now));
    // Hastanın başka randevusuyla çakışan saat ona en yakın saat olarak önerilmez.
    const own = patientId ? this.repo.patientBusyDay.all(patientId, now, lastClinicYear) : [];
    const doctors = this.repo.doctors.all(patientId).map((doctor) => ({
      ...doctor, favorite: Boolean(doctor.favorite), nextSlot: nextFreeSlot(openDates, new Set([...busy.get(doctor.id) ?? [], ...own]), now),
    }));
    return { today: clinicDate(now), doctors };
  }

  // Girişsiz ziyaretçiye yalnızca bu alanlar döner. Görünen adı olmayan doktorun kullanıcı adı yazılmaz.
  publicDoctors() {
    const unnamed = new Set(this.repo.unnamedDoctors.all());
    return this.doctors().doctors.map(({ id, name, specialty, experienceYears, fee, nextSlot }) => ({
      id, name: unnamed.has(id) ? 'Doktor' : name, specialty, experienceYears, fee, nextSlot,
    }));
  }

  patientOverview(patientId) {
    const now = Date.now();
    const favorites = this.doctors(patientId).doctors.filter((doctor) => doctor.favorite)
      .map(({ id, name, specialty, nextSlot }) => ({ id, name, specialty, nextSlot }));
    return {
      now, name: this.repo.patientName.get(patientId), next: this.repo.patientNext.get(patientId, now) ?? null,
      ...this.repo.patientCounts.get({ patientId, now }), favorites,
    };
  }

  departments() {
    return this.repo.departments.all().sort((left, right) => left.localeCompare(right, 'tr'));
  }

  checkDoctor(id) {
    if (!Number.isSafeInteger(id) || id < 1 || !this.repo.doctor.get(id)) {
      throw new AppointmentError(400, 'Geçerli bir doktor seçin.');
    }
  }

  availability(doctorId, date, patientId) {
    this.checkDoctor(doctorId);
    const day = this.dayAvailability(doctorId, date);
    const waitlistId = this.waitlist.find.get(patientId, doctorId, date) ?? null;
    const full = !day.closed && !day.slots.length;
    return { ...day, waitlistId, canWait: full && waitlistId === null && !this.hasOwnVisit(patientId, doctorId, date) };
  }

  hasOwnVisit(patientId, doctorId, date) {
    const times = daySlots(date);
    return Boolean(this.waitlist.ownDay.get(patientId, doctorId, times[0], times.at(-1)));
  }

  waitlistEntries(patientId) {
    return this.waitlist.list.all(patientId, clinicDate(Date.now()));
  }

  joinWaitlist(patientId, doctorId, date) {
    return this.database.transaction(() => {
      this.checkDoctor(doctorId);
      const now = Date.now();
      this.waitlist.deletePast.run(clinicDate(now));
      const day = this.dayAvailability(doctorId, date);
      if (day.closed) throw new AppointmentError(400, day.closed.reason + '. Bu gün için listeye girilemez.');
      if (day.slots.length) throw new AppointmentError(409, 'Bu günde boş saat var. Doğrudan randevu alabilirsiniz.');
      if (this.hasOwnVisit(patientId, doctorId, date)) {
        throw new AppointmentError(409, 'Bu doktorla o gün zaten bir randevunuz var.');
      }
      const id = this.waitlist.join.get(patientId, doctorId, date, now)?.id;
      if (!id) throw new AppointmentError(409, 'Bu gün için zaten bekleme listesindesiniz.');
      return { id };
    }).immediate();
  }

  leaveWaitlist(patientId, id) {
    if (!this.waitlist.leave.run(id, patientId).changes) throw new AppointmentError(404, 'Bekleme kaydı bulunamadı.');
  }

  // Saatleri açan transaction içinde çağrılır. Günün boş saatleri yalnızca yeni açılanlarsa gün az önce doluydu
  // ve listedekilere haber verilir. Zaten yeri olan gün yeniden bildirim üretmez.
  notifyOpened(doctorId, opened, now) {
    const date = clinicDate(opened[0]);
    this.waitlist.deletePast.run(clinicDate(now));
    if (bookingClosure(date, now)) return;
    const times = bookableSlots(date);
    const taken = new Set([...this.repo.busy.all(doctorId, times[0], times.at(-1)),
      ...this.repo.blocks.all(doctorId, times[0], times.at(-1))]);
    const free = freeSlots(times, taken, now);
    if (free.length && free.every((time) => opened.includes(time))) this.waitlist.notify.run({ doctorId, date, now });
  }

  dayAvailability(doctorId, date, patientId) {
    const times = bookableSlots(date);
    const now = Date.now();
    if (!times.length || date < clinicDate(now)) {
      throw new AppointmentError(400, 'Bugün veya ileri bir tarih seçin.');
    }
    const days = this.bookingCalendar(doctorId, now);
    const closed = bookingClosure(date, now) ?? days.find((day) => day.date === date).closed;
    if (closed) return { slots: [], allSlots: [], closedSlots: [], closed, days };
    const busy = new Set(this.repo.busy.all(doctorId, times[0], times.at(-1)));
    if (patientId) {
      for (const time of this.repo.patientBusyDay.all(patientId, times[0], times.at(-1))) busy.add(time);
    }
    const closedSlots = this.repo.blocks.all(doctorId, times[0], times.at(-1));
    for (const time of closedSlots) busy.add(time);
    return { slots: freeSlots(times, busy, now), allSlots: times, closedSlots, closed, days };
  }

  bookingCalendar(doctorId, now) {
    const dates = bookingDates(now);
    const blocked = new Set(this.repo.blocks.all(doctorId, now, daySlots(dates.at(-1)).at(-1)));
    return dates.map((date) => {
      const left = bookableSlots(date).filter((time) => time > now);
      let closed = bookingClosure(date, now);
      if (!closed && !left.length) closed = { type: 'ended', reason: 'Bugünün çalışma saatleri bitti' };
      if (!closed && left.every((time) => blocked.has(time))) {
        closed = { type: 'doctor', reason: 'Doktor bu günü randevuya kapattı' };
      }
      return { date, closed };
    });
  }

  checkSlot(startsAt, now) {
    if (!Number.isSafeInteger(startsAt) || startsAt <= now || startsAt > lastClinicYear
      || !daySlots(clinicDate(startsAt)).includes(startsAt)) {
      throw new AppointmentError(400, 'Gelecekteki uygun bir saat seçin.');
    }
  }

  // Randevu alma ve taşıma aynı kuralları aynı transaction içinde uygular.
  checkBookable(doctorId, startsAt, now) {
    this.checkSlot(startsAt, now);
    if (isLunchBreak(startsAt)) throw new AppointmentError(400, lunchMessage + ' Başka bir saat seçin.');
    const closed = bookingClosure(clinicDate(startsAt), now);
    if (closed) throw new AppointmentError(400, closed.reason + '. Başka bir gün seçin.');
    if (this.repo.blocks.get(doctorId, startsAt, startsAt)) {
      throw new AppointmentError(409, 'Doktor bu saati kapattı. Başka bir saat seçin.');
    }
  }

  // expectedFee yalnızca hastanın gördüğü ücreti karşılaştırır, kaydedilen ücret veritabanından okunur.
  book(patientId, { doctorId, startsAt, visitType, visitReason: visitReasonText, expectedFee }) {
    if (!['first', 'control'].includes(visitType)) {
      throw new AppointmentError(400, 'Muayene türünü seçin: İlk muayene veya Kontrol.');
    }
    const visitReason = readReason(visitReasonText);
    if (expectedFee === undefined) throw new AppointmentError(400, 'Ücret bilgisi eksik. Sayfayı yenileyin.');
    return this.database.transaction(() => {
      this.checkDoctor(doctorId);
      const now = Date.now();
      this.checkBookable(doctorId, startsAt, now);
      if (this.repo.patientBusy.get(patientId, startsAt)) {
        throw new AppointmentError(409, 'Bu saatte başka bir randevunuz var.');
      }
      const fee = this.repo.fee.get(doctorId);
      if (expectedFee !== fee) {
        const error = new AppointmentError(409,
          `Muayene ücreti değişti. Yeni ücret: ${feeText(fee)}. Kabul ediyorsanız talebi yeniden gönderin.`);
        throw Object.assign(error, { code: 'FEE_CHANGED' });
      }
      const status = this.repo.approvalMode.get(doctorId) === 'auto' ? 'scheduled' : 'pending';
      const result = this.repo.insert.get({ patientId, doctorId, startsAt, status, visitType, visitReason, fee, now });
      if (!result) throw new AppointmentError(409, 'Bu saat artık dolu. Başka bir saat seçin.');
      this.waitlist.deletePast.run(clinicDate(now));
      this.waitlist.leaveDay.run(patientId, doctorId, clinicDate(startsAt));
      const event = { appointmentId: result.id, startsAt, now };
      const automatic = status === 'scheduled';
      this.events.record({ ...event, type: 'REQUESTED', actor: 'patient', notify: automatic ? null : doctorId });
      if (automatic) this.events.record({ ...event, type: 'APPROVED', actor: 'system', notify: doctorId });
      return result;
    }).immediate();
  }

  // from verilmişse, randevu ekranda görülen saatten başka bir saate taşındığında işlem reddedilir.
  transition(userId, role, id, action, reasonText, from = null) {
    if (from !== null && !Number.isSafeInteger(from)) throw new AppointmentError(400, 'Randevunun saati geçersiz.');
    const update = this.repo.transitions[role][action];
    const reason = role === 'doctor' ? readReason(reasonText) : null;
    this.database.transaction(() => {
      const now = Date.now();
      const owned = this.repo.owned[role].get(id, userId);
      if (!owned) throw new AppointmentError(404, 'Randevu bulunamadı.');
      if (from !== null && from !== owned.startsAt) throw movedMeanwhile();
      if (action === 'approve') this.checkApproval(userId, owned, now);
      const changed = update.get({ id, userId, reason, now, from });
      if (changed) {
        const { type, notifies } = transitionEvents[action];
        const other = role === 'doctor' ? changed.patientId : changed.doctorId;
        this.events.record({
          type, actor: role, appointmentId: id, startsAt: changed.startsAt, now, notify: notifies ? other : null,
        });
        if (['reject', 'withdraw', 'cancel'].includes(action)) this.notifyOpened(changed.doctorId, [changed.startsAt], now);
        return;
      }
      throw invalidTransition();
    }).immediate();
  }

  // Kurallardan önce alınmış talepler silinmez, ancak kapalı güne onaylanamaz.
  checkApproval(doctorId, appointment, now) {
    if (appointment.status !== 'pending' || appointment.startsAt <= now) return;
    const closed = bookingClosure(clinicDate(appointment.startsAt), now);
    if (closed) throw new AppointmentError(409, 'Bu talep onaylanamaz. ' + closed.reason + '.');
    if (isLunchBreak(appointment.startsAt)) throw new AppointmentError(409, 'Bu talep onaylanamaz. ' + lunchMessage);
    if (this.repo.blocks.get(doctorId, appointment.startsAt, appointment.startsAt)) {
      throw new AppointmentError(409, 'Bu talep onaylanamaz. Bu saat takviminizde kapalı.');
    }
  }

  // Kullanıcı yalnızca taşıyabileceği kendi randevusu için aynı doktorun boş saatlerini görür.
  moveOptions(userId, role, id, date) {
    const { doctorId, patientId } = this.movable(userId, role, id, Date.now());
    return this.dayAvailability(doctorId, date, patientId);
  }

  // Doktor planlanmış, hasta bekleyen veya planlanmış randevuyu başlamadan taşıyabilir.
  movable(userId, role, id, now) {
    const appointment = this.repo.owned[role].get(id, userId);
    if (!appointment) throw new AppointmentError(404, 'Randevu bulunamadı.');
    const allowed = role === 'patient' ? ['pending', 'scheduled'] : ['scheduled'];
    if (!allowed.includes(appointment.status) || appointment.startsAt <= now) throw invalidTransition();
    return appointment;
  }

  // Hastanın seçtiği yeni saat, elle onaylayan doktorda yeniden onay bekler. Ücret ve muayene türü değişmez.
  reschedule(userId, role, id, from, startsAt) {
    this.database.transaction(() => {
      const now = Date.now();
      const { patientId, doctorId, startsAt: current } = this.movable(userId, role, id, now);
      if (!Number.isSafeInteger(from)) throw new AppointmentError(400, 'Randevunun mevcut saati eksik.');
      if (from !== current) throw movedMeanwhile();
      this.checkBookable(doctorId, startsAt, now);
      if (startsAt === current) throw new AppointmentError(400, 'Mevcut saatten farklı bir saat seçin.');
      if (this.repo.busy.get(doctorId, startsAt, startsAt) || this.repo.patientBusy.get(patientId, startsAt)) {
        throw new AppointmentError(409, 'Bu saat artık dolu. Başka bir saat seçin.');
      }
      const automatic = this.repo.approvalMode.get(doctorId) === 'auto';
      const status = role === 'doctor' || automatic ? 'scheduled' : 'pending';
      if (!this.repo.move[role].get({ id, userId, from, startsAt, status, now })) throw invalidTransition();
      const event = { appointmentId: id, startsAt, now };
      this.events.record({
        ...event, type: 'RESCHEDULED', actor: role, previousStartsAt: from, notify: role === 'doctor' ? patientId : doctorId,
      });
      if (role === 'patient' && automatic) this.events.record({ ...event, type: 'APPROVED', actor: 'system' });
      const date = clinicDate(startsAt);
      this.waitlist.leaveDay.run(patientId, doctorId, date);
      // Aynı gün içinde taşıma boş saat sayısını değiştirmez.
      if (date !== clinicDate(from)) this.notifyOpened(doctorId, [from], now);
    }).immediate();
  }

  calendar(doctorId, from, length) {
    if (!daySlots(from).length || ![1, 7].includes(length) || from > '9999-12-24') {
      throw new AppointmentError(400, 'Geçerli bir takvim tarihi seçin.');
    }
    const now = Date.now();
    const days = Array.from({ length }, (_, index) => {
      const date = addDays(from, index);
      const allSlots = daySlots(date);
      return {
        date, closed: clinicClosure(date), allSlots, lunchSlots: allSlots.filter(isLunchBreak),
        closedSlots: this.repo.blocks.all(doctorId, allSlots[0], allSlots.at(-1)),
      };
    });
    return { now, today: clinicDate(now), days };
  }

  // startsAt tek saati, date günün kalan saatlerini gösterir.
  calendarTimes({ startsAt, date }, now) {
    if ((startsAt === undefined) === (date === undefined)) {
      throw new AppointmentError(400, 'Bir saat veya bir gün seçin.');
    }
    if (date === undefined) {
      this.checkSlot(startsAt, now);
      if (isLunchBreak(startsAt)) throw new AppointmentError(400, lunchMessage + ' Bu saat zaten kapalı.');
      return [startsAt];
    }
    const times = bookableSlots(date).filter((time) => time > now);
    if (!times.length) throw new AppointmentError(400, 'Kalan saati olan bir gün seçin.');
    return times;
  }

  // Randevu alma da IMMEDIATE transaction kullanır, aynı saat için yalnızca biri başarılı olur.
  closeTimes(doctorId, target) {
    this.database.transaction(() => {
      const now = Date.now();
      const times = this.calendarTimes(target, now);
      const closed = clinicClosure(clinicDate(times[0]));
      if (closed) throw new AppointmentError(400, closed.reason + '. Bu gün zaten kapalı.');
      const active = this.repo.busy.all(doctorId, times[0], times.at(-1)).length;
      if (active) {
        throw new AppointmentError(409, times.length === 1
          ? 'Bu saatte bekleyen veya planlanan bir randevu var. Önce randevuyu sonuçlandırın veya taşıyın.'
          : `Bu günde bekleyen veya planlanan ${active} randevu var. Önce randevuları sonuçlandırın veya taşıyın.`);
      }
      for (const time of times) this.repo.addBlock.run(doctorId, time, now);
    }).immediate();
  }

  openTimes(doctorId, target) {
    this.database.transaction(() => {
      const now = Date.now();
      const times = this.calendarTimes(target, now);
      const opened = this.repo.blocks.all(doctorId, times[0], times.at(-1));
      if (!opened.length) throw new AppointmentError(409, 'Kapalı saat bulunamadı. Takvimi yenileyin.');
      this.repo.removeBlocks.run(doctorId, times[0], times.at(-1), now);
      this.notifyOpened(doctorId, opened, now);
    }).immediate();
  }
}
