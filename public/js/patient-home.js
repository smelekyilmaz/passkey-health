const homeStatus = document.querySelector('#home-status');
const homeBody = document.querySelector('#home-body');
const homeNext = document.querySelector('#home-next');
const homeStats = document.querySelector('#home-stats');
const homeRequests = document.querySelector('#home-requests');
const homeFavorites = document.querySelector('#home-favorites');
const homeCalendar = document.querySelector('#home-calendar');

function clearHome() {
  homeBody.hidden = true;
  for (const id of ['#home-status', '#home-date', '#home-line']) document.querySelector(id).textContent = '';
  for (const node of [homeNext, homeStats, homeRequests, homeFavorites, homeCalendar]) node.replaceChildren();
}

// Hastanın giriş ekranı. Bütün sayılar sunucudan ve yalnızca oturumdaki hasta için gelir.
function createHome({ api, signal, openDetail, openList }) {
  let revision = 0;
  const calendar = createMiniCalendar(homeCalendar, { isDoctor: false, openDetail });

  function show(data, { requests, later, past }, favorites) {
    const line = requests.length ? `Onay bekleyen ${requests.length} randevu talebiniz var.`
      : later.length ? `Yaklaşan ${later.length} randevunuz var.`
        : 'Yaklaşan randevunuz yok. Size uyan saati seçerek randevu alabilirsiniz.';
    showWelcome('home', data.now, line);
    homeStats.replaceChildren(...visitStats({
      upcoming: later.length,
      pending: requests.length,
      completed: past.filter((item) => item.state === 'completed').length,
    }, openList, false));
    showNext(document.querySelector('#home-next-card'), homeNext, later[0], { isDoctor: false, openDetail });
    showLines(homeRequests, requests.slice(0, 3), { isDoctor: false, openDetail }, 'Onay bekleyen talebiniz yok.');
    homeFavorites.replaceChildren(...favorites.map((entry) => choiceCard(avatar(entry.name, entry.specialty), entry.name,
      [entry.specialty, entry.nextSlot ? 'En yakın: ' + slotLabel.format(entry.nextSlot) : 'Uygun saat yok'],
      () => openBooking(entry.id))));
    document.querySelector('#home-favorites-empty').hidden = favorites.length > 0;
    calendar.load(data);
    homeBody.hidden = false;
  }

  document.querySelector('#home-all').onclick = () => openList('upcoming');
  document.querySelector('#home-all-requests').onclick = () => openList('upcoming', 'pending');

  return {
    async load(data, lists) {
      const current = ++revision;
      homeStatus.className = homeBody.hidden ? 'loading' : '';
      homeStatus.textContent = 'Genel bakış yükleniyor…';
      try {
        const { favorites } = await api('/overview');
        if (current !== revision || signal.aborted) return;
        show(data, lists, favorites);
        homeStatus.className = '';
        homeStatus.textContent = '';
      } catch {
        if (current !== revision || signal.aborted) return;
        homeBody.hidden = true;
        homeStatus.className = 'error';
        homeStatus.textContent = 'Genel bakış alınamadı. Yenile düğmesini kullanın.';
      }
    },
  };
}
