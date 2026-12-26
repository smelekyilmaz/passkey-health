const homeStatus = document.querySelector('#home-status');
const homeBody = document.querySelector('#home-body');
const homeGreeting = document.querySelector('#home-greeting');
const homeNext = document.querySelector('#home-next');
const homeCounts = document.querySelector('#home-counts');
const homeFavorites = document.querySelector('#home-favorites');

function clearHome() {
  homeBody.hidden = true;
  homeGreeting.textContent = '';
  homeStatus.textContent = '';
  for (const node of [homeNext, homeCounts, homeFavorites]) node.replaceChildren();
}

// Hastanın giriş ekranı. Bütün sayılar sunucudan ve yalnızca oturumdaki hasta için gelir.
function createHome({ api, signal, openDetail }) {
  let revision = 0;

  function show({ name, next, upcoming, pending, completed, favorites }) {
    homeGreeting.textContent = 'Merhaba, ' + name + '.';
    homeNext.replaceChildren(next
      ? overviewCard('clock', 'En yakın randevunuz', dateLabel.format(next.startsAt),
        next.doctor + ' · ' + next.specialty, () => openDetail(next.id))
      : overviewCard('clock', 'En yakın randevunuz', 'Yok', 'Planlanmış randevunuz yok', null));
    homeCounts.replaceChildren(monthTile('Yaklaşan', upcoming), monthTile('Onay bekleyen', pending), monthTile('Tamamlanan', completed));
    homeFavorites.replaceChildren(...favorites.map((entry) => choiceCard('user', entry.name,
      [entry.specialty, entry.nextSlot ? 'En yakın: ' + slotLabel.format(entry.nextSlot) : 'Uygun saat yok'],
      () => openBooking(entry.id))));
    document.querySelector('#home-favorites-empty').hidden = favorites.length > 0;
    homeBody.hidden = false;
  }

  return {
    async load() {
      const current = ++revision;
      homeStatus.className = '';
      homeStatus.textContent = 'Genel bakış yükleniyor…';
      try {
        const data = await api('/overview');
        if (current !== revision || signal.aborted) return;
        show(data);
        homeStatus.textContent = '';
      } catch {
        if (current !== revision || signal.aborted) return;
        clearHome();
        homeStatus.className = 'error';
        homeStatus.textContent = 'Genel bakış alınamadı. Yenile düğmesini kullanın.';
      }
    },
  };
}
