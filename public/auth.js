for (const toggle of document.querySelectorAll('.password-toggle')) {
  const field = document.getElementById(toggle.getAttribute('aria-controls'));
  const icon = toggle.querySelector('use');
  const label = toggle.getAttribute('aria-label').slice('Mostrar '.length);
  function setVisible(visible) {
    field.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-label', (visible ? 'Ocultar ' : 'Mostrar ') + label);
    icon.setAttribute('href', visible ? '/icons.svg#eye-off' : '/icons.svg#eye');
  }
  toggle.hidden = false;
  toggle.addEventListener('click', () => setVisible(field.type === 'password'));
  field.form.addEventListener('reset', () => setVisible(false));
}

const loginForm = document.querySelector('#login');
const registerForm = document.querySelector('#register');
const account = document.querySelector('#account');
const message = document.querySelector('#auth-message');
const logoutButton = document.querySelector('#logout');
const profileForm = document.querySelector('#profile');
const passwordForm = document.querySelector('#password');
const members = document.querySelector('#members');
const memberSelect = document.querySelector('#member');
const memberProfile = document.querySelector('#member-profile');
const memberHistory = document.querySelector('#member-history');
const historyStatus = document.querySelector('#history-status');
const memberVisits = document.querySelector('#member-visits');
const memberRestaurants = document.querySelector('#member-restaurants');
const visitDateFormat = new Intl.DateTimeFormat('pt-PT', { dateStyle: 'medium' });
const deactivateButton = document.querySelector('#deactivate');
const tokenKey = 'ratemyplate.token';
let token = sessionStorage.getItem(tokenKey);
let currentUser;
let categories = [];

