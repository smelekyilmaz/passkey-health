const clinic = document.querySelector('#clinic');
const booking = document.querySelector('#booking');
const visits = document.querySelector('#visits');
const notice = document.querySelector('#clinic-message');
const zone = 'Europe/Istanbul';
const dateLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short', timeZone: zone });
const timeLabel = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'short', timeZone: zone });
const dayLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeZone: zone });
const labels = {
  pending: 'Onay bekliyor',
  scheduled: 'Planlandı',
  waiting: 'Tamamlanmayı bekliyor',
  completed: 'Tamamlandı',
  cancelled: 'İptal edildi',
  rejected: 'Reddedildi',
  expired: 'Süresi doldu',
  no_show: 'Gelmedi',
};
const stateIcons = {
  pending: 'hourglass',
  scheduled: 'calendar',
  waiting: 'hourglass',
  completed: 'check',
  cancelled: 'close',
  rejected: 'close',
  expired: 'clock',
  no_show: 'absent',
};
const visitTypes = { first: 'İlk muayene', control: 'Kontrol' };
const tabs = [...document.querySelectorAll('#visit-tabs [role=tab]')];
const statusField = document.querySelector('#status-field');
const statusFilter = document.querySelector('#status-filter');
let clinicRequests;
let selectedTab = 'upcoming';
let clinicLoaded = false;
// Bildirimden randevu ayrıntısı açar, oturumdaki role göre loadAppointments içinde kurulur.
let openVisit;
// Hastada, seçilen doktorun gün ve saat adımını açar.
let openBooking;

// Durum renk, ikon ve metinle birlikte gösterilir.
function stateBadge(state, tag = 'span') {
  const badge = element(tag, '', 'state ' + state);
  badge.append(uiIcon(stateIcons[state]), labels[state]);
  return badge;
}

function clearNotice() {
  if (clinic.inert || !clinicLoaded) return;
  notice.className = '';
  notice.textContent = '';
}

function visitState({ status, startsAt }, now) {
  if (startsAt > now) return status;
  return { pending: 'expired', scheduled: 'waiting' }[status] || status;
}

function sortVisits({ appointments, now }, isDoctor) {
  const lists = { requests: [], waiting: [], today: [], later: [], past: [] };
  for (const item of appointments) {
    const visit = { ...item, state: visitState(item, now) };
    if (visit.state === 'pending') lists.requests.push(visit);
    else if (visit.state === 'scheduled') {
      const isToday = dayLabel.format(item.startsAt) === dayLabel.format(now);
      lists[isDoctor && isToday ? 'today' : 'later'].push(visit);
    } else if (visit.state === 'waiting' && isDoctor) lists.waiting.push(visit);
    else lists.past.push(visit);
  }
  lists.past.sort((a, b) => b.startsAt - a.startsAt || b.id - a.id);
  return lists;
}

function showSummary({ appointments, now }, lists, isDoctor) {
  const completed = appointments.filter((item) => item.status === 'completed'
    && dayLabel.format(item.startsAt) === dayLabel.format(now));
  const next = lists.later[0];
  const data = isDoctor ? [
    ['calendar', 'blue', 'Bugün kalan', lists.today.length],
    ['clock', 'violet', 'Sonraki günler', lists.later.length],
    ['check', 'green', 'Bugün tamamlanan', completed.length],
  ] : [
    ['calendar', 'blue', 'Planlanan randevular', lists.later.length],
    ['clock', 'teal', 'Sıradaki randevu', next ? timeLabel.format(next.startsAt) : 'Yok', next && dayLabel.format(next.startsAt)],
    ['hourglass', 'orange', 'Onay bekleyen', lists.requests.length],
  ];
  document.querySelector('#summary').replaceChildren(...data.map(([icon, tone, title, value, detail]) => {
    const card = document.createElement('div');
    card.append(toneIcon(icon, tone), element('p', title), element('strong', value));
    if (detail) card.append(element('small', detail));
    return card;
  }));
}

