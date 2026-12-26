const serverStatus = document.querySelector('#server-status');
const webauthnStatus = document.querySelector('#webauthn-status');
const contextStatus = document.querySelector('#context-status');
const versionStatus = document.querySelector('#version-status');

function setStatus(element, message, state) {
  element.textContent = message;
  if (state) {
    element.dataset.state = state;
  }
}

function checkWebAuthnSupport() {
  const supported = 'PublicKeyCredential' in window
    && typeof navigator.credentials?.create === 'function'
    && typeof navigator.credentials?.get === 'function';

  setStatus(
    webauthnStatus,
    supported ? 'Tarayıcı API desteği var' : 'Tarayıcı API desteği yok',
    supported ? 'ok' : 'unavailable',
  );
}

function checkSecureContext() {
  const secure = window.isSecureContext;
  setStatus(
    contextStatus,
    secure ? 'Güvenli bağlam' : 'Güvenli bağlam değil',
    secure ? 'ok' : 'unavailable',
  );
}

async function checkServer() {
  try {
    const response = await fetch('/api/health', { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      throw new Error('Health isteği başarısız oldu.');
    }

    const result = await response.json();
    if (result.success !== true || result.status !== 'ok') {
      throw new Error('Sunucu sağlık kontrolü başarısız oldu.');
    }

    setStatus(serverStatus, 'Bağlı', 'ok');
    setStatus(versionStatus, result.version, 'ok');
  } catch {
    setStatus(serverStatus, 'Bağlantı kurulamadı', 'unavailable');
    setStatus(versionStatus, 'Bilinmiyor', 'unavailable');
  }
}

const zone = 'Europe/Istanbul';
const dayMs = 24 * 60 * 60 * 1000;
const bookingDays = 60;
const isoDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: zone });
const hourLabel = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'short', timeZone: zone });
const weekdayLabel = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: 'UTC' });
const shortDayLabel = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const departmentField = document.querySelector('#finder-department');
const doctorField = document.querySelector('#finder-doctor');
const dateField = document.querySelector('#finder-date');
const departmentList = document.querySelector('#departments');
const departmentToggle = document.querySelector('#departments-all');
const nearestList = document.querySelector('#nearest');
const doctorList = document.querySelector('#doctors');
const doctorToggle = document.querySelector('#doctors-all');
const doctorStatus = document.querySelector('#doctors-status');
const clearFilter = document.querySelector('#clear-filter');
const shownDepartments = 8;
const shownDoctors = 8;
let doctors = [];
let allDoctors = false;
let dateChosen = false;

function slotText(time) {
  const date = isoDay.format(time);
  const distance = Math.round((Date.parse(date) - Date.parse(isoDay.format(Date.now()))) / dayMs);
  const day = distance === 0 ? 'Bugün' : distance === 1 ? 'Yarın'
    : distance < 7 ? weekdayLabel.format(Date.parse(date)) : shortDayLabel.format(Date.parse(date));
  return day + ' ' + hourLabel.format(time);
}

// Giriş yoksa hesap sayfası seçimi koruyarak giriş ekranına götürür.
function bookingPath(choice) {
  return '/account.html' + choiceQuery(choice) + '#randevu-al';
}

function bookingLink(doctor, className) {
  const link = element('a', 'Randevu al', className);
  link.href = bookingPath({ doctorId: doctor.id, date: doctor.nextSlot ? isoDay.format(doctor.nextSlot) : undefined });
  link.setAttribute('aria-label', 'Randevu al · ' + doctor.name);
  return link;
}

function experienceText({ experienceYears }) {
  return experienceYears === null ? '' : experienceYears + ' yıl';
}

