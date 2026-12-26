const bookingSteps = [...document.querySelectorAll('.booking-step')];
const stepButtons = [...document.querySelectorAll('#booking-steps button')];
const departmentList = document.querySelector('#department-list');
const doctorResults = document.querySelector('#doctor-results');
const doctorList = document.querySelector('#doctor-list');
const search = document.querySelector('#booking-search');
const searchStatus = document.querySelector('#search-status');
const days = document.querySelector('#days');
const otherDay = document.querySelector('#other-day');
const slotList = document.querySelector('#slots');
const availability = document.querySelector('#availability');
const bookingSummary = document.querySelector('#booking-summary');
const book = document.querySelector('#book');
const visitReason = document.querySelector('#visit-reason');
const dayMs = 24 * 60 * 60 * 1000;
const isoDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: zone });
const longDay = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full', timeZone: 'UTC' });
const slotLabel = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric', month: 'long', weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone,
});

const closedDayLabels = {
  weekend: 'Hafta sonu', holiday: 'Resmî tatil', doctor: 'Doktor kapalı', ended: 'Saat bitti', limit: 'Seçilemez',
};

// Kapalı günler listede nedeniyle görünür ama seçilemez.
function fillDays(select, calendar, value) {
  select.replaceChildren(...calendar.map(({ date, closed }) => {
    const option = new Option(longDay.format(Date.parse(date)) + (closed ? ' · ' + closed.reason : ''), date);
    option.disabled = Boolean(closed);
    return option;
  }));
  select.value = value;
}

// Türkçe harf kullanılmadan yazılan aramalar da eşleşir.
function searchText(text) {
  return text.toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim();
}

function choiceCard(icon, title, details, onChoose) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'choice';
  const text = document.createElement('span');
  text.append(element('strong', title), ...details.map((detail) => element('small', detail)));
  button.append(uiIcon(icon), text);
  button.onclick = onChoose;
  item.append(button);
  return item;
}

function clearBooking() {
  search.value = '';
  visitReason.value = '';
  for (const node of [otherDay, departmentList, doctorResults, doctorList, days, slotList, bookingSummary]) node.replaceChildren();
}

