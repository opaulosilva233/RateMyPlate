const loginForm = document.querySelector('#login');
const registerForm = document.querySelector('#register');
const guest = document.querySelector('#guest');
const account = document.querySelector('#account');
const message = document.querySelector('#auth-message');
const logoutButton = document.querySelector('#logout');
const profileForm = document.querySelector('#profile');
const passwordForm = document.querySelector('#password');
const adminPanel = document.querySelector('#admin');
const adminMessage = document.querySelector('#admin-message');
const adminTable = document.querySelector('#admin-accounts tbody');
const refreshAccounts = document.querySelector('#refresh-accounts');
const moderation = document.querySelector('#moderation');
const refreshReviews = document.querySelector('#refresh-reviews');
const moderationMessage = document.querySelector('#moderation-message');
const moderationReviews = document.querySelector('#moderation-reviews');
const reviewPagination = document.querySelector('#review-pagination');
const previousReviews = document.querySelector('#previous-reviews');
const nextReviews = document.querySelector('#next-reviews');
const reviewPageLabel = document.querySelector('#review-page');
let reviewPage = 1;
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
  hideAdminPanel();
}

async function showAccount() {
  setProfile(await request('/auth/me', { authenticated: true }));
  guest.hidden = true;
  account.hidden = false;
}

function setProfile(user) {
  currentUser = user;
  if (user.role === 'admin') adminPanel.hidden = false;
  else hideAdminPanel();
  document.querySelector('#account-name').textContent = user.name;
  profileForm.elements.name.value = user.name;
  profileForm.elements.username.value = user.username;
  profileForm.elements.bio.value = user.bio;
  profileForm.elements.favoriteCuisine.value = user.preferences.favoriteCuisine;
  profileForm.elements.leastFavoriteCuisine.value = user.preferences.leastFavoriteCuisine;
}

function hideAdminPanel() {
  adminPanel.hidden = true;
  adminPanel.open = false;
  adminTable.replaceChildren();
  adminMessage.textContent = '';
  moderation.open = false;
  moderationReviews.replaceChildren();
  moderationMessage.textContent = '';
  reviewPage = 1;
  reviewPagination.hidden = true;
}

function handleAdminError(error, notice = adminMessage) {
  if (error.status === 401) {
    showGuest();
    message.textContent = 'Sessão inválida ou expirada. Entra novamente.';
  } else if (error.status === 403) {
    currentUser.role = 'user';
    hideAdminPanel();
    message.textContent = error.message;
  } else {
    notice.textContent = error.message;
  }
}

