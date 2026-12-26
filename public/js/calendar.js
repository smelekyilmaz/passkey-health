const calendarView = document.querySelector('#calendar-view');
const calendarTable = document.querySelector('#calendar-table');
const calendarTitle = document.querySelector('#calendar-range');
const calendarStatus = document.querySelector('#calendar-status');
const calendarModes = [...document.querySelectorAll('#calendar-modes button')];
const slotDialog = document.querySelector('#slot-dialog');
const slotFields = document.querySelector('#slot-fields');
const slotHistory = document.querySelector('#slot-history');
const slotActions = document.querySelector('#slot-actions');
// Kaydedilmemiş not varken pencerenin ilk kapatma denemesini durdurur.
let slotLeave = () => true;
const smallScreen = window.matchMedia('(max-width: 880px)');
const columnDay = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const rangeDay = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'UTC' });

function moveDate(date, count) {
  return new Date(Date.parse(date) + count * dayMs).toISOString().slice(0, 10);
}

function clearCalendar() {
  slotDialog.close();
  for (const node of [calendarTable, slotFields, slotHistory, slotActions]) node.replaceChildren();
  calendarTitle.textContent = '';
  calendarStatus.textContent = '';
}

slotDialog.oncancel = (event) => {
  if (event.target === slotDialog && !slotLeave()) event.preventDefault();
};
slotDialog.querySelector('form').onsubmit = (event) => {
  if (!slotLeave()) event.preventDefault();
};

function detailValue(value) {
  const detail = element('dd', '');
  detail.append(value);
  return detail;
}

function openSlotDialog({ title, detail, fields = [], history = [], actions, back = 'Vazgeç', mayLeave = () => true }) {
  slotLeave = mayLeave;
  document.querySelector('#slot-title').textContent = title;
  document.querySelector('#slot-detail').textContent = detail;
  slotFields.replaceChildren(...fields.flatMap(([label, value]) => [element('dt', label), detailValue(value)]));
  slotHistory.replaceChildren(...history);
  slotActions.replaceChildren(...actions.map(([text, className, run]) => {
    const button = element('button', text, className);
    button.type = 'button';
    button.onclick = () => {
      if (!slotLeave()) return;
      slotDialog.close();
      run();
    };
    return button;
  }));
  document.querySelector('#slot-back').textContent = back;
  slotDialog.showModal();
}

