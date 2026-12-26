const securityFacts = document.querySelector('#security-facts');
const securityStatus = document.querySelector('#security-status');
const securityAdvice = document.querySelector('#security-advice');
let securityRevision = 0;

function clearSecurityCard() {
  securityRevision += 1;
  securityFacts.replaceChildren();
  securityStatus.textContent = '';
  securityAdvice.hidden = true;
}

// Yalnızca sunucudaki sayılar gösterilir, hesabın ne kadar güvenli olduğu yorumlanmaz.
async function loadSecurityCard() {
  const current = ++securityRevision;
  try {
    const response = await fetch('/api/auth/security');
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) throw new Error();
    const { passkeys, otherSessions, lastLoginAt } = await response.json();
    if (current !== securityRevision) return;
    securityFacts.replaceChildren(
      monthTile('Passkey sayısı', passkeys),
      monthTile('Yedek Passkey', passkeys > 1 ? 'Var' : 'Yok'),
      monthTile('Diğer açık oturum', otherSessions),
      monthTile('Son giriş', lastLoginAt === null ? 'Kayıt yok' : dateLabel.format(lastLoginAt)),
    );
    securityAdvice.hidden = passkeys !== 1;
    securityStatus.textContent = '';
  } catch {
    if (current !== securityRevision) return;
    clearSecurityCard();
    securityStatus.textContent = 'Hesap güvenliği bilgisi alınamadı. Sayfayı yenileyin.';
  }
}

window.addEventListener('pagehide', clearSecurityCard);
