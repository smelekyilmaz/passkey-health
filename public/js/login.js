const loginButton = document.querySelector('#login-button');
const buttonLabel = loginButton.querySelector('.button-label');
const message = document.querySelector('#login-message');
const supportMessage = document.querySelector('#webauthn-status');
const platformMessage = document.querySelector('#platform-status');
// Ana sayfadaki seçim doğrulanarak taşınır, hedef her zaman uygulamanın kendi hesap sayfasıdır.
const nextPath = accountPath(location.search);
const keptChoice = choiceQuery(readChoice(location.search));
document.querySelector('#choice-note').hidden = !keptChoice;
document.querySelector('#register-link').href = '/register.html' + keptChoice;

function showMessage(text, state) {
  message.textContent = text;
  message.dataset.state = state;
  message.hidden = false;
}

function setBusy(isBusy) {
  loginButton.disabled = isBusy || !window.loginSupported;
  loginButton.setAttribute('aria-busy', String(isBusy));
  buttonLabel.textContent = isBusy ? 'Giriş işlemi sürüyor' : 'Passkey ile giriş yap';
}

function errorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'AbortError':
      return 'İşlem tamamlanmadı veya iptal edildi. İsterseniz yeniden deneyebilirsiniz.';
    case 'InvalidStateError':
      return 'Bu giriş isteği tamamlanamadı. Yeni bir giriş isteği başlatıp tekrar deneyin.';
    case 'NotSupportedError':
      return 'Bu tarayıcı veya kullanılabilir kimlik doğrulayıcı istenen Passkey yöntemini desteklemiyor.';
    case 'SecurityError':
      return 'Güvenli bağlantı veya uygulama kaynağı doğrulanamadı. HTTPS veya localhost üzerinden açın.';
    default:
      return 'Giriş işlemi tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyin.';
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
    window.loginSupported = false;
    loginButton.disabled = true;
    supportMessage.dataset.state = 'error';
    supportMessage.closest('details').open = true;
    supportMessage.textContent = 'Bu tarayıcıda geçiş anahtarı kullanılamıyor.';
    platformMessage.textContent = secureContext
      ? 'Güncel bir tarayıcıyla yeniden deneyin.'
      : 'Uygulamayı HTTPS veya localhost üzerinden açın.';
    return;
  }

  window.loginSupported = true;
  loginButton.disabled = false;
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

loginButton.addEventListener('click', async () => {
  message.hidden = true;
  setBusy(true);
  try {
    const optionsResponse = await fetch('/api/auth/login/options', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',
    });
    const optionsResult = await readJsonResponse(optionsResponse);
    const authenticationResponse = await window.SimpleWebAuthnBrowser.startAuthentication({
      optionsJSON: optionsResult.options,
    });
    const verificationResponse = await fetch('/api/auth/login/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Authentication-CSRF': optionsResult.csrfToken,
      },
      body: JSON.stringify({ flowId: optionsResult.flowId, response: authenticationResponse }),
    });
    await readJsonResponse(verificationResponse);

    const sessionResponse = await fetch('/api/auth/session', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    const sessionResult = await readJsonResponse(sessionResponse);
    if (!sessionResult.authenticated) {
      throw new Error('Authenticated session doğrulanamadı.');
    }

    window.location.replace(nextPath);
  } catch (error) {
    showMessage(error?.status === 400 || error?.status === 409 || error?.status === 429
      ? error.message
      : errorMessage(error), 'error');
  } finally {
    setBusy(false);
  }
});

const endMessages = {
  kapatildi: 'Oturumunuz kapatıldı, yeniden giriş yapın.',
  'sona-erdi': 'Oturumunuz sona erdi, yeniden giriş yapın. Oturumlar 30 dakika hareketsizlikte veya 8 saat sonunda kapanır.',
};
const endReason = new URLSearchParams(location.search).get('durum');
if (Object.hasOwn(endMessages, endReason)) {
  showMessage(endMessages[endReason], 'info');
  history.replaceState(null, '', '/login.html' + keptChoice);
}

window.loginSupported = false;
checkBrowserSupport();
