const clinic = document.querySelector('#clinic');
const booking = document.querySelector('#booking');
const visits = document.querySelector('#visits');
const notice = document.querySelector('#clinic-message');
const zone = 'Europe/Istanbul';
const dateLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short', timeZone: zone });
const timeLabel = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'short', timeZone: zone });
const dayLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeZone: zone });
const labels = {
  scheduled: 'Planlandı',
  completed: 'Tamamlandı',
  cancelled: 'İptal edildi',
  pending: 'Tamamlanmayı bekliyor',
};
const tabs = [...document.querySelectorAll('#visit-tabs [role=tab]')];
const statusField = document.querySelector('#status-field');
const statusFilter = document.querySelector('#status-filter');
let clinicRequests;
let selectedTab = 'upcoming';
let clinicLoaded = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function clearNotice() {
  if (clinic.inert || !clinicLoaded) return;
  notice.className = '';
  notice.textContent = '';
}

function sortVisits({ appointments, now }, isDoctor) {
  const lists = { waiting: [], today: [], later: [], past: [] };
  for (const item of appointments) {
    const waiting = item.status === 'scheduled' && item.startsAt <= now;
    const visit = { ...item, state: waiting ? 'pending' : item.status };
    if (visit.state === 'scheduled') {
      const isToday = dayLabel.format(item.startsAt) === dayLabel.format(now);
      lists[isDoctor && isToday ? 'today' : 'later'].push(visit);
    } else if (waiting && isDoctor) lists.waiting.push(visit);
    else lists.past.push(visit);
  }
  lists.past.sort((a, b) => b.startsAt - a.startsAt || b.id - a.id);
  return lists;
}

function showSummary({ appointments, now }, lists, isDoctor) {
  const completed = appointments.filter((item) => item.status === 'completed'
    && (!isDoctor || dayLabel.format(item.startsAt) === dayLabel.format(now)));
  const next = lists.later[0];
  const data = isDoctor ? [
    ['calendar', 'Bugün kalan', lists.today.length],
    ['clock', 'Sonraki günler', lists.later.length],
    ['check', 'Bugün tamamlanan', completed.length],
  ] : [
    ['calendar', 'Yaklaşan randevular', lists.later.length],
    ['clock', 'Sıradaki randevu', next ? timeLabel.format(next.startsAt) : 'Yok', next && dayLabel.format(next.startsAt)],
    ['check', 'Tamamlanan', completed.length],
  ];
  document.querySelector('#summary').replaceChildren(...data.map(([icon, title, value, detail]) => {
    const card = document.createElement('div');
    card.append(uiIcon(icon), element('p', title), element('strong', value));
    if (detail) card.append(element('small', detail));
    return card;
  }));
}

function visitRow(item, isDoctor, change) {
  const row = element('li', '', 'visit');
  const detail = document.createElement('div');
  const name = isDoctor ? item.patient : item.doctor;
  const time = element('time', dateLabel.format(item.startsAt));
  time.dateTime = new Date(item.startsAt).toISOString();
  detail.append(element('strong', name), element('p', item.specialty), time);
  const badge = element('div', '', 'date-badge');
  badge.append(element('strong', new Intl.DateTimeFormat('tr-TR', { day: '2-digit', timeZone: zone }).format(item.startsAt)),
    element('small', new Intl.DateTimeFormat('tr-TR', { month: 'short', timeZone: zone }).format(item.startsAt)));
  row.append(badge, detail, element('span', labels[item.state], item.state));
  if (item.state === (isDoctor ? 'pending' : 'scheduled')) {
    const button = element('button', isDoctor ? 'Tamamlandı olarak işaretle' : 'İptal et', isDoctor ? '' : 'danger');
    button.setAttribute('aria-label', button.textContent + ' · ' + name + ' · ' + time.textContent);
    button.onclick = () => change(item.id, name + ' · ' + time.textContent);
    row.append(button);
  }
  return row;
}

function emptyState(text, action) {
  const section = element('section', '', 'empty');
  section.append(uiIcon('calendar'), element('p', text));
  if (action) section.append(action);
  return section;
}

