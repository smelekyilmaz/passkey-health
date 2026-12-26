const form = document.querySelector('#registration-form');
const registerButton = document.querySelector('#register-button');
const buttonLabel = registerButton.querySelector('.button-label');
const message = document.querySelector('#registration-message');
const supportMessage = document.querySelector('#webauthn-status');
const platformMessage = document.querySelector('#platform-status');

const doctor = new URLSearchParams(location.search).get('type') === 'doctor';
const keptChoice = choiceQuery(readChoice(location.search));
if (keptChoice) {
  document.querySelector('#login-link').href = '/login.html' + keptChoice;
  document.querySelector('#patient-link').href = '/register.html' + keptChoice;
}
const inviteCode = form.querySelector('#inviteCode');
document.querySelector(doctor ? '#doctor-link' : '#patient-link').setAttribute('aria-current', 'page');
if (doctor) {
  document.querySelector('#registration-help').textContent =
    'Doktor kaydı için size verilen tek kullanımlık davet kodunu girin.';
  form.querySelector('#name-label').textContent = 'Ad soyad';
  form.querySelector('#displayName').required = true;
  const fields = form.querySelector('#doctor-fields');
  fields.hidden = false;
  fields.disabled = false;
}

function showMessage(text, state) {
  message.textContent = text;
  message.dataset.state = state;
  message.hidden = false;
}

function setBusy(isBusy) {
  registerButton.disabled = isBusy || !window.registrationSupported;
  registerButton.setAttribute('aria-busy', String(isBusy));
  buttonLabel.textContent = isBusy ? 'Kayıt işlemi sürüyor' : 'Passkey ile kayıt ol';
}

function errorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'AbortError':
      return 'İşlem tamamlanmadı veya iptal edildi. İsterseniz yeniden deneyebilirsiniz.';
    case 'InvalidStateError':
      return 'Bu kayıt isteği tamamlanamadı. Yeni bir kayıt isteği başlatıp tekrar deneyin.';
    case 'NotSupportedError':
      return 'Bu tarayıcı veya kullanılabilir kimlik doğrulayıcı istenen Passkey yöntemini desteklemiyor.';
    case 'SecurityError':
      return 'Güvenli bağlantı veya uygulama kaynağı doğrulanamadı. Sayfayı localhost adresinden açın.';
    default:
      return 'Kayıt işlemi tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyin.';
  }
}

async function checkBrowserSupport() {
  const browserApi = window.SimpleWebAuthnBrowser;
  const nativeApiAvailable = 'PublicKeyCredential' in window
    && typeof navigator.credentials?.create === 'function'
    && typeof navigator.credentials?.get === 'function';
  const helperApiAvailable = Boolean(browserApi?.browserSupportsWebAuthn?.());
  const apiSupported = nativeApiAvailable && helperApiAvailable;
  const secureContext = window.isSecureContext;

  if (!secureContext || !apiSupported) {
    window.registrationSupported = false;
    registerButton.disabled = true;
    supportMessage.dataset.state = 'error';
    supportMessage.closest('details').open = true;
    supportMessage.textContent = 'Bu tarayıcıda geçiş anahtarı kullanılamıyor.';
    platformMessage.textContent = secureContext
      ? 'Güncel bir tarayıcıyla yeniden deneyin.'
      : 'Uygulamayı HTTPS veya localhost üzerinden açın.';
    return;
  }

  window.registrationSupported = true;
  registerButton.disabled = false;
  supportMessage.dataset.state = 'ok';
  supportMessage.textContent = 'Tarayıcınız geçiş anahtarlarını destekliyor.';
  try {
    const platformAvailable = await browserApi.platformAuthenticatorIsAvailable();
    platformMessage.dataset.state = platformAvailable ? 'ok' : 'warning';
    platformMessage.textContent = platformAvailable
      ? 'Cihazınızın yerleşik doğrulama yöntemi kullanılabilir.'
      : 'Bir güvenlik anahtarı veya uyumlu bir Passkey sağlayıcısı kullanabilirsiniz.';
  } catch {
    platformMessage.dataset.state = 'warning';
    platformMessage.textContent = 'Cihaz desteği belirlenemedi. Başka bir doğrulama yöntemi deneyebilirsiniz.';
  }
}

async function readJsonResponse(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error?.message || 'İstek tamamlanamadı.');
    error.status = response.status;
    error.code = payload?.error?.code;
    throw error;
  }
  return payload;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.hidden = true;
  if (!form.reportValidity()) {
    return;
  }

  setBusy(true);
  try {
    const input = Object.fromEntries(new FormData(form).entries());
    if (doctor) input.inviteCode = inviteCode.value.trim();
    const endpoint = doctor ? '/api/auth/register/doctor/options' : '/api/auth/register/options';
    const optionsResponse = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    });
    const optionsResult = await readJsonResponse(optionsResponse);
    inviteCode.value = '';
    const registrationResponse = await window.SimpleWebAuthnBrowser.startRegistration({
      optionsJSON: optionsResult.options,
    });
    const verificationResponse = await fetch('/api/auth/register/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Registration-CSRF': optionsResult.csrfToken,
      },
      body: JSON.stringify({ flowId: optionsResult.flowId, response: registrationResponse }),
    });
    const result = await readJsonResponse(verificationResponse);
    showMessage(result.message, 'success');
    form.reset();
    form.querySelector('#passkeyName').value = 'Kişisel Passkey';
  } catch (error) {
    showMessage(error?.status === 400 || error?.status === 409 || error?.status === 429
      ? error.message
      : errorMessage(error), 'error');
  } finally {
    setBusy(false);
  }
});

window.registrationSupported = false;
checkBrowserSupport();