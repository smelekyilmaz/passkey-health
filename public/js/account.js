const message = document.querySelector('#status');
const logout = document.querySelector('#logout');

async function loadAccount() {
  logout.disabled = true;
  try {
    const response = await fetch('/api/auth/profile');
    if (response.status === 401) return location.replace('/login.html');
    if (!response.ok) throw new Error();
    const { user, csrfToken } = await response.json();
    message.textContent = user.username + ' · ' + (user.role === 'doctor' ? 'Doktor' : 'Hasta');
    loadPasskeys(csrfToken);
    loadAppointments(user.role, csrfToken);
    logout.onclick = async () => {
      logout.disabled = true;
      try {
        const result = await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrfToken },
        });
        if (result.ok || result.status === 401) return location.replace('/login.html');
        throw new Error();
      } catch {
        message.textContent = 'Çıkış doğrulanamadı. Sayfayı yenileyip tekrar deneyin.';
        logout.disabled = false;
      }
    };
  } catch {
    message.textContent = 'Hesap yüklenemedi. Sayfayı yenileyin.';
  }
}

window.addEventListener('pageshow', loadAccount);
window.addEventListener('pagehide', () => {
  message.textContent = '';
  logout.disabled = true;
});