function nearestRow(doctor) {
  const row = element('li', '', 'near');
  const who = document.createElement('div');
  who.append(element('strong', doctor.name),
    element('small', [doctor.specialty, experienceText(doctor)].filter(Boolean).join(' · ')));
  const when = element('div', '', 'when');
  when.append(element('span', slotText(doctor.nextSlot), 'time'), element('small', feeLabel(doctor.fee)));
  row.append(avatar(doctor.name, doctor.specialty), who, when, bookingLink(doctor, 'button soft'));
  return row;
}

function doctorCard(doctor) {
  const card = element('li', '', 'doctor lift');
  const who = element('div', '', 'who');
  const text = document.createElement('div');
  text.append(element('h3', doctor.name), element('span', doctor.specialty, 'tag tone-' + departmentLook(doctor.specialty).tone));
  who.append(avatar(doctor.name, doctor.specialty), text);
  const facts = element('div', '', 'facts');
  if (doctor.experienceYears !== null) facts.append(iconText('badge', experienceText(doctor) + ' deneyim'));
  facts.append(iconText('wallet', feeLabel(doctor.fee)));
  card.append(who, facts, iconText('clock', doctor.nextSlot ? 'En yakın: ' + slotText(doctor.nextSlot) : 'Uygun saat yok', 'next-time'),
    bookingLink(doctor, 'button soft'));
  return card;
}

function emptyRow(text) {
  const row = element('li', '', 'empty');
  row.append(emptyArt('search'), element('p', text));
  return row;
}

function byNextSlot(list) {
  return list.filter((doctor) => doctor.nextSlot)
    .sort((a, b) => a.nextSlot - b.nextSlot || a.name.localeCompare(b.name, 'tr'));
}

function visibleDoctors() {
  return doctors.filter((doctor) => !departmentField.value || doctor.specialty === departmentField.value);
}

// Kullanıcı gün seçmediyse seçili doktorların en yakın günü gösterilir.
function suggestDate() {
  if (dateChosen) return;
  const list = visibleDoctors().filter((doctor) => !doctorField.value || String(doctor.id) === doctorField.value);
  const [first] = byNextSlot(list);
  if (first) dateField.value = isoDay.format(first.nextSlot);
}

function showDoctors() {
  const department = departmentField.value;
  const list = visibleDoctors();
  const nearest = byNextSlot(list).slice(0, 4);
  nearestList.replaceChildren(...nearest.length ? nearest.map(nearestRow) : [emptyRow('Şu an uygun saat yok.')]);
  const shown = allDoctors || department ? list : list.slice(0, shownDoctors);
  doctorList.replaceChildren(...shown.map(doctorCard));
  doctorToggle.hidden = shown.length === list.length;
  clearFilter.hidden = !department;
  doctorStatus.textContent = department ? `${department}: ${list.length} doktor gösteriliyor.`
    : doctors.length ? '' : 'Henüz kayıtlı doktor yok.';
  for (const button of departmentList.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.value === department));
  }
}

function chooseDepartment(name) {
  departmentField.value = name;
  doctorField.replaceChildren(new Option('Tüm doktorlar', ''),
    ...visibleDoctors().map((doctor) => new Option(doctor.name, doctor.id)));
  showDoctors();
  suggestDate();
}

function revealDoctors() {
  const title = document.querySelector('#doctors-title');
  title.focus({ preventScroll: true });
  document.querySelector('#doktorlar').scrollIntoView();
}

function showDepartments(departments) {
  departmentField.append(...departments.map((name) => new Option(name, name)));
  // Tanıdık bölümler ortak listedeki sırayla, diğerleri sonda durur.
  const order = Object.keys(departmentLooks);
  const place = (name) => (order.indexOf(name.toLocaleLowerCase('tr')) + 1) || order.length + 1;
  const cards = [...departments].sort((a, b) => place(a) - place(b));
  departmentList.replaceChildren(...cards.map((name, index) => {
    const { icon, tone } = departmentLook(name);
    const item = document.createElement('li');
    const button = element('button', '', 'lift tone-' + tone);
    button.type = 'button';
    button.value = name;
    button.setAttribute('aria-pressed', 'false');
    button.append(toneIcon(icon, tone), element('span', name));
    button.onclick = () => {
      chooseDepartment(departmentField.value === name ? '' : name);
      if (departmentField.value) revealDoctors();
    };
    item.hidden = index >= shownDepartments;
    item.append(button);
    return item;
  }));
  departmentToggle.hidden = departments.length <= shownDepartments;
}

