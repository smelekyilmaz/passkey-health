const halfHour = 30 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;
const clinicOffset = 3 * 60 * 60 * 1000;

export const bookingDays = 60;

// Dinî bayramlar her yıl değiştiği için listede yoktur.
const holidays = {
  '01-01': 'Yılbaşı',
  '04-23': 'Ulusal Egemenlik ve Çocuk Bayramı',
  '05-01': 'Emek ve Dayanışma Günü',
  '05-19': 'Atatürk’ü Anma, Gençlik ve Spor Bayramı',
  '07-15': 'Demokrasi ve Millî Birlik Günü',
  '08-30': 'Zafer Bayramı',
  '10-29': 'Cumhuriyet Bayramı',
};

export function clinicDate(time) {
  return new Date(time + clinicOffset).toISOString().slice(0, 10);
}

export function addDays(date, count) {
  return new Date(Date.parse(date) + count * dayMs).toISOString().slice(0, 10);
}

export function daySlots(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const start = Date.parse(date + 'T09:00:00+03:00');
  if (!Number.isFinite(start) || clinicDate(start) !== date) return [];
  return Array.from({ length: 16 }, (_, index) => start + index * halfHour);
}

// Öğle arası 12.00–13.00. Eski randevular takvimde görünebilsin diye daySlots bu saatleri de döndürür.
export function isLunchBreak(time) {
  return new Date(time + clinicOffset).getUTCHours() === 12;
}

export function bookableSlots(date) {
  return daySlots(date).filter((time) => !isLunchBreak(time));
}

export function clinicClosure(date) {
  const holiday = holidays[date.slice(5)];
  if (holiday) return { type: 'holiday', reason: 'Resmî tatil: ' + holiday };
  if ([0, 6].includes(new Date(date).getUTCDay())) return { type: 'weekend', reason: 'Klinik hafta sonu kapalıdır' };
  return null;
}

// Yeni randevu kurallarının tamamı: tatil, hafta sonu ve en fazla 60 gün.
export function bookingClosure(date, now) {
  const closure = clinicClosure(date);
  if (closure) return closure;
  if (date > addDays(clinicDate(now), bookingDays)) {
    return { type: 'limit', reason: `Randevu en fazla ${bookingDays} gün sonrasına alınabilir` };
  }
  return null;
}

export function bookingDates(now) {
  const today = clinicDate(now);
  return Array.from({ length: bookingDays + 1 }, (_, index) => addDays(today, index));
}
