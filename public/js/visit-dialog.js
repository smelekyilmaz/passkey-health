const visitDialog = document.querySelector('#visit-dialog');
const visitProceed = document.querySelector('#visit-proceed');
const moveDay = document.querySelector('#move-day');
const moveSlots = document.querySelector('#move-slots');
const moveStatus = document.querySelector('#move-status');
const reasonInput = document.querySelector('#reason');

document.querySelector('#visit-back').onclick = () => visitDialog.close('');

// Vazgeçilirse null, onaylanırsa girilen nedeni ve seçilen saati döndürür.
function askVisit({ title, detail, action, danger = false, withReason = false, move }) {
  let startsAt = null;
  let revision = 0;
  document.querySelector('#visit-question').textContent = title;
  document.querySelector('#visit-detail').textContent = detail;
  document.querySelector('#reason-field').hidden = !withReason;
  document.querySelector('#move-fields').hidden = !move;
  visitProceed.textContent = action;
  visitProceed.classList.toggle('danger', danger);
  visitProceed.disabled = Boolean(move);
  reasonInput.value = '';
  moveSlots.replaceChildren();
  moveStatus.textContent = '';

  async function showSlots() {
    const current = ++revision;
    startsAt = null;
    visitProceed.disabled = true;
    moveSlots.replaceChildren();
    if (!moveDay.value || !moveDay.validity.valid) {
      moveStatus.textContent = 'Bugün veya ileri bir tarih seçin.';
      return;
    }
    moveStatus.textContent = 'Saatler yükleniyor…';
    try {
      const { slots, allSlots } = await move.load(moveDay.value);
      if (current !== revision) return;
      const free = new Set(slots);
      moveSlots.replaceChildren(...allSlots.map((time) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'slot';
        button.disabled = !free.has(time);
        button.setAttribute('aria-pressed', 'false');
        const state = free.has(time) ? 'Boş' : time === move.from ? 'Şu anki' : time <= Date.now() ? 'Geçti' : 'Dolu';
        button.append(element('strong', timeLabel.format(time)), ' ', element('small', state));
        button.onclick = () => {
          startsAt = time;
          for (const other of moveSlots.children) other.setAttribute('aria-pressed', String(other === button));
          moveStatus.textContent = 'Yeni saat: ' + dateLabel.format(time);
          visitProceed.disabled = false;
        };
        return button;
      }));
      moveStatus.textContent = slots.length ? 'Boş bir saat seçin.' : 'Bu gün uygun saat yok. Başka bir gün seçin.';
    } catch (error) {
      if (current === revision) {
        moveStatus.textContent = error.name === 'Error' ? error.message : 'Saatler alınamadı. Yeniden deneyin.';
      }
    }
  }

  if (move) {
    moveDay.min = isoDay.format(move.now);
    moveDay.value = isoDay.format(move.from);
    moveDay.onchange = showSlots;
    showSlots();
  }
  visitDialog.returnValue = '';
  return new Promise((resolve) => {
    visitDialog.onclose = () => {
      revision += 1;
      resolve(visitDialog.returnValue === 'ok' ? { reason: reasonInput.value, startsAt } : null);
    };
    visitDialog.showModal();
  });
}

window.addEventListener('pagehide', () => {
  visitDialog.close('');
  moveSlots.replaceChildren();
  reasonInput.value = '';
});