function createBooking({ api, signal, submit }) {
  let today = '';
  let doctors = [];
  let ownTimes = new Set();
  let department = '';
  let doctor = null;
  let day = '';
  let calendar = [];
  let slot = null;
  let slotToKeep = null;
  let step = 0;
  let revision = 0;

  function nextText(entry) {
    return entry.nextSlot ? 'En yakın: ' + slotLabel.format(entry.nextSlot) : 'Uygun saat yok';
  }

  function showStep(index, focus = true) {
    step = index;
    for (const [position, section] of bookingSteps.entries()) section.hidden = position !== index;
    for (const [position, button] of stepButtons.entries()) {
      button.disabled = position > index;
      if (position === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    }
    if (!focus) return;
    bookingSteps[index].querySelector('h2').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function doctorCard(entry) {
    return choiceCard('user', entry.name, [entry.specialty, nextText(entry), feeLabel(entry.fee)], () => {
      department = entry.specialty;
      doctor = entry;
      calendar = [];
      showDoctors();
      showStep(2);
      chooseDay(entry.nextSlot ? isoDay.format(entry.nextSlot) : today);
    });
  }

  function showDepartments() {
    const query = searchText(search.value);
    const names = [...new Set(doctors.map((entry) => entry.specialty))].sort((a, b) => a.localeCompare(b, 'tr'));
    const matches = names.filter((name) => searchText(name).includes(query));
    departmentList.replaceChildren(...matches.map((name) => {
      const count = doctors.filter((entry) => entry.specialty === name).length;
      return choiceCard('calendar', name, [count + ' doktor'], () => {
        department = name;
        showDoctors();
        showStep(1);
      });
    }));
    const people = query ? doctors.filter((entry) => searchText(entry.name).includes(query)) : [];
    doctorResults.replaceChildren(...people.map(doctorCard));
    document.querySelector('#departments-heading').hidden = !query || !matches.length;
    document.querySelector('#doctors-heading').hidden = !people.length;
    if (!doctors.length) searchStatus.textContent = 'Henüz kayıtlı doktor yok.';
    else if (!query) searchStatus.textContent = '';
    else if (!matches.length && !people.length) searchStatus.textContent = 'Aramanızla eşleşen bölüm veya doktor yok.';
    else searchStatus.textContent = matches.length + ' bölüm, ' + people.length + ' doktor bulundu.';
  }

  function showDoctors() {
    document.querySelector('#doctor-step-title').textContent = department + ' doktorları';
    doctorList.replaceChildren(...doctors.filter((entry) => entry.specialty === department).map(doctorCard));
  }

  function showDays() {
    const focused = [...days.children].indexOf(document.activeElement);
    days.replaceChildren(...calendar.slice(0, 14).map(({ date: value, closed }, index) => {
      const time = Date.parse(value);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'day';
      button.setAttribute('aria-pressed', String(value === day));
      button.disabled = Boolean(closed);
      for (const options of [{ weekday: 'short' }, { day: 'numeric' }, { month: 'short' }]) {
        button.append(element('span', new Intl.DateTimeFormat('tr-TR', { ...options, timeZone: 'UTC' }).format(time)), ' ');
      }
      if (closed) button.append(element('small', closedDayLabels[closed.type]));
      button.onclick = () => {
        chooseDay(value);
        days.children[index].focus();
      };
      return button;
    }));
    if (focused >= 0) days.children[focused]?.focus();
    fillDays(otherDay, calendar, day);
  }

  async function chooseDay(value) {
    day = value;
    slot = null;
    document.querySelector('#time-doctor').textContent = doctor.name + ' · ' + doctor.specialty;
    document.querySelector('#slots-title').textContent = longDay.format(Date.parse(day));
    showDays();
    slotList.replaceChildren();
    availability.textContent = 'Saatler yükleniyor…';
    const current = ++revision;
    try {
      const data = await api('/availability?' + new URLSearchParams({ doctorId: doctor.id, date: day }));
      if (current !== revision || signal.aborted) return;
      const { slots, allSlots, closed } = data;
      const closedSlots = new Set(data.closedSlots);
      calendar = data.days;
      showDays();
      const free = new Set(slots);
      slotList.replaceChildren(...allSlots.map((time) => slotButton(time, free.has(time), closedSlots.has(time))));
      if (closed) availability.textContent = closed.reason + '. Başka bir gün seçin.';
      else availability.textContent = slots.length
        ? 'Randevu süresi 30 dakikadır. Boş bir saat seçin.'
        : 'Bu gün uygun saat yok. Başka bir gün seçin.';
      return slots;
    } catch {
      if (current === revision && !signal.aborted) {
        availability.textContent = 'Saatler alınamadı. Tarihi kontrol edip yenileyin.';
      }
    }
  }

  function slotButton(time, free, closed) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'slot';
    const own = ownTimes.has(time);
    const state = own ? 'Randevunuz var' : free ? 'Boş' : time <= Date.now() ? 'Geçti' : closed ? 'Kapalı' : 'Dolu';
    button.disabled = !free || own;
    button.append(element('strong', timeLabel.format(time)), element('small', state));
    button.onclick = () => {
      slot = time;
      showSummary();
      showStep(3);
    };
    return button;
  }

  function showSummary() {
    bookingSummary.replaceChildren();
    for (const [label, value] of [
      ['Bölüm', doctor.specialty], ['Doktor', doctor.name],
      ['Tarih', longDay.format(Date.parse(day))], ['Saat', timeLabel.format(slot)], ['Süre', '30 dakika'],
      ['Muayene ücreti', feeLabel(doctor.fee)],
    ]) bookingSummary.append(element('dt', label), element('dd', value));
  }

  search.oninput = showDepartments;
  otherDay.onchange = () => chooseDay(otherDay.value);
  for (const [index, button] of stepButtons.entries()) button.onclick = () => showStep(index);
  for (const button of document.querySelectorAll('.step-back')) button.onclick = () => showStep(step - 1);
  book.onclick = () => submit({ doctorId: doctor.id, startsAt: slot, visitReason: visitReason.value, expectedFee: doctor.fee });

  return {
    reset() {
      clearBooking();
      department = '';
      doctor = null;
      slot = null;
      showDepartments();
      showStep(0, false);
    },
    // Ücret değiştiyse hasta aynı onay adımında kalır ve yeni ücreti görür.
    keepSlot() {
      slotToKeep = slot;
    },
    // Liste yenilenince seçimler korunur, saat yeniden seçilir.
    async load(appointments) {
      const kept = slotToKeep;
      slotToKeep = null;
      const data = await api('/doctors');
      if (signal.aborted) return;
      today = data.today;
      doctors = data.doctors;
      ownTimes = new Set(appointments.filter((item) => ['pending', 'scheduled'].includes(item.status)).map((item) => item.startsAt));
      booking.hidden = false;
      showDepartments();
      if (doctor) doctor = doctors.find((entry) => entry.id === doctor.id) ?? null;
      if (step > 0 && !doctors.some((entry) => entry.specialty === department)) return showStep(0, false);
      if (step > 0) showDoctors();
      if (step > 1 && !doctor) return showStep(1, false);
      if (step > 1) {
        showStep(2, false);
        const free = await chooseDay(day < today ? today : day);
        if (kept && free?.includes(kept)) {
          slot = kept;
          showSummary();
          showStep(3, false);
        }
      }
    },
  };
}
