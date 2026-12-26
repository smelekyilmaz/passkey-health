const overviewStatus = document.querySelector('#overview-status');
const overviewBody = document.querySelector('#overview-body');
const overviewEmpty = document.querySelector('#overview-empty');
const overviewStats = document.querySelector('#overview-stats');
const overviewNext = document.querySelector('#overview-next');
const overviewRequests = document.querySelector('#overview-requests');
const overviewCalendar = document.querySelector('#overview-calendar');
const overviewToday = document.querySelector('#overview-today');
const monthTitle = document.querySelector('#month-title');
const monthBody = document.querySelector('#month-body');
const monthButtons = Object.fromEntries(['previous', 'current', 'next']
  .map((name) => [name, document.querySelector('#month-' + name)]));
const monthLabel = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const welcomeDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: zone });
const welcomeDay = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: zone });
const shortDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: zone });
const weekLabel = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' });

function moveMonth(month, count) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

function clearOverview() {
  for (const node of [overviewEmpty, overviewStats, overviewNext, overviewRequests, overviewToday, overviewCalendar, monthBody]) node.replaceChildren();
  for (const id of ['#overview-status', '#overview-date', '#overview-line']) document.querySelector(id).textContent = '';
  overviewBody.hidden = true;
}

function showWelcome(view, now, line) {
  document.querySelector(`#${view}-date`).textContent = welcomeDate.format(now) + ', ' + welcomeDay.format(now);
  document.querySelector(`#${view}-line`).textContent = line;
}

function statCard(icon, tone, title, value, open, detail) {
  const card = element(open ? 'button' : 'div', '', open ? 'stat-card lift' : 'stat-card');
  if (open) {
    card.type = 'button';
    card.onclick = open;
  }
  const text = document.createElement('span');
  text.append(element('strong', value), element('span', title));
  if (detail) text.append(element('small', detail));
  card.append(toneIcon(icon, tone), text);
  return card;
}

// Sıfır tek başına bırakılmaz, altında durumu anlatan doğal bir metin yazılır.
function visitStats({ upcoming, pending, completed }, openList, isDoctor) {
  return [
    statCard('calendar', 'sky', upcoming ? 'Yaklaşan randevu' : 'Yaklaşan randevunuz yok', upcoming, () => openList('upcoming', 'scheduled')),
    statCard('hourglass', 'mist', pending ? 'Onay bekleyen' : isDoctor ? 'Onay bekleyen talep yok' : 'Onay bekleyen talebiniz yok', pending, () => openList('upcoming', 'pending')),
    statCard('check', 'teal', completed ? 'Tamamlanan randevu' : 'Tamamlanmış randevu yok', completed, () => openList('past', 'completed')),
  ];
}

// Tarih ve saat, bütün listelerde ikonlarıyla alt alta yazılır.
function visitTime(startsAt) {
  const time = element('time', '', 'when');
  time.dateTime = new Date(startsAt).toISOString();
  time.append(iconText('calendar', shortDay.format(startsAt)), iconText('clock', timeLabel.format(startsAt)));
  return time;
}

function visitPerson(item, isDoctor) {
  return isDoctor ? personAvatar(item.patient) : avatar(item.doctor, item.specialty);
}

function visitTopic(item, isDoctor) {
  return isDoctor ? visitTypes[item.visitType] ?? 'Muayene türü belirtilmedi' : item.specialty;
}

// Özet ekranlarındaki tek satırlık randevu, tıklanınca ayrıntı açılır.
function visitLine(item, { isDoctor, openDetail }) {
  const row = document.createElement('li');
  const open = element('button', '', 'visit-line');
  open.type = 'button';
  const text = document.createElement('span');
  text.append(element('strong', isDoctor ? item.patient : item.doctor), element('small', visitTopic(item, isDoctor)));
  open.append(visitPerson(item, isDoctor), text, visitTime(item.startsAt), stateBadge(item.state));
  open.onclick = () => openDetail(item.id);
  row.append(open);
  return row;
}

function showLines(node, records, options, emptyText) {
  if (!records.length) {
    node.replaceChildren(element('p', emptyText));
    return;
  }
  const rows = element('ul', '', 'visit-lines');
  rows.append(...records.map((item) => visitLine(item, options)));
  node.replaceChildren(rows);
}

function showNext(card, node, item, options) {
  card.hidden = !item;
  showLines(node, item ? [item] : [], options, '');
}

function monthTile(title, value, detail, icon, tone) {
  const tile = document.createElement('div');
  const term = element('dt', icon ? '' : title);
  if (icon) term.append(toneIcon(icon, tone), title);
  tile.append(term, element('dd', value));
  if (detail) tile.append(element('dd', detail, 'tile-detail'));
  return tile;
}

// Çubuklar tablonun içindedir, aynı sayılar tablo olarak da okunur.
function weekChart(weeks) {
  const table = element('table', '', 'week-chart');
  const caption = element('caption', 'Haftalara göre randevu sayısı');
  caption.append(element('small', 'Tamamlanan ve planlanan randevular'));
  const head = document.createElement('thead');
  const headings = document.createElement('tr');
  for (const text of ['Hafta', 'Randevu']) {
    const heading = element('th', text);
    heading.scope = 'col';
    headings.append(heading);
  }
  head.append(headings);
  const body = document.createElement('tbody');
  const most = Math.max(...weeks.map((week) => week.count), 1);
  for (const { from, to, count } of weeks) {
    const row = document.createElement('tr');
    const first = Number(from.slice(8));
    const label = element('th', (from === to ? '' : first + '–') + weekLabel.format(Date.parse(to)));
    label.scope = 'row';
    const cell = document.createElement('td');
    const track = document.createElement('div');
    if (count) {
      const bar = element('span', '', 'week-bar');
      bar.style.setProperty('--share', count / most);
      track.append(bar);
    }
    track.append(element('strong', count));
    cell.append(track);
    row.append(label, cell);
    body.append(row);
  }
  table.append(caption, head, body);
  return table;
}