async function loadAccounts(successMessage = '') {
  if (adminPanel.hidden || refreshAccounts.disabled) return;
  const sessionToken = token;
  refreshAccounts.disabled = true;
  adminTable.replaceChildren();
  adminMessage.textContent = 'A carregar contas…';
  try {
    const accounts = await request('/admin/users', { authenticated: true });
    if (token !== sessionToken || adminPanel.hidden) return;
    for (const user of accounts) {
      const row = adminTable.insertRow();
      row.insertCell().textContent = `${user.name} (@${user.username})`;
      row.insertCell().textContent = user.role === 'admin' ? 'Administrador' : 'Membro';
      row.insertCell().textContent = user.active ? 'Ativa' : 'Inativa';
      const actions = row.insertCell();
      const statusAction = user.active ? 'Desativar' : 'Ativar';
      const roleAction = user.role === 'admin' ? 'Tornar membro' : 'Tornar admin';
      for (const [label, endpoint, body] of [
        [statusAction, 'status', { active: !user.active }],
        [roleAction, 'role', { role: user.role === 'admin' ? 'user' : 'admin' }],
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-label', `${label}: @${user.username}`);
        button.addEventListener('click', () => changeAccount(user, label, endpoint, body));
        actions.append(button);
      }
    }
    adminMessage.textContent = accounts.length ? successMessage : 'Não há contas para mostrar.';
  } catch (error) {
    if (token === sessionToken) handleAdminError(error);
  } finally {
    refreshAccounts.disabled = false;
  }
}

async function changeAccount(user, label, endpoint, body) {
  if (!confirm(`${label}: @${user.username}?`)) return;
  const sessionToken = token;
  const controls = adminPanel.querySelectorAll('button');
  for (const button of controls) button.disabled = true;
  adminMessage.textContent = 'A guardar alteração…';
  try {
    const updated = await request(`/admin/users/${user._id}/${endpoint}`, {
      method: 'PATCH', authenticated: true, body,
    });
    if (token !== sessionToken) return;
    if (updated._id === currentUser._id && !updated.active) {
      showGuest();
      message.textContent = 'A tua conta foi desativada.';
    } else if (updated._id === currentUser._id && updated.role !== 'admin') {
      setProfile(updated);
      message.textContent = 'A tua conta passou a membro.';
    } else {
      refreshAccounts.disabled = false;
      await loadAccounts('Conta atualizada.');
    }
  } catch (error) {
    if (token === sessionToken) handleAdminError(error);
  } finally {
    for (const button of controls) button.disabled = false;
  }
}

adminPanel.addEventListener('toggle', () => {
  if (adminPanel.open) loadAccounts();
});
refreshAccounts.addEventListener('click', () => loadAccounts());

async function loadReviews(page = reviewPage, successMessage = '') {
  if (adminPanel.hidden || refreshReviews.disabled) return;
  const sessionToken = token;
  refreshReviews.disabled = true;
  moderationReviews.replaceChildren();
  reviewPagination.hidden = true;
  moderationMessage.textContent = 'A carregar avaliações…';
  try {
    const result = await request(`/reviews?page=${page}`, { authenticated: true });
    if (token !== sessionToken || adminPanel.hidden) return;
    if (page > 1 && page > result.pages) {
      refreshReviews.disabled = false;
      return await loadReviews(Math.max(1, result.pages), successMessage);
    }
    const { items: reviews, pages } = result;
    reviewPage = result.page;
    for (const review of reviews) {
      const item = document.createElement('li');
      const summary = document.createElement('p');
      const date = visitDateFormat.format(new Date(review.visitDate));
      const restaurant = review.restaurantId?.name ?? review.restaurantId;
      const author = review.userId?.username ?? review.userId;
      summary.textContent = [date, restaurant, author, `${review.ratings.overall}/5`, review.comment]
        .filter(Boolean).join(' — ');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Remover avaliação';
      button.addEventListener('click', () => removeReview(review._id, button));
      item.append(summary, button);
      moderationReviews.append(item);
    }
    previousReviews.disabled = reviewPage <= 1;
    nextReviews.disabled = reviewPage >= pages;
    reviewPageLabel.textContent = `Página ${reviewPage} de ${pages}`;
    reviewPagination.hidden = pages <= 1;
    moderationMessage.textContent = [successMessage, reviews.length ? '' : 'Não há avaliações para moderar.']
      .filter(Boolean).join(' ');
  } catch (error) {
    if (token !== sessionToken || adminPanel.hidden) return;
    if (error.status === 404) moderationMessage.textContent = 'A API de avaliações ainda não está disponível.';
    else handleAdminError(error, moderationMessage);
  } finally {
    refreshReviews.disabled = false;
  }
}

async function removeReview(id, button) {
  if (refreshReviews.disabled || adminPanel.hidden) return;
  if (!confirm('Queres remover esta avaliação? Esta ação não pode ser desfeita.')) return;
  const sessionToken = token;
  button.disabled = true;
  refreshReviews.disabled = true;
  try {
    await request(`/reviews/${encodeURIComponent(id)}`, { method: 'DELETE', authenticated: true });
    if (token !== sessionToken || adminPanel.hidden) return;
    refreshReviews.disabled = false;
    await loadReviews(reviewPage, 'Avaliação removida.');
  } catch (error) {
    if (token === sessionToken && !adminPanel.hidden) handleAdminError(error, moderationMessage);
  } finally {
    button.disabled = false;
    refreshReviews.disabled = false;
  }
}

moderation.addEventListener('toggle', () => {
  if (moderation.open) loadReviews();
});
refreshReviews.addEventListener('click', () => loadReviews());
previousReviews.addEventListener('click', () => loadReviews(reviewPage - 1));
nextReviews.addEventListener('click', () => loadReviews(reviewPage + 1));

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
