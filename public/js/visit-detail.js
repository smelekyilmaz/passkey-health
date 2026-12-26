const receipt = document.querySelector('#receipt');
const feeNumber = new Intl.NumberFormat('tr-TR');

function feeLabel(fee) {
  if (fee === null) return 'Ücret belirtilmedi';
  return fee === 0 ? 'Ücretsiz' : feeNumber.format(fee) + ' TL';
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

function showVisitDetail(item, { isDoctor, change, addToCalendar }) {
  const time = dateLabel.format(item.startsAt);
  const payable = item.status === 'completed' && item.fee > 0;
  const mainFields = [
    ['Randevu no', item.id], ['Hasta', item.patient], ['Bölüm', item.specialty], ['Doktor', item.doctor],
    ['Tarih', longDay.format(Date.parse(isoDay.format(item.startsAt)))], ['Saat', timeLabel.format(item.startsAt)],
    ['Durum', labels[item.state]], ['Muayene ücreti', feeLabel(item.fee)],
  ];
  // İptal, ret, ücretsiz ve ücreti belirtilmemiş randevuda ödeme beklenmez.
  if (item.fee > 0 && !['cancelled', 'rejected', 'expired'].includes(item.state)) {
    mainFields.push(['Ödeme durumu', item.paidAt === null ? 'Klinikte ödenecek' : 'Ödendi']);
  }
  const fields = [...mainFields];
  if (item.previousStartsAt) fields.push(['Önceki saat', dateLabel.format(item.previousStartsAt)]);
  if (item.visitReason) fields.push(['Randevu nedeni', item.visitReason]);
  if (item.reason) fields.push([item.state === 'rejected' ? 'Ret nedeni' : 'İptal nedeni', item.reason]);

  const actions = [['Yazdır', 'secondary', () => printReceipt(item, mainFields)]];
  if (item.state === 'scheduled') actions.push(['Takvime ekle', 'secondary', () => addToCalendar(item.id)]);
  const changes = [...visitActions[isDoctor ? 'doctor' : 'patient'][item.state] || []];
  if (isDoctor && payable) {
    changes.push(item.paidAt === null ? ['pay', 'Ödendi olarak işaretle'] : ['unpay', 'Ödendi işaretini geri al', 'secondary']);
  }
  const name = isDoctor ? item.patient : item.doctor;
  for (const [action, text, className = ''] of changes) {
    actions.push([text, className, () => change(item, action, name + ' · ' + time)]);
  }
  openSlotDialog({
    title: 'Randevu ayrıntısı', fields, actions, back: 'Kapat',
    detail: item.fee > 0 ? 'Bu bir demodur. Uygulama ödeme almaz ve kart bilgisi istemez.' : '',
  });
}

window.addEventListener('afterprint', clearReceipt);
window.addEventListener('pagehide', clearReceipt);