function showMonth(data) {
  monthTitle.textContent = monthLabel.format(Date.parse(data.month + '-01'));
  if (!data.completed && !data.planned && !data.cancelled && !data.rejected && !data.noShow) {
    monthBody.replaceChildren(emptyState('Bu ayda tamamlanan, planlanan, iptal, ret veya gelmedi kaydı yok.'));
    return;
  }
  const counts = element('dl', '', 'month-tiles');
  counts.append(
    monthTile('Tamamlanan', data.completed, '', 'check', 'green'),
    monthTile('Planlanan', data.planned, data.waiting ? data.waiting + ' tanesi tamamlanmayı bekliyor' : '', 'calendar', 'blue'),
    monthTile('İptal ve ret', data.cancelled + data.rejected, `${data.cancelled} iptal, ${data.rejected} ret`, 'close', 'rose'),
    monthTile('Gelmedi', data.noShow, '', 'absent', 'slate'),
  );
  const fees = element('dl', '', 'month-tiles');
  fees.append(
    monthTile('Ödenen ücret', feeNumber.format(data.paidTotal) + ' TL', '', 'wallet', 'teal'),
    monthTile('Ödenmeyi bekleyen', feeNumber.format(data.unpaidTotal) + ' TL', '', 'hourglass', 'amber'),
  );
  const note = 'Toplamlara yalnızca tamamlanan randevular girer. ' + (data.withoutFee
    ? `Ücreti belirtilmemiş ${data.withoutFee} randevu toplama katılmadı.`
    : 'Ücreti belirtilmemiş randevu yok.');
  monthBody.replaceChildren(counts, fees, element('p', note, 'month-note'), weekChart(data.weeks));
}

function createOverview({ api, signal, openDetail, openList }) {
  let month;
  let currentMonth;
  let revision = 0;
  let clinicData;
  let clinicLists;
  const options = { isDoctor: true, openDetail };
  const calendar = createMiniCalendar(overviewCalendar, options);

  function show({ now, hasAppointments, today, month: monthData }) {
    const { requests, waiting, today: remaining, later, past } = clinicLists;
    const line = requests.length ? `${requests.length} randevu talebi onayınızı bekliyor.`
      : waiting.length ? `${waiting.length} randevu tamamlanmayı bekliyor.`
        : remaining.length ? `Bugün ${remaining.length} randevunuz kaldı.` : 'Bugün için bekleyen işiniz yok.';
    showWelcome('overview', now, line);
    overviewBody.hidden = !hasAppointments;
    overviewEmpty.replaceChildren(...hasAppointments ? []
      : [emptyState('Henüz randevunuz yok. Hastalar randevu aldığında günlük programınız ve aylık özetiniz burada görünür.')]);
    overviewStats.replaceChildren(...visitStats({
      upcoming: remaining.length + later.length,
      pending: requests.length,
      completed: past.filter((item) => item.state === 'completed').length,
    }, openList, true));
    showNext(document.querySelector('#overview-next-card'), overviewNext, remaining[0] ?? later[0], options);
    const details = new Map(clinicData.appointments.map((item) => [item.id, item]));
    overviewToday.replaceChildren(...today.map((item) => visitLine({ ...details.get(item.id), ...item, state: visitState(item, now) }, options)));
    document.querySelector('#overview-today-empty').hidden = today.length > 0;
    showLines(overviewRequests, requests.slice(0, 3), options, 'Onay bekleyen talep yok.');
    calendar.load(clinicData);
    monthButtons.current.disabled = monthData.month === currentMonth;
    showMonth(monthData);
  }

  document.querySelector('#overview-all').onclick = () => openList('upcoming');
  document.querySelector('#overview-all-requests').onclick = () => openList('upcoming', 'pending');

  async function load() {
    const current = ++revision;
    overviewStatus.className = overviewBody.hidden && !overviewEmpty.children.length ? 'loading' : '';
    overviewStatus.textContent = 'Özet yükleniyor…';
    try {
      const data = await api('/summary' + (month ? '?' + new URLSearchParams({ month }) : ''));
      if (current !== revision || signal.aborted) return;
      month = data.month.month;
      currentMonth = data.currentMonth;
      show(data);
      overviewStatus.className = '';
      overviewStatus.textContent = '';
    } catch {
      if (current !== revision || signal.aborted) return;
      overviewBody.hidden = true;
      overviewStatus.className = 'error';
      overviewStatus.textContent = 'Özet alınamadı. Yenile düğmesini kullanın.';
    }
  }

  function go(target) {
    month = target;
    load();
  }

  monthButtons.previous.onclick = () => go(moveMonth(month, -1));
  monthButtons.next.onclick = () => go(moveMonth(month, 1));
  monthButtons.current.onclick = () => {
    monthTitle.focus();
    go(currentMonth);
  };
  return {
    load(data, lists) {
      clinicData = data;
      clinicLists = lists;
      return load();
    },
  };
}
