const form = document.querySelector('#registration-form');
const registerButton = document.querySelector('#register-button');
const buttonLabel = registerButton.querySelector('.button-label');
const message = document.querySelector('#registration-message');
const supportMessage = document.querySelector('#webauthn-status');
const platformMessage = document.querySelector('#platform-status');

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
    supportMessage.textContent = `WebAuthn kayıt API'si kullanılamıyor. PublicKeyCredential ve credential.create/get desteğini kontrol edin.`;
    platformMessage.dataset.state = 'warning';
    platformMessage.textContent = secureContext
      ? 'Authenticator uygunluğu kontrol edilmedi.'
      : 'Güvenli bağlam yok. Uygulamayı HTTPS veya localhost üzerinden açın.';
    return;
  }

  window.registrationSupported = true;
  registerButton.disabled = false;
  supportMessage.dataset.state = 'ok';
  supportMessage.textContent = 'WebAuthn API destekleniyor. Credential oluşturma, authenticator ve kullanıcı onayına bağlıdır.';
  try {
    const platformAvailable = await browserApi.platformAuthenticatorIsAvailable();
    platformMessage.dataset.state = platformAvailable ? 'ok' : 'warning';
    platformMessage.textContent = platformAvailable
      ? 'Yerleşik platform authenticator kullanılabilir.'
      : 'Yerleşik authenticator bulunamadı. Uyumlu güvenlik anahtarı veya telefonla devam edebilirsiniz.';
  } catch {
    platformMessage.dataset.state = 'warning';
    platformMessage.textContent = 'Yerleşik authenticator durumu belirlenemedi; diğer yöntemlerle devam etmeyi deneyebilirsiniz.';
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
    const optionsResponse = await fetch('/api/auth/register/options', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    });
    const optionsResult = await readJsonResponse(optionsResponse);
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