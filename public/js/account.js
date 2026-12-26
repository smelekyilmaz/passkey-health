const message = document.querySelector('#status');
const logout = document.querySelector('#logout');

async function loadAccount() {
  leaving = false;
  logout.disabled = true;
  try {
    const response = await fetch('/api/auth/profile');
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) throw new Error();
    const { user, csrfToken } = await response.json();
    localStorage.setItem('signed-in', '1');
    sessionsCsrf = csrfToken;
    message.textContent = user.username + ' · ' + (user.role === 'doctor' ? 'Doktor' : 'Hasta');
    accountRole = user.role;
    const isDoctor = accountRole === 'doctor';
    document.querySelector('#overview-link').hidden = !isDoctor;
    document.querySelector('#home-link').hidden = isDoctor;
    document.querySelector('#booking-link').hidden = isDoctor;
    document.querySelector('#calendar-link').hidden = !isDoctor;
    document.querySelector('#appointments-label').textContent = isDoctor ? 'Randevular' : 'Randevularım';
    menu.hidden = false;
    profile.replaceChildren();
    addProfileField('Ad', user.displayName || 'Belirtilmemiş');
    addProfileField('Kullanıcı adı', user.username);
    addProfileField('Rol', isDoctor ? 'Doktor' : 'Hasta');
    if (isDoctor) addProfileField('Uzmanlık', user.specialty);
    feeForm.hidden = !isDoctor;
    feeInput.value = user.fee ?? '';
    feeFeedback.textContent = '';
    feeForm.onsubmit = (event) => {
      event.preventDefault();
      saveFee(csrfToken);
    };
    introForm.hidden = !isDoctor;
    experienceInput.value = user.experienceYears ?? '';
    bioInput.value = user.bio ?? '';
    introFeedback.textContent = '';
    introForm.onsubmit = (event) => {
      event.preventDefault();
      saveIntroduction(csrfToken);
    };
    loadPasskeys(csrfToken);
    loadAppointments(accountRole, csrfToken);
    startNotices(csrfToken);
    window.onhashchange = () => showPanel(true);
    showPanel(false);
    logout.onclick = async () => {
      logout.disabled = true;
      try {
        const result = await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrfToken },
        });
        if (result.status === 401) return leaveAccount(result);
        if (result.ok) {
          localStorage.removeItem('signed-in');
          return location.replace('/login.html');
        }
        throw new Error();
      } catch {
        message.textContent = 'Çıkış doğrulanamadı. Sayfayı yenileyip tekrar deneyin.';
        logout.disabled = false;
      }
    };
  } catch {
    message.textContent = 'Hesap yüklenemedi. Sayfayı yenileyin.';
  }
}

window.addEventListener('pageshow', loadAccount);
window.addEventListener('pagehide', () => {
  window.onhashchange = null;
  eventRequest?.abort();
  eventList.replaceChildren();
  for (const section of [...views, ...settingsSections]) section.hidden = true;
  menu.hidden = true;
  profile.replaceChildren();
  message.textContent = '';
  logout.disabled = true;
});

const menu = document.querySelector('#menu');
const profile = document.querySelector('#profile');
const feeForm = document.querySelector('#fee-form');
const feeInput = document.querySelector('#fee');
const feeFeedback = document.querySelector('#fee-feedback');
const introForm = document.querySelector('#intro-form');
const experienceInput = document.querySelector('#experience');
const bioInput = document.querySelector('#bio');
const introFeedback = document.querySelector('#intro-feedback');
const views = [...document.querySelectorAll('#overview-view, #home-view, #booking-view, #appointments-view, #calendar-view, #settings-view')];
const settingsSections = [...document.querySelectorAll('#profile-section, #security-section, #history-section')];
const routes = {
  '#ozet': { view: 'overview-view', role: 'doctor' },
  '#genel-bakis': { view: 'home-view', role: 'patient' },
  '#randevu-al': { view: 'booking-view', role: 'patient' },
  '#randevular': { view: 'appointments-view' },
  '#takvim': { view: 'calendar-view', role: 'doctor' },
  '#ayarlar': { view: 'settings-view', section: 'profile-section', link: '#profil' },
  '#profil': { view: 'settings-view', section: 'profile-section' },
  '#guvenlik': { view: 'settings-view', section: 'security-section' },
  '#hareketler': { view: 'settings-view', section: 'history-section' },
};
const oldRoutes = { '#panel': '#randevular', '#passkeys': '#guvenlik', '#history': '#hareketler' };
let accountRole;
const eventList = document.querySelector('#events');
const historyStatus = document.querySelector('#history-status');
const eventLabels = {
  REGISTER_SUCCESS: 'Hesap oluşturuldu',
  REGISTER_FAILED: 'Kayıt başarısız oldu',
  LOGIN_SUCCESS: 'Başarılı giriş',
  LOGIN_FAILED: 'Giriş başarısız oldu',
  PASSKEY_ADDED: 'Geçiş anahtarı eklendi',
  PASSKEY_RENAMED: 'Geçiş anahtarının adı değiştirildi',
  PASSKEY_REMOVED: 'Geçiş anahtarı kaldırıldı',
  PASSKEY_FAILED: 'Geçiş anahtarı işlemi başarısız oldu',
  LOGOUT: 'Çıkış yapıldı',
  SESSION_CLOSED: 'Başka bir oturum kapatıldı',
  OTHER_SESSIONS_CLOSED: 'Diğer oturumlar kapatıldı',
  PASSKEY_SESSIONS_CLOSED: 'Kaldırılan geçiş anahtarıyla açılmış oturumlar kapatıldı',
};
let eventRequest;