function visitNotes(item, isDoctor) {
  const notes = ['Muayene türü: ' + (visitTypes[item.visitType] ?? 'Belirtilmedi')];
  if (item.previousStartsAt) {
    notes.push('Saat değişti. Eski: ' + dateLabel.format(item.previousStartsAt)
      + ' · Yeni: ' + dateLabel.format(item.startsAt));
  }
  if (item.state === 'cancelled' && item.closedBy) {
    const own = item.closedBy === (isDoctor ? 'doctor' : 'patient');
    notes.push(own ? 'Siz iptal ettiniz.' : item.closedBy === 'doctor' ? 'Doktor iptal etti.' : 'Hasta iptal etti.');
  }
  if (item.visitReason) notes.push('Randevu nedeni: ' + item.visitReason);
  if (item.reason) notes.push((item.state === 'rejected' ? 'Ret nedeni: ' : 'İptal nedeni: ') + item.reason);
  if (item.state === 'expired') notes.push('Talep, saati gelmeden onaylanmadı.');
  return notes.map((note) => element('p', note, 'visit-note'));
}

const repeatVisit = ['repeat', 'Tekrar randevu al', 'secondary'];
const visitActions = {
  doctor: {
    pending: [['approve', 'Onayla'], ['reject', 'Reddet', 'danger']],
    scheduled: [['reschedule', 'Saati değiştir', 'secondary'], ['cancel', 'İptal et', 'danger']],
    waiting: [['complete', 'Tamamlandı olarak işaretle'], ['no-show', 'Gelmedi', 'secondary']],
  },
  patient: {
    pending: [['reschedule', 'Saati değiştir', 'secondary'], ['withdraw', 'Talebi geri çek', 'danger']],
    scheduled: [['reschedule', 'Saati değiştir', 'secondary'], ['cancel', 'İptal et', 'danger']],
    completed: [['rate', 'Puan ver', 'secondary'], repeatVisit],
    waiting: [repeatVisit],
    cancelled: [repeatVisit],
    rejected: [repeatVisit],
    expired: [repeatVisit],
    no_show: [repeatVisit],
  },
};

function visitRow(item, isDoctor, { change, openDetail }) {
  const row = element('li', '', 'visit');
  row.onclick = (event) => {
    if (!event.target.closest('button') && !getSelection().toString()) openDetail(item.id);
  };
  const detail = document.createElement('div');
  const name = isDoctor ? item.patient : item.doctor;
  const time = element('time', dateLabel.format(item.startsAt));
  time.dateTime = new Date(item.startsAt).toISOString();
  const open = element('button', name, 'visit-open');
  open.type = 'button';
  open.setAttribute('aria-label', name + ' · ' + time.textContent + ' · ayrıntılar');
  open.onclick = () => openDetail(item.id);
  detail.append(open, element('p', item.specialty), time, ...visitNotes(item, isDoctor));
  row.append(dateBadge(item.startsAt), detail, stateBadge(item.state));
  const actions = visitActions[isDoctor ? 'doctor' : 'patient'][item.state] || [];
  if (actions.length) {
    const group = element('div', '', 'visit-actions');
    for (const [action, text, className] of actions) {
      const button = element('button', text, className);
      button.setAttribute('aria-label', text + ' · ' + name + ' · ' + time.textContent);
      button.onclick = () => change(item, action, name + ' · ' + time.textContent);
      group.append(button);
    }
    row.append(group);
  }
  return row;
}

function emptyState(text, action, art = 'calendar') {
  const section = element('section', '', 'empty');
  section.append(emptyArt(art), element('p', text));
  if (action) section.append(action);
  return section;
}

