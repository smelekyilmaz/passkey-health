const bell = document.querySelector('#bell');
const bellCount = document.querySelector('#bell-count');
const bellNews = document.querySelector('#bell-news');
const noticePanel = document.querySelector('#notifications');
const noticeList = document.querySelector('#notification-list');
const noticeStatus = document.querySelector('#notification-status');
const readAllButton = document.querySelector('#read-all');
const refreshEvery = 60 * 1000;
const noticeTexts = {
  doctor: {
    REQUESTED: 'Yeni randevu talebi',
    BOOKED: 'Yeni randevu',
    WITHDRAWN: 'Hasta talebini geri çekti',
    CANCELLED: 'Hasta randevuyu iptal etti',
    RESCHEDULED: 'Hasta randevunun saatini değiştirdi',
    RESCHEDULE_REQUESTED: 'Hasta saati değiştirdi, onayınızı bekliyor',
  },
  patient: {
    APPROVED: 'Randevu talebiniz onaylandı',
    REJECTED: 'Randevu talebiniz reddedildi',
    CANCELLED: 'Doktor randevunuzu iptal etti',
    RESCHEDULED: 'Randevunuzun saati değişti',
    SLOT_OPENED: 'Beklediğiniz günde yer açıldı',
    REMINDER: 'Randevu hatırlatması',
  },
};
// Randevuya bağlı olmayan hesap bildirimleri iki rolde de aynıdır.
const accountNoticeTexts = {
  SESSION_OPENED: 'Hesabınızda yeni oturum açıldı',
  PASSKEY_ADDED: 'Hesabınıza yeni Passkey eklendi',
};
let noticeCsrf;
let noticeRequest;
let noticeTimer;
let shownNotices = '';
let lastUnread = null;
let newestNotice = 0;

function showUnread(unread) {
  bellCount.hidden = !unread;
  bellCount.textContent = unread > 99 ? '99+' : unread;
  bell.setAttribute('aria-label', unread ? `Bildirimler, ${unread} okunmamış` : 'Bildirimler, okunmamış yok');
  readAllButton.disabled = !unread;
  // Ekran okuyucuya yalnızca sayı arttığında haber verilir.
  if (lastUnread !== null && unread > lastUnread) bellNews.textContent = `${unread} okunmamış bildiriminiz var.`;
  lastUnread = unread;
}

function noticeRow(item) {
  const row = element('li', '', item.read ? '' : 'unread');
  const accountTitle = accountNoticeTexts[item.type];
  const title = accountTitle || noticeTexts[accountRole][item.type] || 'Randevu güncellendi';
  const detail = accountTitle ? 'Bu siz değilseniz Giriş ve güvenlik bölümünü kontrol edin.'
    : item.name + ' · ' + (item.date ? longDay.format(Date.parse(item.date)) : dateLabel.format(item.startsAt));
  const open = element('button', '', 'notification-open');
  open.type = 'button';
  open.dataset.key = 'open-' + item.id;
  open.append(element('strong', title), element('span', detail));
  if (item.previousStartsAt) open.append(element('span', 'Eski saat: ' + dateLabel.format(item.previousStartsAt)));
  if (item.date) open.append(element('span', 'Saat size ayrılmadı, ilk alan alır.'));
  open.append(element('small', (item.read ? '' : 'Okunmadı · ') + dateLabel.format(item.createdAt)));
  open.onclick = () => openNotice(item);
  row.append(open);
  if (!item.read) {
    const read = element('button', 'Okundu', 'secondary');
    read.type = 'button';
    read.dataset.key = 'read-' + item.id;
    read.setAttribute('aria-label', 'Okundu yap · ' + title + ' · ' + (accountTitle ? dateLabel.format(item.createdAt) : detail));
    read.onclick = () => changeNotices('/' + item.id + '/read', {});
    row.append(read);
  }
  return row;
}