export async function request(path, { method = 'GET', body, authenticated = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (authenticated) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api/v1${path}`, { method, headers, body: JSON.stringify(body) });
  if (response.status === 204) return;

  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error?.message ?? 'Não foi possível completar o pedido.');
    error.status = response.status;
    throw error;
  }
  return data;
}

const authPage = Boolean(loginForm || registerForm);
const next = new URLSearchParams(location.search).get('next');
const target = next && /^\/(?:$|\?|comunidade(?:\?|$)|administracao(?:\?|$)|perfil(?:\?|$)|avaliacoes(?:\?|$)|guardados(?:\?|$)|restaurantes\/[^/]+$)/.test(next)
  ? next : '/';

function goToLogin(preserveTarget = false) {
  sessionStorage.removeItem(tokenKey);
  const query = preserveTarget ? '?' + new URLSearchParams({ next: location.pathname + location.search }) : '';
  location.replace('/entrar' + query);
}

async function showAccount() {
  const user = await request('/auth/me', { authenticated: true });
  if (account) {
    setProfile(user);
    account.hidden = false;
  }
  document.querySelector('#navigation').hidden = false;
  if (logoutButton) logoutButton.hidden = false;
  document.dispatchEvent(new CustomEvent('ratemyplate:session', { detail: user }));
  if (members) {
    members.hidden = false;
    await loadCommunity(user._id);
  }
}

function setProfile(user) {
  currentUser = user;
  document.querySelector('#account-name').textContent = user.name;
  document.querySelector('#account-handle').textContent = '@' + user.username;
  document.querySelector('#account-initials').textContent = user.name.trim().split(/\s+/)
    .slice(0, 2).map(part => [...part][0]).join('').toLocaleUpperCase('pt-PT');
  profileForm.elements.name.value = user.name;
  profileForm.elements.username.value = user.username;
  profileForm.elements.bio.value = user.bio;
  profileForm.elements.favoriteCuisine.value = user.preferences.favoriteCuisine;
  profileForm.elements.leastFavoriteCuisine.value = user.preferences.leastFavoriteCuisine;
}

async function loadCategories() {
  const notice = document.querySelector('#categories-message');
  try {
    categories = await request('/categories');
    if (registerForm && categories.length < 2) {
      notice.textContent = 'São necessárias pelo menos duas cozinhas para criar conta.';
      return;
    }
    for (const select of document.querySelectorAll('#register select, #profile select')) {
      select.add(new Option('Escolhe uma cozinha', ''));
      for (const category of categories) select.add(new Option(category.name, category._id));
    }
    if (registerForm && categories.length >= 2) {
      registerForm.querySelector('[type=submit]').disabled = false;
      notice.textContent = '';
    }
    if (currentUser) setProfile(currentUser);
  } catch {
    (notice ?? message).textContent = 'Não foi possível carregar as cozinhas. Recarrega a página para tentar novamente.';
  }
}

registerForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { favoriteCuisine, leastFavoriteCuisine, ...details } = Object.fromEntries(new FormData(registerForm));
  if (favoriteCuisine === leastFavoriteCuisine) {
    message.textContent = 'Escolhe duas cozinhas diferentes.';
    return;
  }
  const button = registerForm.querySelector('[type=submit]');
  button.disabled = true;
  try {
    await request('/auth/register', {
      method: 'POST', body: { ...details, preferences: { favoriteCuisine, leastFavoriteCuisine } },
    });
    sessionStorage.setItem('ratemyplate.registeredEmail', details.email);
    location.replace('/entrar');
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

profileForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { favoriteCuisine, leastFavoriteCuisine, ...profile } = Object.fromEntries(new FormData(profileForm));
  if (favoriteCuisine === leastFavoriteCuisine) {
    message.textContent = 'Escolhe duas cozinhas diferentes.';
    return;
  }
  const userId = currentUser._id;
  const button = profileForm.querySelector('button');
  button.disabled = true;
  try {
    const user = await request(`/users/${userId}`, {
      method: 'PUT', authenticated: true,
      body: { ...profile, preferences: { favoriteCuisine, leastFavoriteCuisine } },
    });
    if (currentUser?._id !== userId) return;
    setProfile(user);
    message.textContent = 'Perfil atualizado.';
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

passwordForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = passwordForm.querySelector('[type=submit]');
  button.disabled = true;
  try {
    await request(`/users/${currentUser._id}/password`, {
      method: 'PATCH', authenticated: true, body: Object.fromEntries(new FormData(passwordForm)),
    });
    passwordForm.reset();
    message.textContent = 'Palavra-passe alterada.';
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

async function loadCommunity(userId) {
  memberProfile.textContent = 'A carregar membros?';
  memberSelect.disabled = true;
  try {
    const [users, cuisines] = await Promise.all([
      request('/users', { authenticated: true }),
      request('/categories').catch(() => []),
    ]);
    categories = cuisines;
    memberSelect.replaceChildren(new Option('Escolhe um membro', ''));
    for (const user of users) memberSelect.add(new Option(user.username, user._id));
    memberSelect.value = users.some(user => user._id === userId) ? userId : (users[0]?._id ?? '');
    memberSelect.disabled = !users.length;
    if (users.length) await showMember();
    else memberProfile.textContent = 'Ainda não há membros para mostrar.';
  } catch (error) {
    memberProfile.textContent = error.message;
  }
}

memberSelect?.addEventListener('change', showMember);

async function showMember() {
  const id = memberSelect.value;
  memberProfile.textContent = '';
  memberHistory.hidden = true;
  if (!id) return;
  try {
    const user = await request(`/users/${id}`, { authenticated: true });
    if (memberSelect.value !== id) return;
    const favorite = categories.find((category) => category._id === user.preferences.favoriteCuisine);
    const leastFavorite = categories.find((category) => category._id === user.preferences.leastFavoriteCuisine);
    memberProfile.textContent = [
      `${user.name} (@${user.username})`,
      user.bio,
      favorite && `Cozinha favorita: ${favorite.name}`,
      leastFavorite && `Cozinha menos favorita: ${leastFavorite.name}`,
    ].filter(Boolean).join('\n');
    await showMemberHistory(id);
  } catch (error) {
    if (memberSelect.value === id) memberProfile.textContent = error.message;
  }
}

async function showMemberHistory(id) {
  memberVisits.replaceChildren();
  memberRestaurants.replaceChildren();
  historyStatus.textContent = 'A carregar o histórico…';
  memberHistory.hidden = false;
  const path = `/users/${id}`;
  const options = { authenticated: true };

  try {
    const [visits, reviews, restaurants] = await Promise.all([
      request(`${path}/visits`, options),
      request(`${path}/reviews`, options),
      request(`${path}/restaurants`, options),
    ]);
    if (memberSelect.value !== id) return;

    const reviewsById = new Map(reviews.map((review) => [review._id, review]));
    const visitLabels = visits.map((visit) => {
      const date = visitDateFormat.format(new Date(visit.visitDate));
      const restaurant = visit.restaurant?.name ?? 'Restaurante indisponível';
      const comment = reviewsById.get(visit._id)?.comment;
      const summary = `${date} — ${restaurant} — ${visit.rating}/5`;
      return comment ? `${summary}: ${comment}` : summary;
    });

    showList(memberVisits, visitLabels, 'Sem visitas registadas.');
    showList(memberRestaurants, restaurants.map((restaurant) => restaurant.name), 'Nenhum restaurante criado.');
    historyStatus.textContent = '';
  } catch (error) {
    if (memberSelect.value === id) historyStatus.textContent = error.message;
  }
}

function showList(list, labels, emptyMessage) {
  const items = labels.length ? labels : [emptyMessage];
  list.replaceChildren();
  for (const label of items) {
    const item = document.createElement('li');
    item.textContent = label;
    list.append(item);
  }
}

deactivateButton?.addEventListener('click', async () => {
  if (!confirm('Queres desativar a tua conta? As avaliações e visitas são mantidas.')) return;
  deactivateButton.disabled = true;
  try {
    await request(`/users/${currentUser._id}`, { method: 'DELETE', authenticated: true });
    goToLogin();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    deactivateButton.disabled = false;
  }
});

loginForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('[type=submit]');
  button.disabled = true;
  try {
    const session = await request('/auth/login', {
      method: 'POST', body: Object.fromEntries(new FormData(loginForm)),
    });
    sessionStorage.setItem(tokenKey, session.token);
    location.replace(target);
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

logoutButton?.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    await request('/auth/logout', { method: 'POST', authenticated: true });
  } catch {
    // Terminar a sessão local mesmo que o token tenha expirado ou o servidor esteja indisponível.
  } finally {
    goToLogin();
  }
});

if (loginForm) {
  const registeredEmail = sessionStorage.getItem('ratemyplate.registeredEmail');
  if (registeredEmail) {
    sessionStorage.removeItem('ratemyplate.registeredEmail');
    loginForm.elements.email.value = registeredEmail;
    message.textContent = 'Conta criada. Já podes entrar.';
    loginForm.elements.password.focus();
  }
}

if (!authPage) {
  if (token) showAccount().catch(() => goToLogin(true));
  else goToLogin(true);
}
if (registerForm || profileForm) loadCategories();
