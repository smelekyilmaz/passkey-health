const overviewStatus = document.querySelector('#overview-status');
const overviewBody = document.querySelector('#overview-body');
const overviewEmpty = document.querySelector('#overview-empty');
const overviewNow = document.querySelector('#overview-now');
const overviewToday = document.querySelector('#overview-today');
const monthTitle = document.querySelector('#month-title');
const monthBody = document.querySelector('#month-body');
const monthButtons = Object.fromEntries(['previous', 'current', 'next']
  .map((name) => [name, document.querySelector('#month-' + name)]));
const monthLabel = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const weekLabel = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' });

function moveMonth(month, count) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

function clearOverview() {
  for (const node of [overviewEmpty, overviewNow, overviewToday, monthBody]) node.replaceChildren();
  overviewBody.hidden = true;
  overviewStatus.textContent = '';
}

function overviewCard(icon, title, value, detail, open) {
  const card = element(open ? 'button' : 'div', '', 'overview-card');
  if (open) {
    card.type = 'button';
    card.onclick = open;
  }
  const text = document.createElement('span');
  text.append(element('span', title), element('strong', value), element('small', detail));
  card.append(uiIcon(icon), text);
  return card;
}

function monthTile(title, value, detail) {
  const tile = document.createElement('div');
  tile.append(element('dt', title), element('dd', value));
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
    monthTile('Tamamlanan', data.completed),
    monthTile('Planlanan', data.planned, data.waiting ? data.waiting + ' tanesi tamamlanmayı bekliyor' : ''),
    monthTile('İptal ve ret', data.cancelled + data.rejected, `${data.cancelled} iptal, ${data.rejected} ret`),
    monthTile('Gelmedi', data.noShow),
  );
  const fees = element('dl', '', 'month-tiles');
  fees.append(
    monthTile('Ödenen ücret', feeNumber.format(data.paidTotal) + ' TL'),
    monthTile('Ödenmeyi bekleyen', feeNumber.format(data.unpaidTotal) + ' TL'),
  );
  const note = 'Toplamlara yalnızca tamamlanan randevular girer. ' + (data.withoutFee
    ? `Ücreti belirtilmemiş ${data.withoutFee} randevu toplama katılmadı.`
    : 'Ücreti belirtilmemiş randevu yok.');
  monthBody.replaceChildren(counts, fees, element('p', note, 'month-note'), weekChart(data.weeks));
}

function createOverview({ api, signal, openDetail, showRequests }) {
  let month;
  let currentMonth;
  let revision = 0;

  function todayRow(item, now) {
    const state = visitState(item, now);
    const row = document.createElement('li');
    const open = document.createElement('button');
    open.type = 'button';
    open.append(element('strong', timeLabel.format(item.startsAt)), element('span', item.patient), element('small', labels[state], state));
    open.onclick = () => openDetail(item.id);
    row.append(open);
    return row;
  }

  function show({ now, hasAppointments, pending, next, today, month: monthData }) {
    overviewBody.hidden = !hasAppointments;
    overviewEmpty.replaceChildren(...hasAppointments ? []
      : [emptyState('Henüz randevunuz yok. Hastalar randevu aldığında günlük programınız ve aylık özetiniz burada görünür.')]);
    overviewNow.replaceChildren(
      overviewCard('alert', 'Onay bekleyen talep', pending, pending ? 'Talepleri göster' : 'Bekleyen talep yok', pending ? showRequests : null),
      next
        ? overviewCard('clock', 'Sıradaki randevu', dateLabel.format(next.startsAt), next.patient, () => openDetail(next.id))
        : overviewCard('clock', 'Sıradaki randevu', 'Yok', 'Planlanmış randevu yok', null),
    );
    overviewToday.replaceChildren(...today.map((item) => todayRow(item, now)));
    document.querySelector('#overview-today-empty').hidden = today.length > 0;
    monthButtons.current.disabled = monthData.month === currentMonth;
    showMonth(monthData);
  }

  async function load() {
    const current = ++revision;
    overviewStatus.className = '';
    overviewStatus.textContent = 'Özet yükleniyor…';
    try {
      const data = await api('/summary' + (month ? '?' + new URLSearchParams({ month }) : ''));
      if (current !== revision || signal.aborted) return;
      month = data.month.month;
      currentMonth = data.currentMonth;
      show(data);
      overviewStatus.textContent = '';
    } catch {
      if (current !== revision || signal.aborted) return;
      clearOverview();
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
  return { load };
}
