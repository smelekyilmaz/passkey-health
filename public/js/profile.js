const profile = document.querySelector('#profile');
const profileForm = document.querySelector('#profile-form');
const displayNameInput = document.querySelector('#display-name');
const emailInput = document.querySelector('#profile-email');
const profileFeedback = document.querySelector('#profile-feedback');
const profileAvatar = document.querySelector('#profile-avatar');
const avatarColors = document.querySelector('#avatar-colors');
const feeForm = document.querySelector('#fee-form');
const feeInput = document.querySelector('#fee');
const feeFeedback = document.querySelector('#fee-feedback');
const introForm = document.querySelector('#intro-form');
const experienceInput = document.querySelector('#experience');
const bioInput = document.querySelector('#bio');
const introFeedback = document.querySelector('#intro-feedback');
const colorNames = {
  teal: 'Turkuaz', blue: 'Mavi', violet: 'Mor', rose: 'Gül', orange: 'Turuncu', green: 'Yeşil', pink: 'Pembe', slate: 'Gri',
};
// Formların son kaydedilen değerleri, "Vazgeç" ve çıkış uyarısı bunlarla karşılaştırır.
const savedForms = new Map();
let accountUser;

avatarColors.append(...Object.entries(colorNames).map(([value, name]) => {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'avatar-color';
  input.value = value;
  const swatch = element('span', '', 'swatch tone-' + value);
  swatch.append(uiIcon('check'));
  label.append(input, swatch, element('span', name));
  return label;
}));

function formValues(form) {
  const values = {};
  for (const field of form.elements) {
    if (field.type === 'radio') {
      if (field.checked) values[field.name] = field.value;
    } else if (field.id) values[field.id] = field.value;
  }
  return values;
}

function isDirty(form) {
  const saved = savedForms.get(form);
  if (!saved) return false;
  return Object.entries(formValues(form)).some(([name, value]) => value !== saved[name]);
}

function hasUnsaved() {
  return [...savedForms.keys()].some(isDirty);
}

function showFormState(form) {
  form.querySelector('.unsaved').hidden = !isDirty(form);
  if (form === profileForm) showPreview();
}

function rememberForm(form) {
  savedForms.set(form, formValues(form));
  showFormState(form);
}

function resetForm(form) {
  for (const [name, value] of Object.entries(savedForms.get(form) ?? {})) {
    const field = form.elements[name];
    field.value = value;
  }
  showFormState(form);
}

// Kaydedilmemiş değişiklik varsa profil ekranından ayrılmadan önce sorar.
async function confirmLeave() {
  if (!hasUnsaved()) return true;
  const leave = await ask('Kaydedilmemiş değişiklikler var', 'Şimdi ayrılırsanız profilinizde yaptığınız değişiklikler kaybolur.', 'Kaydetmeden ayrıl', true);
  if (leave) [...savedForms.keys()].forEach(resetForm);
  return leave;
}

function setAvatar(node, name, color) {
  node.textContent = initials(name);
  node.className = 'avatar tone-' + color;
}

function showPreview() {
  const name = displayNameInput.value.trim() || accountUser.username;
  setAvatar(profileAvatar, name, formValues(profileForm)['avatar-color'] ?? 'teal');
  document.querySelector('#profile-name').textContent = name;
}

// Üst menü ve karşılama aynı bilgiden yazılır, kayıttan sonra hemen yenilenir.
function showIdentity() {
  const name = accountUser.displayName || accountUser.username;
  document.querySelector('#account-name').textContent = name;
  document.querySelector('#account-role').textContent = accountUser.username + ' · ' + (accountUser.role === 'doctor' ? 'Doktor' : 'Hasta');
  setAvatar(document.querySelector('#account-avatar'), name, accountUser.avatarColor);
  for (const id of ['#home-title', '#overview-title']) document.querySelector(id).textContent = 'Merhaba, ' + name;
}

function addProfileField(label, value) {
  profile.append(element('dt', label), element('dd', value));
}

