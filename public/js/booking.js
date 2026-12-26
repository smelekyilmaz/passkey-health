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
const visitType = document.querySelector('#visit-type');
const earliest = document.querySelector('#earliest');
const earliestChoice = document.querySelector('#earliest-choice');
const visitReason = document.querySelector('#visit-reason');
const favoriteList = document.querySelector('#favorite-list');
const waitlistList = document.querySelector('#waitlist');
const waitlistBox = document.querySelector('#waitlist-box');
const waitlistToggle = document.querySelector('#waitlist-toggle');
const bookingMessage = document.querySelector('#booking-message');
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
  button.append(typeof icon === 'string' ? toneIcon(icon, 'teal') : icon, text);
  button.onclick = onChoose;
  item.append(button);
  return item;
}

function focusBooking() {
  bookingSteps.find((section) => !section.hidden).querySelector('h2').focus({ preventScroll: true });
}

const averageLabel = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function ratingText({ ratingCount, ratingAverage }) {
  if (!ratingCount) return 'Henüz puan yok';
  if (ratingAverage === null) return ratingCount + ' puan · ortalama 3 puandan sonra görünür';
  return 'Ortalama ' + averageLabel.format(ratingAverage) + ' / 5 · ' + ratingCount + ' puan';
}

function clearBooking() {
  bookingMessage.textContent = '';
  waitlistBox.hidden = true;
  search.value = '';
  visitReason.value = '';
  visitType.value = '';
  earliest.hidden = true;
  for (const node of [earliestChoice, favoriteList, waitlistList, otherDay, departmentList, doctorResults, doctorList, days, slotList, bookingSummary]) node.replaceChildren();
}