function uiIcon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '/images/icons.svg#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function addProfileField(label, value) {
  profile.append(element('dt', label), element('dd', value));
}

async function saveProfileForm(form, feedback, path, csrfToken, body, onSaved) {
  if (form.inert) return;
  form.inert = true;
  feedback.className = '';
  feedback.textContent = 'Kaydediliyor…';
  try {
    const response = await fetch(path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(body),
    });
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) throw new Error((await response.json()).message);
    showSuccess(feedback, await onSaved(response));
  } catch (error) {
    feedback.className = 'error';
    feedback.textContent = error.name === 'Error' && error.message ? error.message : 'Kaydedilemedi. Yeniden deneyin.';
  } finally {
    form.inert = false;
    feedback.focus();
  }
}

function saveFee(csrfToken) {
  const fee = feeInput.value === '' ? null : Number(feeInput.value);
  return saveProfileForm(feeForm, feeFeedback, '/api/appointments/fee', csrfToken, { fee },
    () => 'Muayene ücreti kaydedildi: ' + feeLabel(fee));
}

function saveIntroduction(csrfToken) {
  const experienceYears = experienceInput.value === '' ? null : Number(experienceInput.value);
  return saveProfileForm(introForm, introFeedback, '/api/doctor/profile', csrfToken, { experienceYears, bio: bioInput.value },
    async (response) => {
      bioInput.value = (await response.json()).bio ?? '';
      return 'Tanıtım kaydedildi.';
    });
}

function markCurrent(links, hash) {
  for (const link of links) {
    if (link.hash === hash) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function showPanel(focus) {
  let hash = oldRoutes[location.hash] || location.hash;
  if (!Object.hasOwn(routes, hash) || (routes[hash].role && routes[hash].role !== accountRole)) {
    hash = accountRole === 'doctor' ? '#ozet' : '#genel-bakis';
  }
  if (hash !== location.hash) history.replaceState(null, '', hash);
  const route = routes[hash];
  for (const view of views) view.hidden = view.id !== route.view;
  for (const section of settingsSections) section.hidden = section.id !== route.section;
  markCurrent(menu.querySelectorAll('a'), route.section ? '#ayarlar' : hash);
  markCurrent(document.querySelectorAll('#settings-menu a'), route.link || hash);
  if (route.section === 'history-section') loadEvents();
  if (route.section === 'security-section') changeSessions({});
  clearNotice();

  const view = document.getElementById(route.view);
  if (!route.section) view.querySelector('.view-heading + p').after(notice);
  const section = route.section && document.getElementById(route.section);
  const heading = section && !route.link ? section.querySelector('h2') : view.querySelector('h1');
  document.title = heading.textContent + ' · Passkey Health';
  if (focus) heading.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function showSuccess(region, text) {
  region.className = 'success-alert';
  region.replaceChildren(uiIcon('check'), text);
}

function eventRow({ eventType, createdAt }) {
  const row = document.createElement('li');
  const failed = eventType.endsWith('_FAILED');
  const icon = eventType === 'REGISTER_SUCCESS' ? 'user'
    : failed ? 'alert' : eventType.startsWith('PASSKEY') ? 'key' : 'shield';
  row.className = icon;
  const title = document.createElement('strong');
  title.textContent = eventLabels[eventType] || 'Hesap işlemi';
  const time = document.createElement('time');
  time.dateTime = new Date(createdAt).toISOString();
  time.textContent = dateLabel.format(createdAt);
  row.append(uiIcon(icon), title, time);
  return row;
}

async function loadEvents() {
  eventRequest?.abort();
  eventRequest = new AbortController();
  const { signal } = eventRequest;
  eventList.replaceChildren();
  historyStatus.textContent = 'Geçmiş yükleniyor…';
  try {
    const response = await fetch('/api/auth/security-events', { signal });
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) throw new Error();
    const { events } = await response.json();
    if (signal.aborted) return;
    eventList.replaceChildren(...events.map(eventRow));
    historyStatus.textContent = events.length ? '' : 'Henüz kayıtlı bir işlem yok.';
  } catch {
    if (!signal.aborted) historyStatus.textContent = 'Geçmiş yüklenemedi. Yenile düğmesiyle tekrar deneyin.';
  }
}

document.querySelector('#reload-events').onclick = loadEvents;

document.querySelector('.skip').onclick = (event) => {
  event.preventDefault();
  document.querySelector('#workspace').focus();
};
