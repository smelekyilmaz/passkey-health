const dayKey = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: zone });
const fullDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long', timeZone: 'UTC' });
const weekDays = [['Pt', 'Pazartesi'], ['Sa', 'Salı'], ['Ça', 'Çarşamba'], ['Pe', 'Perşembe'], ['Cu', 'Cuma'], ['Ct', 'Cumartesi'], ['Pz', 'Pazar']];
const calendarStates = ['pending', 'scheduled', 'waiting', 'completed', 'no_show'];

// Aylık küçük takvim. Yalnızca sunucudan gelen randevuları sayar, iptal ve ret kayıtlarını göstermez.
function createMiniCalendar(root, { isDoctor, openDetail }) {
  let today;
  let month;
  let selected;
  let visitsByDay = new Map();
  const title = element('h2', '');
  title.id = root.id + '-title';
  title.setAttribute('aria-live', 'polite');
  root.setAttribute('aria-label', 'Randevu takvimi');
  const table = element('table', '', 'mini-days');
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-labelledby', title.id);
  const legend = element('p', '', 'mini-legend');
  legend.append(element('i', '3', 'booked'), 'Randevulu gün ve sayısı', element('i', '', 'framed'), 'Bugün');
  legend.querySelector('i').setAttribute('aria-hidden', 'true');
  const dayPanel = element('div', '', 'mini-day');

  function stepButton(label, icon, count) {
    const button = element('button', '', 'secondary icon-button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.append(uiIcon(icon));
    button.onclick = () => {
      month = moveMonth(month, count);
      show();
    };
    return button;
  }

  function dayButton(date) {
    const count = visitsByDay.get(date)?.length ?? 0;
    const button = element('button', String(Number(date.slice(8))), count ? 'booked' : '');
    button.type = 'button';
    button.dataset.date = date;
    button.setAttribute('aria-label', fullDay.format(Date.parse(date)) + (count ? `, ${count} randevu` : ', randevu yok'));
    button.setAttribute('aria-pressed', String(date === selected));
    if (date === today) button.setAttribute('aria-current', 'date');
    // Sayı ekranda görünür, ekran okuyucu aynı bilgiyi düğmenin adından okur.
    if (count) button.dataset.count = count;
    button.onclick = () => select(date, true);
    return button;
  }

  function show() {
    title.textContent = monthLabel.format(Date.parse(month + '-01'));
    const headings = document.createElement('tr');
    for (const [short, long] of weekDays) {
      const heading = element('th', short);
      heading.scope = 'col';
      heading.abbr = long;
      headings.append(heading);
    }
    const rows = [headings];
    const first = month + '-01';
    const count = Number(moveDate(moveMonth(month, 1) + '-01', -1).slice(8));
    const offset = (new Date(first).getUTCDay() + 6) % 7;
    for (let index = -offset; index < count; index += 7) {
      const row = document.createElement('tr');
      for (let day = index; day < index + 7; day += 1) {
        const cell = document.createElement('td');
        if (day >= 0 && day < count) cell.append(dayButton(moveDate(first, day)));
        row.append(cell);
      }
      rows.push(row);
    }
    table.replaceChildren(...rows);
    // Tablo tek Tab durağıdır, günler arasında ok tuşlarıyla gezilir.
    const stop = [selected, today, first].find((date) => date.startsWith(month));
    for (const button of table.querySelectorAll('button')) button.tabIndex = button.dataset.date === stop ? 0 : -1;
  }

  function showDay() {
    const records = visitsByDay.get(selected) ?? [];
    const rows = element('ul', '', 'visit-lines');
    rows.append(...records.map((item) => visitLine(item, { isDoctor, openDetail, timeOnly: true })));
    dayPanel.replaceChildren(element('h3', weekLabel.format(Date.parse(selected)) + (selected === today ? ' · Bugün' : '')),
      records.length ? rows : element('p', 'Bu günde randevu yok.'));
  }

  function select(date, focus) {
    selected = date;
    month = date.slice(0, 7);
    show();
    showDay();
    if (focus) table.querySelector(`[data-date="${date}"]`).focus();
  }

  table.onkeydown = (event) => {
    const date = event.target.dataset.date;
    if (!date) return;
    const weekDay = (new Date(date).getUTCDay() + 6) % 7;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekDay, End: 6 - weekDay };
    let target;
    if (Object.hasOwn(steps, event.key)) target = moveDate(date, steps[event.key]);
    else if (event.key === 'PageUp' || event.key === 'PageDown') target = moveMonth(month, event.key === 'PageUp' ? -1 : 1) + '-01';
    else return;
    event.preventDefault();
    if (!target.startsWith(month)) {
      month = target.slice(0, 7);
      show();
    }
    for (const button of table.querySelectorAll('button')) button.tabIndex = button.dataset.date === target ? 0 : -1;
    table.querySelector(`[data-date="${target}"]`).focus();
  };

  const heading = element('div', '', 'mini-heading');
  heading.append(title, stepButton('Önceki ay', 'left', -1), stepButton('Sonraki ay', 'right', 1));
  const live = element('div', '');
  live.setAttribute('aria-live', 'polite');
  live.append(dayPanel);
  root.replaceChildren(heading, table, legend, live);

  return {
    load({ appointments, now }) {
      today = dayKey.format(now);
      visitsByDay = new Map();
      for (const item of [...appointments].sort((a, b) => a.startsAt - b.startsAt)) {
        const visit = { ...item, state: visitState(item, now) };
        if (!calendarStates.includes(visit.state)) continue;
        const date = dayKey.format(item.startsAt);
        visitsByDay.set(date, [...visitsByDay.get(date) ?? [], visit]);
      }
      selected ??= today;
      month ??= selected.slice(0, 7);
      show();
      showDay();
    },
  };
}
