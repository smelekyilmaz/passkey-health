// Ana sayfadaki bölüm, doktor ve gün seçimini girişten sonraya taşır.
// Hedef sayfa adresten okunmaz, bu yüzden başka bir siteye yönlendirme yapılamaz.
function readChoice(search) {
  const params = new URLSearchParams(search);
  const department = (params.get('bolum') ?? '').trim();
  const doctorId = params.get('doktor') ?? '';
  const date = params.get('tarih') ?? '';
  const choice = {};
  if (department && department.length <= 80 && !/[\u0000-\u001f\u007f]/.test(department)) choice.department = department;
  if (/^[1-9]\d{0,14}$/.test(doctorId)) choice.doctorId = Number(doctorId);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const time = Date.parse(date + 'T00:00:00Z');
    if (!Number.isNaN(time) && new Date(time).toISOString().startsWith(date)) choice.date = date;
  }
  return choice;
}

function choiceQuery({ department, doctorId, date }) {
  const params = new URLSearchParams();
  if (department) params.set('bolum', department);
  if (doctorId) params.set('doktor', doctorId);
  if (date) params.set('tarih', date);
  const query = params.toString();
  return query && '?' + query;
}

function accountPath(search) {
  const query = choiceQuery(readChoice(search));
  return '/account.html' + (query && query + '#randevu-al');
}
