const visitDialog = document.querySelector('#visit-dialog');
const visitProceed = document.querySelector('#visit-proceed');
const moveDay = document.querySelector('#move-day');
const moveSlots = document.querySelector('#move-slots');
const moveStatus = document.querySelector('#move-status');
const reasonInput = document.querySelector('#reason');

document.querySelector('#visit-back').onclick = () => visitDialog.close('');

// Vazgeçilirse null, onaylanırsa girilen nedeni ve seçilen saati döndürür.
function askVisit({ title, detail, warning = '', action, danger = false, withReason = false, move }) {
  let startsAt = null;
  let revision = 0;
  document.querySelector('#visit-question').textContent = title;
  document.querySelector('#visit-detail').textContent = detail;
  const warningText = document.querySelector('#visit-warning');
  warningText.textContent = warning;
  warningText.hidden = !warning;
  document.querySelector('#reason-field').hidden = !withReason;
  document.querySelector('#move-fields').hidden = !move;
  visitProceed.textContent = action;
  visitProceed.classList.toggle('danger', danger);
  visitProceed.disabled = Boolean(move);
  reasonInput.value = '';
  moveSlots.replaceChildren();
  moveStatus.textContent = '';

  async function showSlots(day) {
    const current = ++revision;
    startsAt = null;
    visitProceed.disabled = true;
    moveSlots.replaceChildren();
    moveStatus.textContent = 'Saatler yükleniyor…';
    try {
      const { slots, allSlots, closedSlots, closed, days } = await move.load(day);
      if (current !== revision) return;
      fillDays(moveDay, days, day);
      const free = new Set(slots);
      moveSlots.replaceChildren(...allSlots.map((time) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'slot';
        button.disabled = !free.has(time);
        button.setAttribute('aria-pressed', 'false');
        const state = free.has(time) ? 'Boş' : time === move.from ? 'Şu anki'
          : time <= Date.now() ? 'Geçti' : closedSlots.includes(time) ? 'Kapalı' : 'Dolu';
        button.append(element('strong', timeLabel.format(time)), ' ', element('small', state));
        button.onclick = () => {
          startsAt = time;
          for (const other of moveSlots.children) other.setAttribute('aria-pressed', String(other === button));
          moveStatus.textContent = 'Yeni saat: ' + dateLabel.format(time);
          visitProceed.disabled = false;
        };
        return button;
      }));
      if (closed) moveStatus.textContent = closed.reason + '. Başka bir gün seçin.';
      else moveStatus.textContent = slots.length ? 'Boş bir saat seçin.' : 'Bu gün uygun saat yok. Başka bir gün seçin.';
    } catch (error) {
      if (current === revision) {
        moveStatus.textContent = error.name === 'Error' ? error.message : 'Saatler alınamadı. Yeniden deneyin.';
      }
    }
  }

  if (move) {
    moveDay.replaceChildren();
    moveDay.onchange = () => showSlots(moveDay.value);
    showSlots(isoDay.format(move.from));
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
