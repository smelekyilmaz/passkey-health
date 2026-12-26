const topbar = document.querySelector('.topbar');
const menu = document.querySelector('#menu');
const menuToggle = document.querySelector('#menu-toggle');
const accountMenu = document.querySelector('#account-menu');
const accountButton = document.querySelector('#account-button');
const accountPopup = document.querySelector('#account-popup');

function toggleMenu(open) {
  topbar.classList.toggle('open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
}

function toggleAccount(open) {
  accountPopup.hidden = !open;
  accountButton.setAttribute('aria-expanded', String(open));
}

function closeMenus() {
  toggleMenu(false);
  toggleAccount(false);
}

menuToggle.onclick = () => {
  const open = !topbar.classList.contains('open');
  closeMenus();
  toggleMenu(open);
};
accountButton.onclick = () => {
  const open = accountPopup.hidden;
  closeMenus();
  toggleAccount(open);
};
for (const link of topbar.querySelectorAll('nav a, #account-popup a')) link.addEventListener('click', closeMenus);

topbar.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const opener = !accountPopup.hidden ? accountButton : topbar.classList.contains('open') ? menuToggle : null;
  closeMenus();
  opener?.focus();
});
topbar.addEventListener('focusout', (event) => {
  if (event.relatedTarget && !accountMenu.contains(event.relatedTarget)) toggleAccount(false);
  if (event.relatedTarget && !topbar.contains(event.relatedTarget)) toggleMenu(false);
});
document.addEventListener('click', (event) => {
  if (!accountMenu.contains(event.target)) toggleAccount(false);
  if (!topbar.contains(event.target)) toggleMenu(false);
});
