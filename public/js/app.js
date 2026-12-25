const serverStatus = document.querySelector('#server-status');
const webauthnStatus = document.querySelector('#webauthn-status');
const contextStatus = document.querySelector('#context-status');
const versionStatus = document.querySelector('#version-status');

function setStatus(element, message, state) {
  element.textContent = message;
  if (state) {
    element.dataset.state = state;
  }
}

function checkWebAuthnSupport() {
  const supported = 'PublicKeyCredential' in window
    && typeof navigator.credentials?.create === 'function'
    && typeof navigator.credentials?.get === 'function';

  setStatus(
    webauthnStatus,
    supported ? 'Tarayıcı API desteği var' : 'Tarayıcı API desteği yok',
    supported ? 'ok' : 'unavailable',
  );
}

function checkSecureContext() {
  const secure = window.isSecureContext;
  setStatus(
    contextStatus,
    secure ? 'Güvenli bağlam' : 'Güvenli bağlam değil',
    secure ? 'ok' : 'unavailable',
  );
}

async function checkServer() {
  try {
    const response = await fetch('/api/health', { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      throw new Error('Health isteği başarısız oldu.');
    }

    const result = await response.json();
    if (result.success !== true || result.status !== 'ok') {
      throw new Error('Sunucu sağlık kontrolü başarısız oldu.');
    }

    setStatus(serverStatus, 'Bağlı', 'ok');
    setStatus(versionStatus, result.version, 'ok');
  } catch {
    setStatus(serverStatus, 'Bağlantı kurulamadı', 'unavailable');
    setStatus(versionStatus, 'Bilinmiyor', 'unavailable');
  }
}

async function loadDepartments() {
  const status = document.querySelector('#departments-status');
  try {
    const response = await fetch('/api/departments');
    if (!response.ok) throw new Error('Bölüm isteği başarısız oldu.');
    const { departments } = await response.json();
    document.querySelector('#departments').replaceChildren(...departments.map((name) => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    }));
    status.textContent = departments.length
      ? 'Giriş yaptıktan sonra bu bölümlerin doktorlarını ve uygun saatlerini görebilirsiniz.'
      : 'Henüz kayıtlı bölüm yok.';
  } catch {
    status.textContent = 'Bölümler yüklenemedi. Sayfayı yenileyip tekrar deneyin.';
  }
}

checkWebAuthnSupport();
checkSecureContext();
checkServer();
loadDepartments();
