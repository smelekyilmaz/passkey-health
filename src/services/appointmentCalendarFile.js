import { createHash } from 'node:crypto';

const clinicName = 'Passkey Health';
const appointmentMs = 30 * 60 * 1000;

function escapeText(value) {
  return value.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n').replace(/[\u0000-\u001f\u007f]/g, '');
}

// RFC 5545 satırları en fazla 75 bayttır, devam satırı boşlukla başlar. Türkçe harfler bölünmez.
function foldLine(line) {
  const lines = [''];
  let size = 0;
  for (const character of line) {
    const bytes = Buffer.byteLength(character);
    if (size + bytes > 75) {
      lines.push(' ');
      size = 1;
    }
    lines[lines.length - 1] += character;
    size += bytes;
  }
  return lines.join('\r\n');
}

function utcTime(time) {
  return new Date(time).toISOString().replace(/[-:]|\.\d{3}/g, '');
}

// Hasta adı, ücret ve randevu nedeni dosyaya yazılmaz. UID, kayıt numarasını açıkça göstermez.
export function createCalendarFile({ id, doctor, specialty, startsAt }, now) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Passkey Health//Randevu//TR', 'BEGIN:VEVENT',
    `UID:${createHash('sha256').update('passkey-health:' + id).digest('hex').slice(0, 32)}@passkey-health.invalid`,
    'DTSTAMP:' + utcTime(now),
    'DTSTART:' + utcTime(startsAt),
    'DTEND:' + utcTime(startsAt + appointmentMs),
    'SUMMARY:' + escapeText(`${clinicName} randevusu: ${doctor}, ${specialty}`),
    'LOCATION:' + escapeText(clinicName),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldLine).join('\r\n');
}