function createCalendar({ api, signal, refresh, openDetail }) {
  let selectedMode = 'week';
  let day = '';
  let now = 0;
  let visitsByTime = new Map();
  let revision = 0;

  document.querySelector('#calendar-legend').replaceChildren(
    ...['pending', 'scheduled', 'completed', 'no_show'].map((state) => {
      const item = document.createElement('li');
      item.append(stateBadge(state));
      return item;
    }),
  );

  const mode = () => (smallScreen.matches ? 'day' : selectedMode);

  function setTimes(action, target, result) {
    refresh(async () => {
      await api('/calendar/' + action, 'PATCH', target);
      return result;
    });
  }

  function askTimes(action, target, label) {
    const whole = Boolean(target.date);
    const closing = action === 'close';
    const name = whole ? 'Gün' : 'Saat';
    openSlotDialog({
      title: `${name} ${closing ? 'kapatılsın' : 'açılsın'} mı?`,
      detail: label + (closing
        ? ` · Hastalar bu ${whole ? 'günün kalan saatlerini' : 'saati'} seçemez.`
        : ` · Hastalar bu ${whole ? 'günün kalan saatlerini' : 'saati'} yeniden seçebilir.`),
      actions: [[`${whole ? 'Günü' : 'Saati'} ${closing ? 'kapat' : 'aç'}`, closing ? 'danger' : '',
        () => setTimes(action, target, `${name} ${closing ? 'kapatıldı' : 'yeniden açıldı'}.`)]],
    });
  }

  function slotCell(time, closure, closedSlots, lunch) {
    const cell = document.createElement('td');
    const visit = visitsByTime.get(time);
    const label = dateLabel.format(time);
    let parts;
    let className;
    let open;
    if (visit) {
      parts = [element('strong', visit.patient), ' ', stateBadge(visit.state, 'small')];
      className = visit.state;
      open = () => openDetail(visit.id);
    } else if (lunch && !closure) {
      parts = ['Öğle arası'];
      className = 'closed';
    } else if (closure || closedSlots.has(time)) {
      parts = ['Kapalı'];
      className = 'closed';
      if (!closure && time > now) open = () => askTimes('open', { startsAt: time }, label);
    } else if (time > now) {
      parts = ['Boş'];
      className = 'free';
      open = () => askTimes('close', { startsAt: time }, label);
    } else {
      parts = ['Geçti'];
      className = 'passed';
    }
    const entry = element(open ? 'button' : 'span', '', 'calendar-slot ' + className);
    entry.append(...parts);
    if (open) {
      entry.type = 'button';
      entry.setAttribute('aria-label', entry.textContent + ' · ' + label);
      entry.onclick = open;
    }
    cell.append(entry);
    return cell;
  }

  function dayHeading({ date, closed, allSlots, lunchSlots, closedSlots }, today) {
    const heading = element('th', '', date === today ? 'today' : '');
    heading.scope = 'col';
    heading.append(element('span', columnDay.format(Date.parse(date)) + (date === today ? ' · Bugün' : '')));
    const left = allSlots.filter((time) => time > now && !lunchSlots.includes(time));
    if (closed) heading.append(element('small', closed.reason));
    else if (left.length) {
      const isClosed = left.every((time) => closedSlots.includes(time));
      const button = element('button', isClosed ? 'Günü aç' : 'Günü kapat', 'secondary');
      const label = longDay.format(Date.parse(date));
      button.type = 'button';
      button.setAttribute('aria-label', button.textContent + ' · ' + label);
      button.onclick = () => askTimes(isClosed ? 'open' : 'close', { date }, label);
      heading.append(button);
    }
    return heading;
  }

  function showTable({ today, days }) {
    const head = document.createElement('thead');
    const headings = document.createElement('tr');
    const corner = element('th', 'Saat');
    corner.scope = 'col';
    headings.append(corner, ...days.map((entry) => dayHeading(entry, today)));
    head.append(headings);
    const body = document.createElement('tbody');
    const closedTimes = days.map((entry) => new Set(entry.closedSlots));
    for (const [index, time] of days[0].allSlots.entries()) {
      const row = document.createElement('tr');
      const label = element('th', timeLabel.format(time));
      label.scope = 'row';
      row.append(label, ...days.map((entry, column) => slotCell(entry.allSlots[index], entry.closed, closedTimes[column],
        entry.lunchSlots.includes(entry.allSlots[index]))));
      body.append(row);
    }
    calendarTable.replaceChildren(head, body);
  }

  async function load() {
    const current = ++revision;
    const length = mode() === 'week' ? 7 : 1;
    const from = length === 7 ? moveDate(day, -((new Date(day).getUTCDay() + 6) % 7)) : day;
    for (const button of calendarModes) button.setAttribute('aria-pressed', String(button.value === mode()));
    calendarTitle.textContent = length === 7
      ? rangeDay.format(Date.parse(from)) + ' – ' + rangeDay.format(Date.parse(moveDate(from, 6)))
      : longDay.format(Date.parse(from));
    calendarStatus.className = calendarTable.children.length ? '' : 'loading';
    calendarStatus.textContent = 'Takvim yükleniyor…';
    try {
      const data = await api('/calendar?' + new URLSearchParams({ from, days: length }));
      if (current !== revision || signal.aborted) return;
      now = data.now;
      showTable(data);
      calendarStatus.className = '';
      calendarStatus.textContent = '';
    } catch {
      if (current !== revision || signal.aborted) return;
      calendarTable.replaceChildren();
      calendarStatus.className = 'error';
      calendarStatus.textContent = 'Takvim alınamadı. Yenile düğmesini kullanın.';
    }
  }

  function go(date) {
    day = date;
    load();
  }

  for (const button of calendarModes) {
    button.onclick = () => {
      selectedMode = button.value;
      load();
    };
  }
  const step = () => (mode() === 'week' ? 7 : 1);
  document.querySelector('#calendar-previous').onclick = () => go(moveDate(day, -step()));
  document.querySelector('#calendar-next').onclick = () => go(moveDate(day, step()));
  document.querySelector('#calendar-today').onclick = () => go(isoDay.format(now));
  smallScreen.addEventListener('change', () => day && load(), { signal });

  return {
    // İptal ve ret kayıtları saati boşalttığı için takvimde yer tutmaz.
    load(data) {
      now = data.now;
      day ||= isoDay.format(now);
      visitsByTime = new Map(data.appointments
        .filter((item) => ['pending', 'scheduled', 'completed', 'no_show'].includes(item.status))
        .map((item) => [item.startsAt, { ...item, state: visitState(item, now) }]));
      return load();
    },
  };
}