function fillDates() {
  const today = Date.parse(isoDay.format(Date.now()));
  for (let offset = 0; offset <= bookingDays; offset += 1) {
    const day = new Date(today + offset * dayMs);
    if ([0, 6].includes(day.getUTCDay())) continue;
    dateField.add(new Option(shortDayLabel.format(day) + ' ' + weekdayLabel.format(day), day.toISOString().slice(0, 10)));
  }
}

async function readList(path, name) {
  const response = await fetch(path, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('Liste isteği başarısız oldu.');
  return (await response.json())[name];
}

async function loadDepartments() {
  const status = document.querySelector('#departments-status');
  try {
    const departments = await readList('/api/departments', 'departments');
    showDepartments(departments);
    status.textContent = departments.length ? departments.length + ' bölüm yüklendi.' : 'Henüz kayıtlı bölüm yok.';
    status.classList.toggle('visually-hidden', departments.length > 0);
  } catch {
    departmentList.replaceChildren();
    status.classList.remove('visually-hidden');
    status.textContent = 'Bölümler yüklenemedi. Sayfayı yenileyip tekrar deneyin.';
  }
}

async function loadDoctors() {
  const status = document.querySelector('#nearest-status');
  try {
    doctors = await readList('/api/doctors', 'doctors');
    chooseDepartment(departmentField.value);
    status.textContent = 'En yakın randevular yüklendi.';
  } catch {
    status.textContent = '';
    nearestList.replaceChildren(emptyRow('Doktorlar yüklenemedi. Biraz bekleyip sayfayı yenileyin.'));
    doctorStatus.textContent = 'Doktorlar yüklenemedi. Biraz bekleyip sayfayı yenileyin.';
  }
}

departmentField.onchange = () => chooseDepartment(departmentField.value);
doctorField.onchange = suggestDate;
dateField.onchange = () => {
  dateChosen = true;
};
document.querySelector('#finder').onsubmit = (event) => {
  event.preventDefault();
  location.assign(bookingPath({
    department: departmentField.value, doctorId: Number(doctorField.value) || undefined, date: dateField.value,
  }));
};
departmentToggle.onclick = () => {
  const open = departmentToggle.getAttribute('aria-expanded') !== 'true';
  departmentToggle.setAttribute('aria-expanded', String(open));
  departmentToggle.textContent = open ? 'Daha az' : 'Tümü';
  for (const [index, item] of [...departmentList.children].entries()) item.hidden = !open && index >= shownDepartments;
};
doctorToggle.onclick = () => {
  allDoctors = true;
  showDoctors();
  doctorList.children[shownDoctors].querySelector('a').focus();
};
document.querySelector('#show-doctors').onclick = () => {
  allDoctors = true;
  chooseDepartment('');
};
clearFilter.onclick = () => {
  chooseDepartment('');
  document.querySelector('#doctors-title').focus({ preventScroll: true });
};

const siteMenu = document.querySelector('#site-menu');
const menuToggle = document.querySelector('#menu-toggle');
function toggleMenu(open) {
  siteMenu.classList.toggle('open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
}
menuToggle.onclick = () => toggleMenu(!siteMenu.classList.contains('open'));
siteMenu.onclick = (event) => event.target.closest('a') && toggleMenu(false);
document.onkeydown = (event) => {
  if (event.key !== 'Escape' || !siteMenu.classList.contains('open')) return;
  toggleMenu(false);
  menuToggle.focus();
};

fillDates();
checkWebAuthnSupport();
checkSecureContext();
checkServer();
loadDepartments();
loadDoctors();
