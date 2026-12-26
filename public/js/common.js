const feeNumber = new Intl.NumberFormat('tr-TR');

const departmentLooks = {
  kardiyoloji: ['heart', 'rose'],
  dahiliye: ['stethoscope', 'teal'],
  'göz hastalıkları': ['eye', 'blue'],
  'kulak burun boğaz': ['ear', 'amber'],
  ortopedi: ['bone', 'indigo'],
  dermatoloji: ['skin', 'orange'],
  'çocuk sağlığı': ['child', 'green'],
  nöroloji: ['brain', 'violet'],
  'kadın hastalıkları ve doğum': ['female', 'pink'],
  üroloji: ['kidney', 'cyan'],
  psikiyatri: ['mind', 'plum'],
  'fizik tedavi ve rehabilitasyon': ['therapy', 'olive'],
};

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function uiIcon(name, file = 'icons') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `/images/${file}.svg#${name}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

// Boş ekranların küçük çizimleri.
function emptyArt(name) {
  const art = uiIcon(name, 'empty');
  art.setAttribute('class', 'empty-art');
  return art;
}

// Listede olmayan bölümler de ortak bir ikon ve renk alır.
function departmentLook(name) {
  const [icon, tone] = departmentLooks[name.toLocaleLowerCase('tr')] ?? ['cross', 'slate'];
  return { icon, tone };
}

function toneIcon(icon, tone) {
  const box = element('span', '', 'tone-icon tone-' + tone);
  box.append(uiIcon(icon));
  return box;
}

function initials(name) {
  const words = name.split(/[\s.]+/).filter((word) => word && !/^(dr|doç|prof|uzm|op|dt)$/i.test(word));
  const letters = words.length > 1 ? [words[0], words.at(-1)] : words.slice(0, 1);
  return letters.map((word) => [...word][0].toLocaleUpperCase('tr')).join('') || '•';
}

function avatar(name, department) {
  const mark = element('span', initials(name), 'avatar tone-' + departmentLook(department).tone);
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

// Bölümü olmayan kişilerde renk addan üretilir, aynı ad her ekranda aynı rengi alır.
const personTones = ['teal', 'blue', 'violet', 'rose', 'orange', 'green', 'pink', 'indigo'];
function personAvatar(name) {
  const total = [...name].reduce((sum, letter) => sum + letter.codePointAt(0), 0);
  const mark = element('span', initials(name), 'avatar tone-' + personTones[total % personTones.length]);
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

function feeLabel(fee) {
  if (fee === null) return 'Ücret belirtilmedi';
  return fee === 0 ? 'Ücretsiz' : feeNumber.format(fee) + ' TL';
}

function iconText(icon, text, className) {
  const node = element('span', '', className);
  node.append(uiIcon(icon), text);
  return node;
}
