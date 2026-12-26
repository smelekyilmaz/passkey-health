const sessionsSection = document.querySelector('#sessions-section');
const sessionList = document.querySelector('#sessions');
const sessionFeedback = document.querySelector('#session-feedback');
const closeOthersButton = document.querySelector('#close-others');
let sessionsCsrf;
let sessionRevision = 0;
let leaving = false;

// Giriş sayfası yalnızca bu tarayıcıda daha önce oturum açılmışsa bitiş nedenini açıklar.
async function leaveAccount(response) {
  if (leaving) return;
  leaving = true;
  const body = await response.clone().json().catch(() => null);
  const wasSignedIn = localStorage.getItem('signed-in');
  localStorage.removeItem('signed-in');
  const reason = body?.error?.code === 'SESSION_CLOSED' ? 'kapatildi' : wasSignedIn ? 'sona-erdi' : '';
  const params = new URLSearchParams(choiceQuery(readChoice(location.search)));
  if (reason) params.set('durum', reason);
  location.replace('/login.html' + (params.size ? '?' + params : ''));
}

async function sessionApi(path = '', method = 'GET') {
  const response = await fetch('/api/auth/sessions' + path, {
    method, headers: method === 'GET' ? {} : { 'X-CSRF-Token': sessionsCsrf },
  });
  if (response.status === 401) leaveAccount(response);
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'İşlem tamamlanamadı. Sayfayı yenileyin.');
  return data;
}

function sessionRow(entry) {
  const row = document.createElement('li');
  const name = (entry.browser || 'Bilinmeyen tarayıcı') + ' · ' + (entry.os || 'Bilinmeyen sistem');
  const heading = element('h3', name);
  if (entry.current) heading.append(' ', element('span', 'Bu oturum', 'current-session'));
  const dates = document.createElement('dl');
  for (const [label, value] of [['Giriş zamanı', entry.startedAt], ['Son etkinlik', entry.lastActiveAt]]) {
    dates.append(element('dt', label), element('dd', dateLabel.format(value)));
  }
  row.append(heading, dates);
  if (!entry.current) {
    const button = element('button', 'Oturumu kapat', 'danger');
    button.type = 'button';
    button.setAttribute('aria-label', 'Oturumu kapat · ' + name + ' · giriş ' + dateLabel.format(entry.startedAt));
    button.onclick = () => changeSessions({
      title: 'Oturum kapatılsın mı?', action: 'Oturumu kapat',
      detail: name + ' oturumu hemen kapanır. O tarayıcıda yeniden giriş yapmak gerekir.',
    }, async () => {
      await sessionApi('/' + entry.id, 'DELETE');
      return 'Oturum kapatıldı.';
    });
    row.append(button);
  }
  return row;
}

async function showSessions() {
  const current = ++sessionRevision;
  loadSecurityCard();
  const { sessions } = await sessionApi();
  if (current !== sessionRevision) return;
  sessionList.replaceChildren(...sessions.map(sessionRow));
  closeOthersButton.hidden = sessions.length < 2;
}

async function changeSessions({ title, detail, action }, operation) {
  if (sessionsSection.inert || (operation && !await ask(title, detail, action, true))) return;
  sessionsSection.inert = true;
  sessionFeedback.className = '';
  sessionFeedback.textContent = operation ? 'İşlem sürüyor…' : 'Oturumlar yükleniyor…';
  let result = '';
  try {
    if (operation) result = await operation();
  } catch (error) {
    sessionFeedback.className = 'error';
    result = error.name === 'Error' ? error.message : 'İşlem doğrulanamadı. Listeyi kontrol edin.';
  }
  try {
    await showSessions();
    if (result && !sessionFeedback.className) showSuccess(sessionFeedback, result);
    else sessionFeedback.textContent = result;
  } catch {
    sessionFeedback.className = 'error';
    sessionFeedback.textContent = result + ' Oturumlar alınamadı. Yenile düğmesini kullanın.';
  } finally {
    sessionsSection.inert = false;
    if (operation) sessionFeedback.focus();
  }
}

closeOthersButton.onclick = () => changeSessions({
  title: 'Diğer oturumlar kapatılsın mı?', action: 'Diğer oturumları kapat',
  detail: 'Bu oturum açık kalır. Diğer tarayıcılarda yeniden giriş yapmak gerekir.',
}, async () => {
  const { closed } = await sessionApi('', 'DELETE');
  return closed ? closed + ' oturum kapatıldı.' : 'Kapatılacak başka oturum yok.';
});
document.querySelector('#reload-sessions').onclick = () => changeSessions({});

window.addEventListener('pagehide', () => {
  sessionRevision += 1;
  sessionList.replaceChildren();
  sessionFeedback.textContent = '';
});