async function saveProfileForm(form, feedback, path, csrfToken, body, onSaved) {
  if (form.inert) return;
  form.inert = true;
  feedback.className = '';
  feedback.textContent = 'Kaydediliyor…';
  try {
    const response = await fetch(path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(body),
    });
    if (response.status === 401) return leaveAccount(response);
    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.message || data.error?.message);
    }
    const text = await onSaved(response);
    rememberForm(form);
    showSuccess(feedback, text);
  } catch (error) {
    feedback.className = 'error';
    feedback.textContent = error.name === 'Error' && error.message ? error.message : 'Kaydedilemedi. Yeniden deneyin.';
  } finally {
    form.inert = false;
    feedback.focus();
  }
}

function fillProfile() {
  displayNameInput.value = accountUser.displayName ?? '';
  emailInput.value = accountUser.email;
  profileForm.elements['avatar-color'].value = accountUser.avatarColor;
}

function showProfile(user, csrfToken) {
  accountUser = user;
  const isDoctor = user.role === 'doctor';
  showIdentity();
  fillProfile();
  displayNameInput.required = isDoctor;
  document.querySelector('#display-name-hint').hidden = isDoctor;
  document.querySelector('#profile-role').textContent = isDoctor ? 'Doktor · ' + user.specialty : 'Hasta';
  profile.replaceChildren();
  addProfileField('Kullanıcı adı', user.username);
  addProfileField('Rol', isDoctor ? 'Doktor' : 'Hasta');
  if (isDoctor) addProfileField('Uzmanlık', user.specialty);
  document.querySelector('#locked-note').textContent = isDoctor
    ? 'Kullanıcı adı hesabınızı tanır ve Passkey kaydınıza yazılıdır. Rol ve uzmanlık doktor davetiyle belirlenir, randevu yetkilerini etkilediği için buradan değiştirilemez.'
    : 'Kullanıcı adı hesabınızı tanır ve Passkey kaydınıza yazılıdır. Rol, neleri görebileceğinizi belirlediği için buradan değiştirilemez.';
  feeInput.value = user.fee ?? '';
  experienceInput.value = user.experienceYears ?? '';
  bioInput.value = user.bio ?? '';
  savedForms.clear();
  rememberForm(profileForm);
  for (const form of [feeForm, introForm]) {
    form.hidden = !isDoctor;
    if (isDoctor) rememberForm(form);
  }
  for (const [form, feedback] of [[profileForm, profileFeedback], [feeForm, feeFeedback], [introForm, introFeedback]]) {
    feedback.className = '';
    feedback.textContent = '';
    form.oninput = () => {
      feedback.className = '';
      feedback.textContent = '';
      showFormState(form);
    };
    form.querySelector('.undo').onclick = () => {
      resetForm(form);
      feedback.className = '';
      feedback.textContent = '';
    };
  }

  profileForm.onsubmit = (event) => {
    event.preventDefault();
    saveProfileForm(profileForm, profileFeedback, '/api/auth/profile', csrfToken, {
      displayName: displayNameInput.value, email: emailInput.value, avatarColor: formValues(profileForm)['avatar-color'],
    }, async (response) => {
      Object.assign(accountUser, await response.json());
      fillProfile();
      showIdentity();
      return 'Profiliniz kaydedildi.';
    });
  };
  feeForm.onsubmit = (event) => {
    event.preventDefault();
    const fee = feeInput.value === '' ? null : Number(feeInput.value);
    saveProfileForm(feeForm, feeFeedback, '/api/appointments/fee', csrfToken, { fee },
      () => 'Muayene ücreti kaydedildi: ' + feeLabel(fee));
  };
  introForm.onsubmit = (event) => {
    event.preventDefault();
    const experienceYears = experienceInput.value === '' ? null : Number(experienceInput.value);
    saveProfileForm(introForm, introFeedback, '/api/doctor/profile', csrfToken, { experienceYears, bio: bioInput.value },
      async (response) => {
        bioInput.value = (await response.json()).bio ?? '';
        return 'Tanıtım kaydedildi.';
      });
  };
}

function clearProfile() {
  savedForms.clear();
  for (const form of [profileForm, feeForm, introForm]) form.reset();
  for (const id of ['#profile', '#account-name', '#account-role', '#account-avatar', '#profile-name', '#profile-avatar', '#profile-role', '#home-title', '#overview-title']) {
    document.querySelector(id).textContent = '';
  }
}

window.addEventListener('beforeunload', (event) => {
  if (!leaving && hasUnsaved()) event.preventDefault();
});
