import { DoctorPanelRepository } from '../database/repositories/doctorPanel.repository.js';
import { AppointmentError } from './appointment.service.js';
import { addDays, clinicDate } from './clinicCalendar.js';

const maxNote = 500;
const maxBio = 300;

function dayStart(date) {
  return Date.parse(date + 'T00:00:00+03:00');
}

function nextMonth(month) {
  return addDays(month + '-01', 31).slice(0, 7);
}

function readMonth(value, now) {
  if (value === undefined) return clinicDate(now).slice(0, 7);
  if (typeof value !== 'string' || !/^(19[7-9]\d|[2-8]\d{3})-(0[1-9]|1[0-2])$/.test(value)) {
    throw new AppointmentError(400, 'Geçerli bir ay seçin.');
  }
  return value;
}

// Haftalar pazartesi başlar, ayın dışında kalan günler sayılmaz.
function monthWeeks(month) {
  const last = addDays(nextMonth(month) + '-01', -1);
  const weeks = [];
  for (let from = month + '-01'; from <= last;) {
    const sunday = addDays(from, 6 - ((new Date(from).getUTCDay() + 6) % 7));
    const to = sunday < last ? sunday : last;
    weeks.push({ from, to, count: 0 });
    from = addDays(to, 1);
  }
  return weeks;
}

function readNote(value) {
  if (value === null) return null;
  const note = typeof value === 'string' ? value.replaceAll('\r\n', '\n').trim() : '';
  if (!note) throw new AppointmentError(400, 'Not boş olamaz. Silmek için "Notu sil" düğmesini kullanın.');
  if (note.length > maxNote || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(note)) {
    throw new AppointmentError(400, `Not en fazla ${maxNote} karakterlik düz metin olabilir.`);
  }
  return note;
}

// Satır sonları boşluğa çevrilir, kartta tek paragraf görünür.
function readIntroduction({ experienceYears, bio }) {
  if (experienceYears !== null && (!Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 60)) {
    throw new AppointmentError(400, 'Deneyim yılı 0 ile 60 arasında bir tam sayı olmalıdır.');
  }
  const text = bio === null ? '' : typeof bio === 'string' ? bio.replace(/\s+/g, ' ').trim() : undefined;
  if (text === undefined || text.length > maxBio || /[\u0000-\u001f\u007f]/.test(text)) {
    throw new AppointmentError(400, `Kısa bilgi en fazla ${maxBio} karakterlik düz metin olabilir.`);
  }
  return { experienceYears, bio: text || null };
}

export class DoctorPanelService {
  constructor(database) {
    this.database = database;
    this.repo = new DoctorPanelRepository(database);
  }

  summary(doctorId, requestedMonth) {
    const now = Date.now();
    const month = readMonth(requestedMonth, now);
    const today = clinicDate(now);
    return this.database.transaction(() => ({
      now,
      currentMonth: today.slice(0, 7),
      hasAppointments: Boolean(this.repo.hasAppointments.get(doctorId)),
      pending: this.repo.pendingCount.get(doctorId, now),
      next: this.repo.next.get(doctorId, now) ?? null,
      today: this.repo.day.all({ doctorId, now, from: dayStart(today), to: dayStart(addDays(today, 1)) }),
      month: this.monthSummary(doctorId, month, now),
    }))();
  }

  // Ücretler yalnızca tamamlanan randevulardan toplanır, planlanan randevu henüz alacak değildir.
  monthSummary(doctorId, month, now) {
    const summary = {
      month, completed: 0, planned: 0, waiting: 0, cancelled: 0, rejected: 0, noShow: 0,
      paidTotal: 0, unpaidTotal: 0, withoutFee: 0, weeks: monthWeeks(month),
    };
    const visits = this.repo.month.all(doctorId, dayStart(month + '-01'), dayStart(nextMonth(month) + '-01'));
    for (const { startsAt, status, fee, paid } of visits) {
      if (status === 'cancelled' || status === 'rejected') summary[status] += 1;
      if (status === 'no_show') summary.noShow += 1;
      if (status === 'scheduled') {
        summary.planned += 1;
        if (startsAt <= now) summary.waiting += 1;
      }
      if (status === 'completed') {
        summary.completed += 1;
        if (fee === null) summary.withoutFee += 1;
        else summary[paid ? 'paidTotal' : 'unpaidTotal'] += fee;
      }
      if (status === 'scheduled' || status === 'completed') {
        const date = clinicDate(startsAt);
        summary.weeks.find((week) => date <= week.to).count += 1;
      }
    }
    return summary;
  }

  ownVisit(doctorId, id) {
    const visit = this.repo.visit.get(id, doctorId);
    if (!visit) throw new AppointmentError(404, 'Randevu bulunamadı.');
    return visit;
  }

  visit(doctorId, id) {
    const { patientId, startsAt } = this.ownVisit(doctorId, id);
    const earlier = { doctorId, patientId, startsAt, id };
    return {
      note: this.repo.note.get(id) ?? null,
      previous: this.repo.previous.all(earlier),
      previousTotal: this.repo.previousCount.get(earlier),
    };
  }

  setIntroduction(doctorId, values) {
    const introduction = readIntroduction(values);
    this.repo.saveIntroduction.run({ ...introduction, doctorId, now: Date.now() });
    return introduction;
  }

  // null notu siler.
  setNote(doctorId, id, value) {
    this.ownVisit(doctorId, id);
    const note = readNote(value);
    if (note === null) this.repo.deleteNote.run(id);
    else this.repo.saveNote.run(id, note, Date.now());
    return { note };
  }
}