function showVisits(lists, isDoctor, handlers) {
  const upcoming = [...lists.requests, ...lists.waiting, ...lists.today, ...lists.later]
    .sort((a, b) => a.startsAt - b.startsAt);
  const counts = { upcoming: upcoming.length, past: lists.past.length };
  for (const tab of tabs) {
    const name = tab.id.slice(4);
    const selected = name === selectedTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    tab.querySelector('span').textContent = counts[name];
  }
  visits.setAttribute('aria-labelledby', 'tab-' + selectedTab);
  statusField.hidden = !counts[selectedTab];

  function group(title, records) {
    const section = document.createElement('section');
    if (title) section.append(element('h2', title + ' (' + records.length + ')'));
    if (!records.length) section.append(element('p', 'Onay bekleyen talep yok.'));
    const rows = document.createElement('ul');
    rows.append(...records.map((item) => visitRow(item, isDoctor, handlers)));
    section.append(rows);
    return section;
  }

  function bookingLink() {
    if (isDoctor) return;
    const link = element('a', 'Randevu al', 'button');
    link.href = '#randevu-al';
    return link;
  }

  const matches = (item) => !statusFilter.value || item.state === statusFilter.value;
  const showAll = element('button', 'Tüm durumları göster', 'secondary');
  showAll.onclick = () => {
    statusFilter.value = '';
    showVisits(lists, isDoctor, handlers);
    statusFilter.focus();
  };

  if (selectedTab === 'upcoming') {
    if (upcoming.length && !upcoming.some(matches)) {
      visits.replaceChildren(emptyState('Bu durumda yaklaşan randevu yok.', showAll, 'search'));
      return;
    }
    const groups = isDoctor
      ? [['Onay bekleyenler', lists.requests], ['Tamamlanmayı bekleyenler', lists.waiting],
        ['Bugün', lists.today], ['Sonraki günler', lists.later]]
      : [['', upcoming]];
    const shown = groups.map(([title, records]) => [title, records.filter(matches)]);
    // Doktor için onay bölümü boşken de görünür.
    visits.replaceChildren(...shown.filter(([, records], index) => records.length || (isDoctor && !index && !statusFilter.value))
      .map(([title, records]) => group(title, records)));
    if (!upcoming.length) {
      visits.append(emptyState(isDoctor
        ? 'Yaklaşan randevunuz yok. Hastalar randevu aldığında burada görünür.'
        : 'Yaklaşan randevunuz yok. Doktorunuzu ve size uyan saati seçerek randevu alabilirsiniz.', bookingLink()));
    }
    return;
  }

  if (!lists.past.length) {
    visits.replaceChildren(emptyState('Geçmiş randevunuz yok. Tamamlanan, iptal edilen, reddedilen ve gelinmeyen randevular burada görünür.', bookingLink()));
    return;
  }
  const records = lists.past.filter(matches);
  if (records.length) {
    visits.replaceChildren(group('', records));
    return;
  }
  visits.replaceChildren(emptyState('Bu durumda geçmiş randevu yok.', showAll, 'search'));
}

