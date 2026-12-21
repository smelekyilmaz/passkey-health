const clinic = document.querySelector('#clinic');
const booking = document.querySelector('#booking');
const specialty = document.querySelector('#specialty');
const doctor = document.querySelector('#doctor');
const day = document.querySelector('#day');
const slot = document.querySelector('#slot');
const book = document.querySelector('#book');
const availability = document.querySelector('#availability');
const visits = document.querySelector('#visits');
const notice = document.querySelector('#clinic-message');
const zone = 'Europe/Istanbul';
const dateLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short', timeZone: zone });
const timeLabel = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'short', timeZone: zone });
const dayLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeZone: zone });
const labels = { scheduled: 'Planlandı', completed: 'Tamamlandı', cancelled: 'İptal edildi' };
let clinicRequests;

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showVisits({ appointments, now }, isDoctor, change) {
  visits.replaceChildren();
  const today = [];
  const upcoming = [];
  const past = [];
  for (const item of appointments) {
    if (isDoctor && dayLabel.format(item.startsAt) === dayLabel.format(now)) today.push(item);
    else if (item.startsAt > now && item.status === 'scheduled') upcoming.push(item);
    else past.push(item);
  }

  const completed = (isDoctor ? today : appointments).filter((item) => item.status === 'completed');
  const data = [
    ['calendar', isDoctor ? 'Bugünkü randevular' : 'Yaklaşan randevular', isDoctor ? today.length : upcoming.length],
    ['clock', isDoctor ? 'Sonraki günler' : 'Sıradaki randevu',
      isDoctor ? upcoming.length : upcoming.length ? timeLabel.format(upcoming[0].startsAt) : 'Yok'],
    ['check', isDoctor ? 'Bugün tamamlanan' : 'Tamamlanan', completed.length],
  ];
  const summary = document.querySelector('#summary');
  summary.replaceChildren();
  for (const [icon, title, value] of data) {
    const card = document.createElement('div');
    card.append(uiIcon(icon), element('p', title), element('strong', value));
    if (!isDoctor && icon === 'clock' && upcoming.length) {
      card.append(element('small', dayLabel.format(upcoming[0].startsAt)));
    }
    summary.append(card);
  }

  function group(title, records) {
    const section = document.createElement('section');
    const heading = element('h2', title);
    heading.append(element('span', records.length));
    section.append(heading);
    visits.append(section);
    if (!records.length) {
      const empty = element('p', 'Bu bölümde randevu yok.', 'empty');
      empty.prepend(uiIcon('calendar'));
      section.append(empty);
      return;
    }
    const rows = document.createElement('ul');
    for (const item of records) {
      const row = element('li', '', 'visit');
      const detail = document.createElement('div');
      const name = isDoctor ? item.patient : item.doctor;
      const time = element('time', dateLabel.format(item.startsAt));
      time.dateTime = new Date(item.startsAt).toISOString();
      detail.append(element('strong', name), element('p', item.specialty), time);
      const badge = element('div', '', 'date-badge');
      badge.append(element('strong', new Intl.DateTimeFormat('tr-TR', { day: '2-digit', timeZone: zone }).format(item.startsAt)),
        element('small', new Intl.DateTimeFormat('tr-TR', { month: 'short', timeZone: zone }).format(item.startsAt)));
      row.append(badge);
      row.append(detail, element('span', labels[item.status], item.status));
      if (item.status === 'scheduled' && (isDoctor ? item.startsAt <= now : item.startsAt > now)) {
        const button = element('button', isDoctor ? 'Tamamlandı olarak işaretle' : 'İptal et', isDoctor ? '' : 'danger');
        button.setAttribute('aria-label', button.textContent + ' · ' + name + ' · ' + time.textContent);
        button.onclick = () => change(item.id, name + ' · ' + time.textContent);
        row.append(button);
      }
      rows.append(row);
    }
    section.append(rows);
  }

  if (isDoctor) group('Bugün', today);
  group(isDoctor ? 'Sonraki günler' : 'Yaklaşan randevular', upcoming);
  group('Geçmiş ve iptal edilenler', past.reverse());
}