// Liste değişmediyse yeniden çizilmez, değiştiyse klavye odağı aynı bildirimde kalır.
function showNotices(notifications) {
  const next = JSON.stringify(notifications);
  if (next === shownNotices) return;
  shownNotices = next;
  newestNotice = notifications[0]?.id ?? 0;
  const key = noticeList.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  noticeList.replaceChildren(...notifications.map(noticeRow));
  if (key) {
    const target = noticeList.querySelector(`[data-key="${key}"]`)
      ?? noticeList.querySelector(`[data-key="open-${key.split('-')[1]}"]`);
    (target ?? document.querySelector('#notifications-title')).focus();
  }
}

function noticeError(text) {
  noticeStatus.className = 'error';
  noticeStatus.textContent = text;
}

// Sunucu bu isteği etkinlik saymaz, bu yüzden otomatik yenileme oturumu açık tutmaz.
async function loadNotices() {
  noticeRequest?.abort();
  noticeRequest = new AbortController();
  const { signal } = noticeRequest;
  try {
    const response = await fetch('/api/notifications', { signal });
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) throw new Error();
    const { unread, notifications } = await response.json();
    if (signal.aborted) return;
    showUnread(unread);
    showNotices(notifications);
    noticeStatus.className = '';
    noticeStatus.replaceChildren(...notifications.length ? [] : [emptyArt('bell'), 'Henüz bildiriminiz yok.']);
  } catch {
    if (!signal.aborted) noticeError('Bildirimler alınamadı. Yenile düğmesiyle tekrar deneyin.');
  }
}

async function writeNotices(path, body) {
  const response = await fetch('/api/notifications' + path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': noticeCsrf },
    body: JSON.stringify(body),
  });
  if (response.status === 401) leaveAccount(response);
  if (!response.ok) throw new Error('İşlem tamamlanamadı. Yenile düğmesiyle tekrar deneyin.');
}

async function changeNotices(path, body) {
  try {
    await writeNotices(path, body);
    await loadNotices();
  } catch {
    noticeError('İşlem tamamlanamadı. Yenile düğmesiyle tekrar deneyin.');
  }
}

async function openNotice(item) {
  if (noticeList.inert || !await confirmLeave()) return;
  noticeList.inert = true;
  noticeStatus.className = '';
  noticeStatus.textContent = 'Açılıyor…';
  try {
    if (!item.read) await writeNotices('/' + item.id + '/read', {});
    if (accountNoticeTexts[item.type]) {
      noticePanel.close();
      history.pushState(null, '', '#guvenlik');
      showPanel(true);
    } else if (item.type === 'SLOT_OPENED') {
      openBooking(item.doctorId, item.date);
      noticePanel.close();
      focusBooking();
    } else await openVisit(item.appointmentId, () => noticePanel.close());
    loadNotices();
  } catch (error) {
    if (error.name !== 'AbortError') {
      noticeError(error.name === 'Error' ? error.message : 'Bildirim açılamadı. Yeniden deneyin.');
    }
  } finally {
    noticeList.inert = false;
  }
}

function startNotices(csrfToken) {
  stopNotices();
  noticeCsrf = csrfToken;
  bell.disabled = false;
  loadNotices();
  noticeTimer = setInterval(() => {
    if (document.visibilityState === 'visible') loadNotices();
  }, refreshEvery);
}

function stopNotices() {
  clearInterval(noticeTimer);
  noticeTimer = undefined;
  noticeRequest?.abort();
  noticePanel.close();
  noticeList.replaceChildren();
  noticeStatus.textContent = '';
  bellNews.textContent = '';
  bellCount.hidden = true;
  bell.disabled = true;
  shownNotices = '';
  lastUnread = null;
}

bell.onclick = () => {
  noticePanel.showModal();
  loadNotices();
};
readAllButton.onclick = () => changeNotices('/read-all', { upTo: newestNotice });
document.querySelector('#reload-notifications').onclick = loadNotices;
document.addEventListener('visibilitychange', () => {
  if (noticeTimer !== undefined && document.visibilityState === 'visible') loadNotices();
});
window.addEventListener('pagehide', stopNotices);
