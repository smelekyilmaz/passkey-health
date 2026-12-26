const receipt = document.querySelector('#receipt');
const feeNumber = new Intl.NumberFormat('tr-TR');

function feeLabel(fee) {
  if (fee === null) return 'Ücret belirtilmedi';
  return fee === 0 ? 'Ücretsiz' : feeNumber.format(fee) + ' TL';
}

const movementLabels = {
  REQUESTED: 'Randevu istendi',
  APPROVED: 'Onaylandı',
  REJECTED: 'Reddedildi',
  WITHDRAWN: 'Talep geri çekildi',
  CANCELLED: 'İptal edildi',
  RESCHEDULED: 'Saat değişti',
  COMPLETED: 'Tamamlandı',
  NO_SHOW: 'Hasta gelmedi',
  PAID: 'Ödendi olarak işaretlendi',
  UNPAID: 'Ödendi işareti geri alındı',
};
const actorLabels = { patient: 'Hasta', doctor: 'Doktor', system: 'Sistem' };

function detailPart(title, ...nodes) {
  const part = document.createElement('section');
  part.append(element('h3', title), ...nodes);
  return part;
}

function previousVisits({ previous, previousTotal }, now) {
  const title = 'Bu hastanın sizinle önceki randevuları';
  if (!previousTotal) return detailPart(title, element('p', 'Önceki randevu yok.'));
  const list = document.createElement('ul');
  for (const visit of previous) {
    const row = document.createElement('li');
    row.append(element('time', dateLabel.format(visit.startsAt)), element('span', labels[visitState(visit, now)]));
    list.append(row);
  }
  const part = detailPart(title, list);
  if (previousTotal > previous.length) {
    list.before(element('p', `Toplam ${previousTotal} randevudan en yeni ${previous.length} tanesi gösteriliyor.`));
  }
  return part;
}

function noteEditor(savedNote, saveNote) {
  let saved = savedNote ?? '';
  let warned = false;
  const label = element('label', 'Not metni');
  const input = document.createElement('textarea');
  const hint = element('small', 'Yalnızca siz görürsünüz. Bu bir demodur, gerçek sağlık bilgisi yazmayın. En fazla 500 karakter.');
  const status = element('p', '', 'note-status');
  const save = element('button', 'Notu kaydet');
  const remove = element('button', 'Notu sil', 'danger');
  const actions = element('div', '', 'actions');
  input.id = 'doctor-note';
  input.maxLength = 500;
  input.rows = 4;
  input.autocomplete = 'off';
  input.value = saved;
  hint.id = 'doctor-note-hint';
  input.setAttribute('aria-describedby', hint.id);
  label.htmlFor = input.id;
  status.setAttribute('role', 'status');
  save.type = 'button';
  remove.type = 'button';
  remove.hidden = !saved;
  input.oninput = () => {
    warned = false;
    status.textContent = '';
  };

  function say(text, failed = false) {
    status.classList.toggle('error', failed);
    status.textContent = text;
  }

  async function write(value, done) {
    actions.inert = true;
    input.readOnly = true;
    say('Kaydediliyor…');
    try {
      saved = (await saveNote(value)).note ?? '';
      input.value = saved;
      remove.hidden = !saved;
      say(done);
    } catch (error) {
      say(error.name === 'Error' ? error.message : 'Not kaydedilemedi. Yeniden deneyin.', true);
    } finally {
      actions.inert = false;
      input.readOnly = false;
      input.focus();
      status.scrollIntoView({ block: 'nearest' });
    }
  }

  save.onclick = () => write(input.value, 'Not kaydedildi.');
  remove.onclick = async () => {
    if (await ask('Not silinsin mi?', 'Doktor notu kalıcı olarak silinir.', 'Notu sil', true)) write(null, 'Not silindi.');
  };
  actions.append(save, remove);
  return {
    part: detailPart('Doktor notu', label, input, hint, actions, status),
    mayLeave() {
      if (warned || input.value.trim() === saved) return true;
      warned = true;
      say('Not kaydedilmedi. Kaydedin veya kaydetmeden çıkmak için yeniden deneyin.', true);
      status.scrollIntoView({ block: 'nearest' });
      return false;
    },
  };
}

// Puan yalnızca hastanın kendi görünümündedir, doktora hiçbir yerde dönmez.
function ratingEditor(score, saveRating) {
  const group = document.createElement('fieldset');
  const status = element('p', '', 'note-status');
  const save = element('button', 'Puanı kaydet');
  const choices = element('div', '', 'rating-choices');
  status.setAttribute('role', 'status');
  save.type = 'button';
  for (let value = 1; value <= 5; value += 1) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'rating';
    input.value = value;
    input.checked = value === score;
    label.append(input, element('span', value));
    choices.append(label);
  }
  group.append(element('legend', '1 en düşük, 5 en yüksek'), choices);
  save.onclick = async () => {
    const chosen = Number(group.querySelector(':checked')?.value);
    status.className = 'note-status';
    if (!chosen) {
      status.classList.add('error');
      status.textContent = 'Önce bir puan seçin.';
      return;
    }
    group.disabled = true;
    save.inert = true;
    status.textContent = 'Kaydediliyor…';
    try {
      await saveRating(chosen);
      status.textContent = 'Puanınız kaydedildi: ' + chosen + ' / 5';
    } catch (error) {
      status.classList.add('error');
      status.textContent = error.name === 'Error' ? error.message : 'Puan kaydedilemedi. Yeniden deneyin.';
    } finally {
      group.disabled = false;
      save.inert = false;
      save.focus();
    }
  };
  return detailPart('Puanınız', group,
    element('p', 'Doktor puanı kimin verdiğini görmez. Kartta ortalama, en az 3 puan olunca görünür. Puanınızı sonra değiştirebilirsiniz.'), save, status);
}

