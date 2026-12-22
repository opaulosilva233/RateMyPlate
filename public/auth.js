import { setupWishlist, wishlistLabel } from './wishlist.js';

const loginForm = document.querySelector('#login');
const registerForm = document.querySelector('#register');
const guest = document.querySelector('#guest');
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
const memberWishlist = document.querySelector('#member-wishlist');
const memberWishlistStatus = document.querySelector('#member-wishlist-status');
const memberWishlistEntries = document.querySelector('#member-wishlist-entries');
const visitDateFormat = new Intl.DateTimeFormat('pt-PT', { dateStyle: 'medium' });
const deactivateButton = document.querySelector('#deactivate');
const tokenKey = 'ratemyplate.token';
let token = sessionStorage.getItem(tokenKey);
let currentUser;
let categories = [];
const resetWishlist = setupWishlist(request, () => token);

async function request(path, { method = 'GET', body, authenticated = false } = {}) {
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

function showGuest() {
  currentUser = undefined;
  token = null;
  sessionStorage.removeItem(tokenKey);
  guest.hidden = false;
  account.hidden = true;
  passwordForm.reset();
  for (const details of account.querySelectorAll('details')) details.open = false;
  memberSelect.replaceChildren();
  memberProfile.textContent = '';
  memberHistory.hidden = true;
  memberWishlist.hidden = true;
  memberWishlistEntries.replaceChildren();
  resetWishlist();
}

async function showAccount() {
  setProfile(await request('/auth/me', { authenticated: true }));
  guest.hidden = true;
  account.hidden = false;
}

function setProfile(user) {
  currentUser = user;
  document.querySelector('#account-name').textContent = user.name;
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
    if (categories.length < 2) {
      notice.textContent = 'São necessárias pelo menos duas cozinhas para criar conta.';
      return;
    }
    for (const select of document.querySelectorAll('#register select, #profile select')) {
      select.add(new Option('Escolhe uma cozinha', ''));
      for (const category of categories) select.add(new Option(category.name, category._id));
    }
    registerForm.querySelector('button').disabled = false;
    if (currentUser) setProfile(currentUser);
  } catch {
    notice.textContent = 'Não foi possível carregar as cozinhas. Recarrega a página para tentar novamente.';
  }
}

registerForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { favoriteCuisine, leastFavoriteCuisine, ...details } = Object.fromEntries(new FormData(registerForm));
  if (favoriteCuisine === leastFavoriteCuisine) {
    message.textContent = 'Escolhe duas cozinhas diferentes.';
    return;
  }
  const button = registerForm.querySelector('button');
  button.disabled = true;
  try {
    await request('/auth/register', {
      method: 'POST', body: { ...details, preferences: { favoriteCuisine, leastFavoriteCuisine } },
    });
    registerForm.reset();
    registerForm.closest('details').open = false;
    loginForm.elements.email.value = details.email;
    loginForm.elements.password.focus();
    message.textContent = 'Conta criada. Já podes entrar.';
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

profileForm.addEventListener('submit', async (event) => {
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

passwordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = passwordForm.querySelector('button');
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

members.addEventListener('toggle', async () => {
  if (!members.open) return;
  const userId = currentUser._id;
  memberSelect.replaceChildren(new Option('Escolhe um membro', ''));
  memberProfile.textContent = '';
  memberHistory.hidden = true;
  try {
    const users = await request('/users', { authenticated: true });
    if (currentUser?._id !== userId || !members.open) return;
    memberSelect.replaceChildren(new Option('Escolhe um membro', ''));
    for (const user of users) memberSelect.add(new Option(user.username, user._id));
    memberSelect.value = userId;
    await showMember();
  } catch (error) {
    memberProfile.textContent = error.message;
  }
});

memberSelect.addEventListener('change', showMember);

async function showMember() {
  const id = memberSelect.value;
  memberProfile.textContent = '';
  memberHistory.hidden = true;
  memberWishlist.hidden = true;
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
    await Promise.all([showMemberHistory(id), showMemberWishlist(id)]);
  } catch (error) {
    if (memberSelect.value === id) memberProfile.textContent = error.message;
  }
}

async function showMemberWishlist(id) {
  memberWishlistEntries.replaceChildren();
  memberWishlistStatus.textContent = 'A carregar a wishlist…';
  memberWishlist.hidden = false;
  const session = token;
  try {
    const wishlist = await request(`/users/${id}/wishlist`, { authenticated: true });
    if (token !== session || memberSelect.value !== id) return;
    showList(memberWishlistEntries, wishlist.map(wishlistLabel), 'Sem restaurantes na wishlist.');
    memberWishlistStatus.textContent = '';
  } catch (error) {
    if (token === session && memberSelect.value === id) memberWishlistStatus.textContent = error.message;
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

deactivateButton.addEventListener('click', async () => {
  if (!confirm('Queres desativar a tua conta? As avaliações e visitas são mantidas.')) return;
  deactivateButton.disabled = true;
  try {
    await request(`/users/${currentUser._id}`, { method: 'DELETE', authenticated: true });
    showGuest();
    message.textContent = 'Conta desativada.';
  } catch (error) {
    message.textContent = error.message;
  } finally {
    deactivateButton.disabled = false;
  }
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('button');
  button.disabled = true;
  try {
    const session = await request('/auth/login', {
      method: 'POST', body: Object.fromEntries(new FormData(loginForm)),
    });
    token = session.token;
    await showAccount();
    sessionStorage.setItem(tokenKey, token);
    loginForm.reset();
    message.textContent = '';
  } catch (error) {
    showGuest();
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    await request('/auth/logout', { method: 'POST', authenticated: true });
  } catch {
    // Terminar a sessão local mesmo que o token tenha expirado ou o servidor esteja indisponível.
  } finally {
    showGuest();
    message.textContent = 'Sessão terminada.';
    logoutButton.disabled = false;
  }
});

if (token) {
  guest.hidden = true;
  showAccount().catch(() => {
    showGuest();
    message.textContent = 'Não foi possível recuperar a sessão. Entra novamente.';
  });
}
loadCategories();