function loadAppointments(role, csrfToken, choice) {
  clinicRequests?.abort();
  clinicRequests = new AbortController();
  const { signal } = clinicRequests;
  const isDoctor = role === 'doctor';
  let lists;
  const handlers = { change, openDetail };
  clinic.hidden = false;
  clinicLoaded = false;
  const waitingRows = element('div', '', 'skeleton');
  waitingRows.setAttribute('aria-hidden', 'true');
  waitingRows.append(...Array.from({ length: 3 }, () => document.createElement('i')));
  visits.replaceChildren(waitingRows);
  document.querySelector('#appointments-title').textContent = isDoctor ? 'Randevular' : 'Randevularım';
  document.querySelector('#new-appointment').hidden = isDoctor;

  // Durum süzgeci sekmeye göre değişir, sekme değişince baştan başlar.
  function setTab(name, status = '') {
    selectedTab = name;
    const states = name === 'upcoming'
      ? ['pending', 'scheduled', ...isDoctor ? ['waiting'] : []]
      : ['completed', 'no_show', 'cancelled', 'rejected', 'expired', ...isDoctor ? [] : ['waiting']];
    statusFilter.replaceChildren(new Option('Tümü', ''), ...states.map((state) => new Option(labels[state], state)));
    statusFilter.value = status;
  }
  setTab('upcoming');

  async function api(path, method = 'GET', body, base = '/api/appointments') {
    const write = method !== 'GET';
    const response = await fetch(base + path, {
      signal, method,
      headers: write ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken } : {},
      body: write ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) leaveAccount(response);
    if (response.status === 204) return;
    if (response.ok && response.headers.get('content-type').startsWith('text/calendar')) return response.blob();
    const data = await response.json();
    if (!response.ok) {
      throw Object.assign(new Error(data.message || 'İstek reddedildi. Sayfayı yenileyin.'), { code: data.code });
    }
    return data;
  }

  const doctorApi = (path, method, body) => api(path, method, body, '/api/doctor');

  const patientApi = (path, method, body) => api(path, method, body, '/api/patient');

  const wizard = isDoctor ? null : createBooking({
    api,
    patientApi,
    signal,
    submit: (data) => refresh(async () => {
      const { status } = await api('', 'POST', data).catch((error) => {
        if (error.code === 'FEE_CHANGED') wizard.keepSlot();
        throw error;
      });
      setTab('upcoming');
      wizard.reset();
      history.pushState(null, '', '#randevular');
      showPanel(false);
      return status === 'pending'
        ? 'Randevu talebiniz gönderildi. Doktorun onayı bekleniyor.'
        : 'Randevunuz onaylandı.';
    }),
  });
  wizard?.reset();
  const calendar = isDoctor ? createCalendar({ api, signal, refresh, openDetail }) : null;
  const overview = isDoctor ? createOverview({ api: doctorApi, signal, openDetail, openList }) : createHome({ api: patientApi, signal, openDetail, openList });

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
      showVisits(lists, isDoctor, handlers);
      await wizard?.load(data.appointments);
      await Promise.all([calendar?.load(data), overview?.load(data, lists)]);
      if (result && !notice.classList.contains('error')) showSuccess(notice, result);
      else notice.textContent = result;
      clinicLoaded = true;
    } catch {
      if (!signal.aborted) {
        clinicLoaded = false;
        notice.className = 'error';
        waitingRows.remove();
        notice.textContent = result + ' Veriler güncellenemedi. Yenile düğmesini kullanın.';
      }
    } finally {
      if (!signal.aborted) {
        clinic.inert = false;
        if (operation) notice.focus();
        // Ana sayfadaki seçim, doktorlar ilk kez yüklenince uygulanır.
        if (choice && clinicLoaded) {
          wizard.choose(choice);
          choice = null;
        }
      }
    }
  }

  const dialogs = {
    reject: { title: 'Talep reddedilsin mi?', action: 'Talebi reddet', danger: true, withReason: true },
    complete: { title: 'Randevu tamamlandı mı?', action: 'Tamamlandı' },
    'no-show': { title: 'Hasta gelmedi mi?', action: 'Gelmedi olarak işaretle', danger: true, warning: 'Bu işaret geri alınamaz. Randevu ücret toplamına girmez ve puanlanamaz.' },
    withdraw: { title: 'Talep geri çekilsin mi?', action: 'Talebi geri çek', danger: true },
    cancel: { title: 'Randevu iptal edilsin mi?', action: 'Randevuyu iptal et', danger: true, withReason: isDoctor },
    reschedule: { title: 'Randevunun saatini değiştir', action: 'Saati değiştir' },
  };
  const results = {
    approve: 'Talep onaylandı.',
    reject: 'Talep reddedildi.',
    complete: 'Randevu tamamlandı.',
    'no-show': 'Randevu gelmedi olarak işaretlendi.',
    withdraw: 'Talep geri çekildi.',
    cancel: 'Randevu iptal edildi.',
    reschedule: 'Randevunun saati değiştirildi.',
    pay: 'Randevu ödendi olarak işaretlendi.',
    unpay: 'Ödendi işareti geri alındı.',
  };

  async function change(item, action, description) {
    if (action === 'rate') return openDetail(item.id);
    if (action === 'repeat') return openBooking(item.doctorId);
    const path = '/' + item.id;
    const needsApproval = !isDoctor && action === 'reschedule' && Boolean(item.needsApproval);
    let answer = {};
    if (dialogs[action]) {
      answer = await askVisit({
        ...dialogs[action],
        detail: description,
        ...needsApproval && { warning: 'Doktorunuz talepleri kendisi onaylıyor. Saati değiştirirseniz randevunuz yeniden "Onay bekliyor" olur ve şu anki saatiniz boşalır. Yeni saat reddedilirse eski saat geri gelmez.' },
        move: action === 'reschedule' && {
          from: item.startsAt,
          load: (value) => api(path + '/availability?' + new URLSearchParams({ date: value })),
        },
      });
      if (!answer || signal.aborted) return;
    }
    refresh(async () => {
      const body = { from: item.startsAt };
      if (dialogs[action]?.withReason) body.reason = answer.reason;
      if (action === 'reschedule') body.startsAt = answer.startsAt;
      await api(path + '/' + action, 'PATCH', body);
      return needsApproval ? 'Saat değiştirildi. Doktorun onayı bekleniyor.' : results[action];
    });
  }

  function showError(error) {
    if (signal.aborted) return;
    notice.className = 'error';
    notice.textContent = error.name === 'Error' ? error.message : 'Bilgi alınamadı. Yeniden deneyin.';
    notice.focus();
  }

  async function addToCalendar(id) {
    try {
      saveFile(await api('/' + id + '/calendar.ics'), 'randevu.ics');
    } catch (error) {
      showError(error);
    }
  }

  async function openDetail(id) {
    if (clinic.inert || slotDialog.open) return;
    try {
      const item = await loadDetail(id);
      if (signal.aborted || clinic.inert || slotDialog.open) return;
      showDetail(item);
    } catch (error) {
      showError(error);
    }
  }

  // Doktor notu ve önceki randevular yalnızca doktora, puan yalnızca hastaya açık ayrı uçtan gelir.
  async function loadDetail(id) {
    const [item, view] = await Promise.all([api('/' + id), (isDoctor ? doctorApi : patientApi)('/visits/' + id)]);
    return isDoctor ? { ...item, doctorView: view } : { ...item, ...view };
  }

  function showDetail(item) {
    showVisitDetail({ ...item, state: visitState(item, item.now) }, {
      isDoctor, change, addToCalendar, saveNote: (note) => doctorApi('/visits/' + item.id + '/note', 'PATCH', { note }),
      saveRating: (score) => patientApi('/visits/' + item.id + '/rating', 'PUT', { score }),
    });
  }

  function openList(tab, status) {
    if (clinic.inert) return;
    setTab(tab, status);
    showVisits(lists, isDoctor, handlers);
    history.pushState(null, '', '#randevular');
    showPanel(true);
  }

  // Bildirim, listenin son yenilenmesinden yeni olabilir. Önce arkadaki liste güncellenir.
  openVisit = async (id, closePanel) => {
    if (clinic.inert) throw new Error('Randevular yükleniyor. Birazdan yeniden deneyin.');
    const item = await loadDetail(id);
    if (!document.querySelector('#settings-view').hidden) {
      history.pushState(null, '', '#randevular');
      showPanel(false);
    }
    wizard?.keepSlot();
    await refresh();
    if (signal.aborted) return;
    closePanel();
    showDetail(item);
  };

  openBooking = (doctorId, date) => {
    if (clinic.inert || !clinicLoaded) throw new Error('Randevular yükleniyor. Birazdan yeniden deneyin.');
    history.pushState(null, '', '#randevu-al');
    showPanel(false);
    wizard.openDoctor(doctorId, date);
  };

  function selectTab(tab) {
    if (!lists) return;
    setTab(tab.id.slice(4));
    showVisits(lists, isDoctor, handlers);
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
  statusFilter.onchange = () => showVisits(lists, isDoctor, handlers);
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
  clearCalendar();
  clearOverview();
  clearHome();
});