function visitHistory({ events, historySince }) {
  const parts = [];
  if (historySince !== null) {
    parts.push(element('p', dateLabel.format(historySince) + ' tarihinden önceki hareketler kaydedilmedi.'));
  }
  if (!events.length) return detailPart('Hareketler', ...parts);
  const list = document.createElement('ol');
  for (const { type, actor, createdAt, startsAt, previousStartsAt } of events) {
    const row = document.createElement('li');
    const time = element('time', dateLabel.format(createdAt));
    time.dateTime = new Date(createdAt).toISOString();
    row.append(element('strong', movementLabels[type]), element('span', actorLabels[actor]), time);
    if (previousStartsAt) row.append(element('p', dateLabel.format(previousStartsAt) + ' → ' + dateLabel.format(startsAt)));
    list.append(row);
  }
  return detailPart('Hareketler', ...parts, list);
}

function clearReceipt() {
  document.body.classList.remove('printing');
  receipt.replaceChildren();
}

// Randevu nedeni, ret veya iptal nedeni fişe yazılmaz.
function printReceipt(item, fields) {
  const list = document.createElement('dl');
  for (const [label, value] of fields) list.append(element('dt', label), element('dd', value));
  receipt.replaceChildren(element('h1', 'Passkey Health'), element('h2', 'Randevu bilgi fişi'), list,
    element('p', 'Demo amaçlıdır, mali belge değildir.'));
  document.body.classList.add('printing');
  window.print();
}

function saveFile(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function showVisitDetail(item, { isDoctor, change, addToCalendar, saveNote, saveRating }) {
  const time = dateLabel.format(item.startsAt);
  const payable = item.status === 'completed' && item.fee > 0;
  const mainFields = [
    ['Randevu no', item.id], ['Hasta', item.patient], ['Bölüm', item.specialty], ['Doktor', item.doctor],
    ['Tarih', longDay.format(Date.parse(isoDay.format(item.startsAt)))], ['Saat', timeLabel.format(item.startsAt)],
    ['Muayene türü', visitTypes[item.visitType] ?? 'Belirtilmedi'], ['Durum', labels[item.state]], ['Muayene ücreti', feeLabel(item.fee)],
  ];
  // İptal, ret, gelmedi, ücretsiz ve ücreti belirtilmemiş randevuda ödeme beklenmez.
  if (item.fee > 0 && !['cancelled', 'rejected', 'expired', 'no_show'].includes(item.state)) {
    mainFields.push(['Ödeme durumu', item.paidAt === null ? 'Klinikte ödenecek' : 'Ödendi']);
  }
  const fields = [...mainFields];
  if (item.previousStartsAt) fields.push(['Önceki saat', dateLabel.format(item.previousStartsAt)]);
  if (item.visitReason) fields.push(['Randevu nedeni', item.visitReason]);
  if (item.reason) fields.push([item.state === 'rejected' ? 'Ret nedeni' : 'İptal nedeni', item.reason]);

  const actions = [['Yazdır', 'secondary', () => printReceipt(item, mainFields)]];
  if (item.state === 'scheduled') actions.push(['Takvime ekle', 'secondary', () => addToCalendar(item.id)]);
  const changes = [...visitActions[isDoctor ? 'doctor' : 'patient'][item.state] || []].filter(([action]) => action !== 'rate');
  if (isDoctor && payable) {
    changes.push(item.paidAt === null ? ['pay', 'Ödendi olarak işaretle'] : ['unpay', 'Ödendi işaretini geri al', 'secondary']);
  }
  const name = isDoctor ? item.patient : item.doctor;
  for (const [action, text, className = ''] of changes) {
    actions.push([text, className, () => change(item, action, name + ' · ' + time)]);
  }
  const parts = [visitHistory(item)];
  let mayLeave;
  if (!isDoctor && item.status === 'completed') parts.unshift(ratingEditor(item.score, saveRating));
  if (isDoctor) {
    const editor = noteEditor(item.doctorView.note, saveNote);
    parts.unshift(editor.part, previousVisits(item.doctorView, item.now));
    mayLeave = editor.mayLeave;
  }
  openSlotDialog({
    title: 'Randevu ayrıntısı', fields, history: parts, actions, back: 'Kapat', mayLeave,
    detail: item.fee > 0 ? 'Bu bir demodur. Uygulama ödeme almaz ve kart bilgisi istemez.' : '',
  });
}

window.addEventListener('afterprint', clearReceipt);
window.addEventListener('pagehide', clearReceipt);