function showVisits(lists, isDoctor, change) {
  const upcoming = [...lists.waiting, ...lists.today, ...lists.later];
  const counts = { upcoming: upcoming.length, past: lists.past.length };
  for (const tab of tabs) {
    const name = tab.id.slice(4);
    const selected = name === selectedTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    tab.querySelector('span').textContent = counts[name];
  }
  visits.setAttribute('aria-labelledby', 'tab-' + selectedTab);
  statusField.hidden = selectedTab !== 'past' || !lists.past.length;

  function group(title, records) {
    const section = document.createElement('section');
    if (title) section.append(element('h2', title));
    const rows = document.createElement('ul');
    rows.append(...records.map((item) => visitRow(item, isDoctor, change)));
    section.append(rows);
    return section;
  }

  function bookingLink() {
    if (isDoctor) return;
    const link = element('a', 'Randevu al', 'button');
    link.href = '#randevu-al';
    return link;
  }

  if (selectedTab === 'upcoming') {
    const groups = isDoctor
      ? [['Tamamlanmayı bekleyenler', lists.waiting], ['Bugün', lists.today], ['Sonraki günler', lists.later]]
      : [['', lists.later]];
    visits.replaceChildren(...groups.filter(([, records]) => records.length).map(([title, records]) => group(title, records)));
    if (!upcoming.length) {
      visits.append(emptyState(isDoctor
        ? 'Yaklaşan randevunuz yok. Hastalar randevu aldığında burada görünür.'
        : 'Yaklaşan randevunuz yok. Doktorunuzu ve size uyan saati seçerek randevu alabilirsiniz.', bookingLink()));
    }
    return;
  }

  if (!lists.past.length) {
    visits.replaceChildren(emptyState('Geçmiş randevunuz yok. Tamamlanan ve iptal edilen randevular burada görünür.', bookingLink()));
    return;
  }
  const records = lists.past.filter((item) => !statusFilter.value || item.state === statusFilter.value);
  if (records.length) {
    visits.replaceChildren(group('', records));
    return;
  }
  const showAll = element('button', 'Tüm durumları göster', 'secondary');
  showAll.onclick = () => {
    statusFilter.value = '';
    showVisits(lists, isDoctor, change);
    statusFilter.focus();
  };
  visits.replaceChildren(emptyState('Bu durumda geçmiş randevu yok.', showAll));
}

function loadAppointments(role, csrfToken) {
  clinicRequests?.abort();
  clinicRequests = new AbortController();
  const { signal } = clinicRequests;
  const isDoctor = role === 'doctor';
  let lists;
  clinic.hidden = false;
  clinicLoaded = false;
  selectedTab = 'upcoming';
  document.querySelector('#appointments-title').textContent = isDoctor ? 'Randevular' : 'Randevularım';
  document.querySelector('#new-appointment').hidden = isDoctor;
  statusFilter.replaceChildren(new Option('Tümü', ''));
  for (const state of isDoctor ? ['completed', 'cancelled'] : ['completed', 'cancelled', 'pending']) {
    statusFilter.add(new Option(labels[state], state));
  }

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

  const wizard = isDoctor ? null : createBooking({
    api,
    signal,
    submit: (data) => refresh(async () => {
      await api('', 'POST', data);
      selectedTab = 'upcoming';
      wizard.reset();
      history.pushState(null, '', '#randevular');
      showPanel(false);
      return 'Randevu oluşturuldu.';
    }),
  });
  wizard?.reset();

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
      lists = sortVisits(data, isDoctor);
      showSummary(data, lists, isDoctor);
      showVisits(lists, isDoctor, change);
      await wizard?.load(data.appointments);
      if (result && !notice.classList.contains('error')) showSuccess(notice, result);
      else notice.textContent = result;
      clinicLoaded = true;
    } catch {
      if (!signal.aborted) {
        clinicLoaded = false;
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

  function selectTab(tab) {
    if (!lists) return;
    selectedTab = tab.id.slice(4);
    showVisits(lists, isDoctor, change);
    tab.focus();
  }
  for (const [index, tab] of tabs.entries()) {
    tab.onclick = () => selectTab(tab);
    tab.onkeydown = (event) => {
      const target = {
        ArrowRight: (index + 1) % tabs.length,
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      selectTab(tabs[target]);
    };
  }
  statusFilter.onchange = () => showVisits(lists, isDoctor, change);
  for (const button of document.querySelectorAll('.refresh')) button.onclick = () => refresh();
  refresh();
}

window.addEventListener('pagehide', () => {
  clinicRequests?.abort();
  clinic.hidden = true;
  clinic.inert = false;
  booking.hidden = true;
  visits.replaceChildren();
  document.querySelector('#summary').replaceChildren();
  clearBooking();
});