function createBooking({ api, patientApi, signal, submit }) {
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
  let waiting = [];
  let waitlistId = null;
  // Ana sayfada seçilen gün, doktor seçilince açılır.
  let preferredDay = null;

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
    focusBooking();
    window.scrollTo(0, 0);
  }

  function doctorCard(entry) {
    const card = choiceCard(avatar(entry.name, entry.specialty), entry.name, [], () => chooseDoctor(entry));
    card.classList.add('doctor-card');
    const facts = element('span', '', 'facts');
    if (entry.experienceYears !== null) facts.append(iconText('badge', entry.experienceYears + ' yıl deneyim'));
    facts.append(iconText('wallet', feeLabel(entry.fee)));
    const text = card.querySelector('strong').parentElement;
    text.append(element('span', entry.specialty, 'tag tone-' + departmentLook(entry.specialty).tone),
      iconText('star', ratingText(entry), entry.ratingAverage === null ? 'rating none' : 'rating'), facts,
      iconText('clock', nextText(entry), 'next-time'));
    if (entry.bio) card.append(element('p', entry.bio));
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'favorite';
    favorite.dataset.doctor = entry.id;
    favorite.setAttribute('aria-pressed', String(entry.favorite));
    favorite.setAttribute('aria-label', 'Favori · ' + entry.name);
    favorite.append(uiIcon('star'));
    favorite.onclick = () => toggleFavorite(entry, favorite);
    card.append(favorite);
    return card;
  }

  function chooseDoctor(entry, value) {
    department = entry.specialty;
    doctor = entry;
    calendar = [];
    bookingMessage.textContent = '';
    showDoctors();
    showStep(2);
    const preferred = preferredDay >= today ? preferredDay : null;
    return chooseDay(value ?? preferred ?? (entry.nextSlot ? isoDay.format(entry.nextSlot) : today));
  }

  // Bölümdeki en erken saat doğrudan onay adımını açar. Saat bu sırada dolduysa hasta saat adımında kalır.
  async function chooseEarliest(entry) {
    const time = entry.nextSlot;
    const free = await chooseDoctor(entry, isoDay.format(time));
    if (!free || doctor !== entry || step !== 2 || slot) return;
    if (!free.includes(time)) return say('Bu saat az önce doldu. Başka bir saat seçin.', true);
    slot = time;
    showSummary();
    showStep(3);
  }

  function say(text, failed = false) {
    bookingMessage.className = failed ? 'error' : '';
    bookingMessage.textContent = text;
  }

  // İşlem sürerken ikinci tıklama yok sayılır, hata aynı ekranda gösterilir.
  async function run(button, operation) {
    if (button.dataset.busy) return;
    button.dataset.busy = '1';
    try {
      await operation();
    } catch (error) {
      if (!signal.aborted) say(error.name === 'Error' ? error.message : 'İşlem tamamlanamadı. Yeniden deneyin.', true);
      bookingMessage.scrollIntoView({ block: 'nearest' });
    } finally {
      delete button.dataset.busy;
    }
  }

  function toggleFavorite(entry, button) {
    const list = button.closest('ul');
    return run(button, async () => {
      await patientApi('/favorites/' + entry.id, entry.favorite ? 'DELETE' : 'PUT', {});
      if (signal.aborted) return;
      entry.favorite = !entry.favorite;
      showDepartments();
      showDoctors();
      say(entry.name + (entry.favorite ? ' favorilere eklendi.' : ' favorilerden çıkarıldı.'));
      const same = list.querySelector(`[data-doctor="${entry.id}"]`);
      (same ?? bookingSteps[step].querySelector('h2')).focus();
    });
  }

  function showWaitlist() {
    const visible = waiting.length > 0 && !searchText(search.value);
    for (const id of ['waitlist-heading', 'waitlist-note']) document.getElementById(id).hidden = !visible;
    waitlistList.replaceChildren(...visible ? waiting.map((entry) => {
      const row = document.createElement('li');
      const label = entry.doctor + ' · ' + longDay.format(Date.parse(entry.date));
      const open = element('button', 'Günü aç', 'secondary');
      const leave = element('button', 'Listeden çık', 'danger');
      for (const button of [open, leave]) {
        button.type = 'button';
        button.setAttribute('aria-label', button.textContent + ' · ' + label);
      }
      open.onclick = () => openDoctor(entry.doctorId, entry.date);
      leave.onclick = () => run(leave, async () => {
        await leaveWaitlist(entry.id);
        say('Bekleme listesinden çıktınız.');
        bookingSteps[0].querySelector('h2').focus();
      });
      const actions = element('div', '', 'actions');
      actions.append(open, leave);
      row.append(element('strong', entry.doctor), element('span', longDay.format(Date.parse(entry.date))), actions);
      return row;
    }) : []);
  }

  async function loadWaitlist() {
    const { entries } = await patientApi('/waitlist');
    if (signal.aborted) return;
    waiting = entries;
    showWaitlist();
  }

  async function leaveWaitlist(id) {
    await patientApi('/waitlist/' + id, 'DELETE', {});
    await loadWaitlist();
  }

  function showWaitlistBox(canWait) {
    waitlistBox.hidden = !canWait && waitlistId === null;
    waitlistToggle.textContent = waitlistId === null ? 'Bekleme listesine gir' : 'Bekleme listesinden çık';
    waitlistToggle.className = waitlistId === null ? '' : 'danger';
  }

  waitlistToggle.onclick = () => run(waitlistToggle, async () => {
    const chosen = { doctorId: doctor.id, date: day };
    const current = revision;
    try {
      let id = null;
      if (waitlistId === null) {
        ({ id } = await patientApi('/waitlist', 'POST', chosen));
        await loadWaitlist();
      } else await leaveWaitlist(waitlistId);
      if (current !== revision) return;
      waitlistId = id;
      showWaitlistBox(true);
      say(id === null ? 'Bekleme listesinden çıktınız.' : 'Bekleme listesine girdiniz.');
    } catch (error) {
      // Gün bu sırada açılmış olabilir, saatler yenilenir.
      if (current === revision && !signal.aborted) await chooseDay(day);
      throw error;
    }
  });

  function openDoctor(id, date) {
    const entry = doctors.find((item) => item.id === id);
    if (!entry) throw new Error('Doktor bulunamadı. Listeyi yenileyin.');
    preferredDay = null;
    chooseDoctor(entry, date >= today ? date : undefined);
  }

  // Bilinmeyen doktor veya bölüm ve seçilemeyecek günler yok sayılır.
  function choose({ department: name, doctorId, date }) {
    const lastDay = isoDay.format(Date.now() + 60 * dayMs);
    const usableDay = date >= today && date <= lastDay ? date : undefined;
    if (doctors.some((entry) => entry.id === doctorId)) return openDoctor(doctorId, usableDay);
    preferredDay = usableDay ?? null;
    const known = doctors.some((entry) => entry.specialty === name);
    if (known) {
      department = name;
      showDoctors();
    }
    showStep(known ? 1 : 0);
    if (preferredDay) say('Seçtiğiniz gün: ' + longDay.format(Date.parse(preferredDay)) + '. Doktor seçince bu gün açılır.');
  }

  function showDepartments() {
    const query = searchText(search.value);
    const names = [...new Set(doctors.map((entry) => entry.specialty))].sort((a, b) => a.localeCompare(b, 'tr'));
    const matches = names.filter((name) => searchText(name).includes(query));
    departmentList.replaceChildren(...matches.map((name) => {
      const count = doctors.filter((entry) => entry.specialty === name).length;
      const { icon, tone } = departmentLook(name);
      return choiceCard(toneIcon(icon, tone), name, [count + ' doktor'], () => {
        department = name;
        showDoctors();
        showStep(1);
      });
    }));
    const favorites = query ? [] : doctors.filter((entry) => entry.favorite);
    favoriteList.replaceChildren(...favorites.map(doctorCard));
    document.querySelector('#favorites-heading').hidden = !favorites.length;
    showWaitlist();
    const people = query ? doctors.filter((entry) => searchText(entry.name).includes(query)) : [];
    doctorResults.replaceChildren(...people.map(doctorCard));
    document.querySelector('#departments-heading').hidden = !matches.length || !(query || favorites.length || waiting.length);
    document.querySelector('#doctors-heading').hidden = !people.length;
    if (!doctors.length) searchStatus.textContent = 'Henüz kayıtlı doktor yok.';
    else if (!query) searchStatus.textContent = '';
    else if (!matches.length && !people.length) searchStatus.textContent = 'Aramanızla eşleşen bölüm veya doktor yok.';
    else searchStatus.textContent = matches.length + ' bölüm, ' + people.length + ' doktor bulundu.';
  }

  function showDoctors() {
    document.querySelector('#doctor-step-title').textContent = department + ' doktorları';
    const choices = doctors.filter((entry) => entry.specialty === department);
    doctorList.replaceChildren(...choices.map(doctorCard));
    const [first] = choices.filter((entry) => entry.nextSlot).sort((a, b) => a.nextSlot - b.nextSlot);
    earliest.hidden = !first;
    earliestChoice.replaceChildren(...first
      ? [choiceCard('clock', slotLabel.format(first.nextSlot), [first.name, 'Bu saati seç'], () => chooseEarliest(first))] : []);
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
        preferredDay = null;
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
    waitlistId = null;
    waitlistBox.hidden = true;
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
      waitlistId = data.waitlistId;
      showWaitlistBox(data.canWait);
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
  otherDay.onchange = () => {
    preferredDay = null;
    chooseDay(otherDay.value);
  };
  function goStep(index) {
    bookingMessage.textContent = '';
    showStep(index);
  }
  for (const [index, button] of stepButtons.entries()) button.onclick = () => goStep(index);
  for (const button of document.querySelectorAll('.step-back')) button.onclick = () => goStep(step - 1);
  book.onclick = () => {
    if (!visitType.reportValidity()) return;
    submit({ doctorId: doctor.id, startsAt: slot, visitType: visitType.value, visitReason: visitReason.value, expectedFee: doctor.fee });
  };

  return {
    openDoctor,
    choose,
    reset() {
      clearBooking();
      department = '';
      doctor = null;
      slot = null;
      preferredDay = null;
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
      const [data, { entries }] = await Promise.all([api('/doctors'), patientApi('/waitlist')]);
      if (signal.aborted) return;
      waiting = entries;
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
