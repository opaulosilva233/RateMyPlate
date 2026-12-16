const loginForm = document.querySelector('#login');
const registerForm = document.querySelector('#register');
const guest = document.querySelector('#guest');
const account = document.querySelector('#account');
const message = document.querySelector('#auth-message');
const logoutButton = document.querySelector('#logout');
const tokenKey = 'ratemyplate.token';
let token = sessionStorage.getItem(tokenKey);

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
  token = null;
  sessionStorage.removeItem(tokenKey);
  guest.hidden = false;
  account.hidden = true;
}

async function showAccount() {
  const user = await request('/auth/me', { authenticated: true });
  document.querySelector('#account-name').textContent = user.name;
  guest.hidden = true;
  account.hidden = false;
}

async function loadCategories() {
  const notice = document.querySelector('#categories-message');
  try {
    const categories = await request('/categories');
    if (categories.length < 2) {
      notice.textContent = 'São necessárias pelo menos duas cozinhas para criar conta.';
      return;
    }
    for (const select of registerForm.querySelectorAll('select')) {
      select.add(new Option('Escolhe uma cozinha', ''));
      for (const category of categories) select.add(new Option(category.name, category._id));
    }
    registerForm.querySelector('button').disabled = false;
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
