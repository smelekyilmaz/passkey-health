const management = document.querySelector('#management');
const list = document.querySelector('#keys');
const feedback = document.querySelector('#feedback');
const addForm = document.querySelector('#add');
const dialog = document.querySelector('#confirm');

function ask(title, detail, action, danger = false) {
  dialog.querySelector('#question').textContent = title;
  dialog.querySelector('#detail').textContent = detail;
  const proceed = dialog.querySelector('#proceed');
  proceed.textContent = action;
  proceed.classList.toggle('danger', danger);
  dialog.returnValue = '';
  return new Promise((resolve) => {
    dialog.onclose = () => resolve(dialog.returnValue === 'ok');
    dialog.showModal();
  });
}

function keyRow(key, last, rename, remove) {
  const row = document.createElement('li');
  const form = document.createElement('form');
  form.className = 'actions';
  const input = document.createElement('input');
  input.required = true;
  input.maxLength = 80;
  input.value = key.name;
  input.setAttribute('aria-label', key.name + ' için yeni ad');
  const save = document.createElement('button');
  save.textContent = 'İsim değiştir';
  const erase = document.createElement('button');
  erase.type = 'button';
  erase.className = 'danger';
  erase.disabled = last;
  erase.textContent = 'Kaldır';
  erase.setAttribute('aria-label', key.name + ' anahtarını kaldır');
  erase.onclick = () => remove(key);
  form.onsubmit = (event) => {
    event.preventDefault();
    rename(key.id, input.value);
  };
  form.append(input, save, erase);
  const heading = document.createElement('h3');
  heading.append(uiIcon('key'), key.name);
  row.append(heading, form);
  const type = { singleDevice: 'Tek cihazlı', multiDevice: 'Senkronize edilebilir' };
  const backup = key.backedUp === null ? 'Bilinmiyor' : key.backedUp ? 'Yedeklendi' : 'Yedeklenmedi';
  if (last) {
    const warning = document.createElement('p');
    warning.id = 'last-key-warning';
    warning.className = 'warning';
    warning.textContent = 'Bu son geçiş anahtarınız. Kaldırmak için önce başka bir anahtar ekleyin.';
    erase.setAttribute('aria-describedby', warning.id);
    row.append(warning);
  }
  const info = document.createElement('p');
  info.textContent = (type[key.deviceType] || 'Tür bilinmiyor') + ' · Yedekleme: ' + backup;
  const dates = document.createElement('dl');
  for (const [label, value] of [['Oluşturulma', key.createdAt], ['Son kullanım', key.lastUsedAt]]) {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value === null ? 'Henüz kullanılmadı' : dateLabel.format(value);
    dates.append(term, detail);
  }
  row.append(info, dates);
  return row;
}

function loadPasskeys(csrfToken) {
  management.hidden = false;
  async function api(path, body, method = 'POST') {
    const response = await fetch('/api/passkeys' + path, body ? {
      method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(body),
    } : {});
    if (response.status === 401) leaveAccount(response);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || result.error?.message || 'İşlem tamamlanamadı.');
    return result;
  }

  async function run(operation) {
    if (management.inert) return;
    management.inert = true;
    document.querySelector('#logout').disabled = true;
    feedback.className = '';
    feedback.textContent = 'İşlem sürüyor…';
    try {
      const notice = await operation();
      const { passkeys } = await api('');
      loadSecurityCard();
      list.replaceChildren(...passkeys.map((key) => keyRow(key, passkeys.length === 1, rename, remove)));
      if (notice) showSuccess(feedback, notice);
      else feedback.textContent = '';
    } catch (error) {
      feedback.className = 'error';
      feedback.textContent = error.name === 'Error'
        ? error.message
        : 'İşlem iptal edildi veya doğrulama başarısız oldu. Yeniden deneyin.';
    } finally {
      management.inert = false;
      document.querySelector('#logout').disabled = false;
      if (feedback.textContent) feedback.focus();
    }
  }

  async function approve(target) {
    feedback.textContent = 'Mevcut geçiş anahtarınızla doğrulayın.';
    const { options, token } = await api('/reauth/options', target);
    const response = await window.SimpleWebAuthnBrowser.startAuthentication({ optionsJSON: options });
    return api('/reauth/verify', { token, response });
  }

  function rename(id, name) {
    run(async () => {
      await api('/' + id, { name }, 'PATCH');
      return 'Anahtar adı değiştirildi.';
    });
  }

  function remove(key) {
    run(async () => {
      if (!await ask('“' + key.name + '” kaldırılsın mı?',
        'Bu anahtarla artık giriş yapılamaz ve bu anahtarla açılmış diğer oturumlar hemen kapanır. Bitwarden veya telefonunuzdaki kopya otomatik silinmez.',
        'Doğrula ve kaldır', true)) return;
      const grant = await approve({ action: 'remove', id: key.id });
      await api('/' + key.id, grant, 'DELETE');
      changeSessions({});
      return 'Geçiş anahtarı kaldırıldı.';
    });
  }

  addForm.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const name = document.querySelector('#new-name').value;
      const grant = await approve({ action: 'add', name });
      if (!await ask('Yeni anahtarı kaydedin', '60 saniye içinde devam edin. Mevcut anahtarınızdan farklı bir sağlayıcı veya güvenlik anahtarı seçin.', 'Kayda devam et')) return;
      const { options, token } = await api('/register/options', grant);
      const response = await window.SimpleWebAuthnBrowser.startRegistration({ optionsJSON: options });
      await api('/register/verify', { token, response });
      addForm.reset();
      return 'Geçiş anahtarı eklendi.';
    });
  };
  run(() => '');
}

window.addEventListener('pagehide', () => {
  management.hidden = true;
  list.replaceChildren();
  addForm.reset();
  dialog.close();
});