function loadAppointments(role, csrfToken) {
  clinicRequests?.abort();
  clinicRequests = new AbortController();
  const { signal } = clinicRequests;
  const isDoctor = role === 'doctor';
  let doctors = [];
  let revision = 0;
  clinic.hidden = false;
  document.querySelector('#panel-title').textContent = isDoctor ? 'Doktor paneli' : 'Hasta paneli';

  async function api(path, method = 'GET', body) {
    const write = method !== 'GET';
    const response = await fetch('/api/appointments' + path, {
      signal, method,
      headers: write ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken } : {},
      body: write ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) location.replace('/login.html');
    if (response.status === 204) return;
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'İstek reddedildi. Sayfayı yenileyin.');
    return data;
  }

  async function updateSlots() {
    const selectedDay = document.querySelector('#selected-day');
    selectedDay.textContent = day.value && day.validity.valid
      ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'UTC' }).format(day.valueAsDate)
      : '';
    const current = ++revision;
    book.disabled = true;
    slot.disabled = true;
    slot.replaceChildren(new Option('Saat seçin', ''));
    availability.textContent = doctors.length ? 'Doktor ve tarih seçin.' : 'Henüz kayıtlı doktor yok.';
    if (!doctor.value || !day.value || !day.validity.valid) return;
    availability.textContent = 'Uygun saatler yükleniyor…';
    try {
      const params = new URLSearchParams({ doctorId: doctor.value, date: day.value });
      const { slots } = await api('/availability?' + params);
      if (current !== revision || signal.aborted) return;
      for (const time of slots) slot.add(new Option(timeLabel.format(time), String(time)));
      slot.disabled = !slots.length;
      availability.textContent = slots.length ? 'Randevu süresi 30 dakikadır.' : 'Uygun saat yok. Başka bir gün seçin.';
    } catch {
      if (current === revision && !signal.aborted) availability.textContent = 'Saatler alınamadı. Tarihi kontrol edip yenileyin.';
    }
  }

  function updateDoctors() {
    doctor.replaceChildren(new Option('Doktor seçin', ''));
    for (const entry of doctors.filter((d) => d.specialty === specialty.value)) {
      doctor.add(new Option(entry.name, String(entry.id)));
    }
    doctor.disabled = !specialty.value;
    updateSlots();
  }

  async function loadDoctors() {
    const data = await api('/doctors');
    if (signal.aborted) return;
    doctors = data.doctors;
    booking.hidden = false;
    day.min = data.today;
    day.value = data.today;
    specialty.replaceChildren(new Option('Uzmanlık seçin', ''));
    for (const field of new Set(doctors.map((d) => d.specialty))) specialty.add(new Option(field, field));
    specialty.disabled = !doctors.length;
    updateDoctors();
    day.disabled = !doctors.length;
  }

  async function refresh(operation) {
    if (clinic.inert) return;
    clinic.inert = true;
    notice.className = '';
    notice.textContent = operation ? 'İşlem sürüyor…' : 'Randevular yükleniyor…';
    let result = '';
    try {
      if (operation) result = await operation();
    } catch (error) {
      notice.className = 'error';
      result = error.name === 'Error' ? error.message : 'İşlem doğrulanamadı. Listeyi kontrol edin.';
    }
    try {
      const data = await api('');
      if (signal.aborted) return;
      showVisits(data, isDoctor, change);
      if (!isDoctor) await (operation ? updateSlots() : loadDoctors());
      if (result && !notice.classList.contains('error')) showSuccess(notice, result);
      else notice.textContent = result;
    } catch {
      if (!signal.aborted) {
        notice.className = 'error';
        notice.textContent = result + ' Veriler güncellenemedi. Yenile düğmesini kullanın.';
      }
    } finally {
      if (!signal.aborted) {
        clinic.inert = false;
        if (operation) notice.focus();
      }
    }
  }

  function change(id, description) {
    const action = isDoctor ? 'complete' : 'cancel';
    const question = isDoctor ? 'Randevu tamamlandı mı?' : 'Randevu iptal edilsin mi?';
    if (!window.confirm(description + '\n' + question)) return;
    refresh(async () => {
      await api('/' + id + '/' + action, 'PATCH', {});
      return isDoctor ? 'Randevu tamamlandı.' : 'Randevu iptal edildi.';
    });
  }

  specialty.onchange = updateDoctors;
  doctor.onchange = day.onchange = updateSlots;
  slot.onchange = () => { book.disabled = !slot.value; };
  booking.onsubmit = (event) => {
    event.preventDefault();
    if (book.disabled) return;
    refresh(async () => {
      await api('', 'POST', { doctorId: Number(doctor.value), startsAt: Number(slot.value) });
      return 'Randevu oluşturuldu.';
    });
  };
  document.querySelector('#refresh').onclick = () => refresh();
  refresh();
}

window.addEventListener('pagehide', () => {
  clinicRequests?.abort();
  clinic.hidden = true;
  clinic.inert = false;
  booking.hidden = true;
  visits.replaceChildren();
  document.querySelector('#summary').replaceChildren();
  booking.reset();
});
