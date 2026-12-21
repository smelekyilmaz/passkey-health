const message = document.querySelector('#status');
const logout = document.querySelector('#logout');

async function loadAccount() {
  logout.disabled = true;
  try {
    const response = await fetch('/api/auth/profile');
    if (response.status === 401) return location.replace('/login.html');
    if (!response.ok) throw new Error();
    const { user, csrfToken } = await response.json();
    message.textContent = user.username + ' · ' + (user.role === 'doctor' ? 'Doktor' : 'Hasta');
    loadPasskeys(csrfToken);
    loadAppointments(user.role, csrfToken);
    window.onhashchange = () => showPanel(true);
    showPanel(false);
    logout.onclick = async () => {
      logout.disabled = true;
      try {
        const result = await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrfToken },
        });
        if (result.ok || result.status === 401) return location.replace('/login.html');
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
  for (const panel of panels) panel.hidden = true;
  message.textContent = '';
  logout.disabled = true;
});

const panels = ['panel', 'passkeys', 'history'].map((id) => document.getElementById(id));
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

function showPanel(focus) {
  const active = panels.find((panel) => '#' + panel.id === location.hash) || panels[0];
  for (const panel of panels) panel.hidden = panel !== active;
  for (const link of document.querySelectorAll('.sidebar nav a')) {
    if (link.hash === '#' + active.id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (active.id === 'history') loadEvents();
  const heading = active.querySelector('h1');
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
    if (response.status === 401) return location.replace('/login.html');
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
