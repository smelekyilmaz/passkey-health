const message = document.querySelector('#status');
const logout = document.querySelector('#logout');

async function loadAccount() {
  leaving = false;
  logout.disabled = true;
  const choice = readChoice(location.search);
  try {
    const response = await fetch('/api/auth/profile');
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) throw new Error();
    const { user, csrfToken } = await response.json();
    localStorage.setItem('signed-in', '1');
    sessionsCsrf = csrfToken;
    message.textContent = '';
    accountRole = user.role;
    const isDoctor = accountRole === 'doctor';
    // Seçim bir kez kullanılır ve adresten silinir. Doktor hesabında yok sayılır.
    const hasChoice = !isDoctor && Object.keys(choice).length > 0;
    if (location.search) history.replaceState(null, '', location.pathname + (hasChoice ? '#randevu-al' : location.hash));
    showProfile(user, csrfToken);
    accountMenu.hidden = false;
    document.querySelector('#overview-link').hidden = !isDoctor;
    document.querySelector('#home-link').hidden = isDoctor;
    document.querySelector('#booking-link').hidden = isDoctor;
    document.querySelector('#calendar-link').hidden = !isDoctor;
    document.querySelector('#appointments-label').textContent = isDoctor ? 'Randevular' : 'Randevularım';
    menu.hidden = false;
    loadPasskeys(csrfToken);
    loadAppointments(accountRole, csrfToken, hasChoice ? choice : null);
    startNotices(csrfToken);
    window.onhashchange = changePanel;
    showPanel(false);
    logout.onclick = async () => {
      if (!await confirmLeave()) return;
      closeMenus();
      logout.disabled = true;
      try {
        const result = await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrfToken },
        });
        if (result.status === 401) return leaveAccount(result);
        if (result.ok) {
          localStorage.removeItem('signed-in');
          leaving = true;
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
  closeMenus();
  accountMenu.hidden = true;
  clearProfile();
  message.textContent = '';
  logout.disabled = true;
});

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
  PROFILE_UPDATED: 'Profil bilgileri güncellendi',
  LOGOUT: 'Çıkış yapıldı',
  SESSION_CLOSED: 'Başka bir oturum kapatıldı',
  OTHER_SESSIONS_CLOSED: 'Diğer oturumlar kapatıldı',
  PASSKEY_SESSIONS_CLOSED: 'Kaldırılan geçiş anahtarıyla açılmış oturumlar kapatıldı',
};
let eventRequest;

function markCurrent(links, hash) {
  for (const link of links) {
    if (link.hash === hash) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

// Profil ekranından ayrılırken kaydedilmemiş değişiklik varsa adres geri alınır ve sorulur.
async function changePanel() {
  const target = location.hash;
  if (routes[target]?.section !== 'profile-section' && hasUnsaved()) {
    history.replaceState(null, '', '#profil');
    if (!await confirmLeave()) return;
    history.replaceState(null, '', target);
  }
  showPanel(true);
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
  if (!route.section) (view.querySelector('.welcome') ?? view.querySelector('.view-heading + p')).after(notice);
  const section = route.section && document.getElementById(route.section);
  const heading = section && !route.link ? section.querySelector('h2') : view.querySelector('h1');
  document.title = (heading.dataset.title ?? heading.textContent) + ' · Passkey Health';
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
  const icon = ['REGISTER_SUCCESS', 'PROFILE_UPDATED'].includes(eventType) ? 'user'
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
  historyStatus.className = 'loading';
  historyStatus.textContent = 'Geçmiş yükleniyor…';
  try {
    const response = await fetch('/api/auth/security-events', { signal });
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) throw new Error();
    const { events } = await response.json();
    if (signal.aborted) return;
    historyStatus.className = '';
    eventList.replaceChildren(...events.map(eventRow));
    historyStatus.textContent = events.length ? '' : 'Henüz kayıtlı bir işlem yok.';
  } catch {
    if (signal.aborted) return;
    historyStatus.className = 'error';
    historyStatus.textContent = 'Geçmiş yüklenemedi. Yenile düğmesiyle tekrar deneyin.';
  }
}

document.querySelector('#reload-events').onclick = loadEvents;

document.querySelector('.skip').onclick = (event) => {
  event.preventDefault();
  document.querySelector('#workspace').focus();
};
