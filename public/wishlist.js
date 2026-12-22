export function setupWishlist(request, getToken) {
  const panel = document.querySelector('#wishlist');
  const addForm = document.querySelector('#wishlist-add');
  const select = addForm.elements.restaurantId;
  const addButton = addForm.querySelector('button');
  const catalogStatus = document.querySelector('#wishlist-catalog-status');
  const status = document.querySelector('#wishlist-status');
  const entries = document.querySelector('#wishlist-entries');
  const template = document.querySelector('#wishlist-entry');
  const options = { authenticated: true };

  function reset() {
    entries.replaceChildren();
    select.replaceChildren();
    addButton.disabled = true;
    status.textContent = '';
    catalogStatus.textContent = '';
  }

  async function loadCatalog(session) {
    try {
      const catalog = await request('/restaurants', options);
      if (getToken() !== session || !panel.open) return;
      const restaurants = Array.isArray(catalog) ? catalog : catalog.items ?? catalog.restaurants ?? [];
      select.replaceChildren(new Option('Escolhe um restaurante', ''));
      for (const restaurant of restaurants) select.add(new Option(restaurant.name, restaurant._id));
      addButton.disabled = restaurants.length === 0;
      catalogStatus.textContent = restaurants.length ? '' : 'Sem restaurantes disponíveis no catálogo.';
    } catch (error) {
      if (getToken() !== session || !panel.open) return;
      catalogStatus.textContent = error.status === 404 ? 'O catálogo ainda não está disponível.' : error.message;
    }
  }

  async function loadEntries(session) {
    const wishlist = await request('/wishlist', options);
    if (getToken() !== session || !panel.open) return;
    entries.replaceChildren();
    if (!wishlist.length) entries.textContent = 'Ainda não guardaste restaurantes.';
    for (const entry of wishlist) {
      const form = template.content.firstElementChild.cloneNode(true);
      form.querySelector('h3').textContent = entry.restaurantName ?? 'Restaurante indisponível';
      form.elements.priority.value = entry.priority;
      form.elements.notes.value = entry.notes;
      const path = `/wishlist/${entry._id}`;
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(form));
        changeEntry(form, path, { method: 'PUT', body }, 'Alterações guardadas.');
      });
      form.querySelector('.wishlist-remove').addEventListener('click', () => {
        changeEntry(form, path, { method: 'DELETE' }, 'Restaurante removido.');
      });
      entries.append(form);
    }
  }

  async function changeEntry(form, path, change, success) {
    const session = getToken();
    const buttons = form.querySelectorAll('button');
    for (const button of buttons) button.disabled = true;
    try {
      await request(path, { ...options, ...change });
      if (getToken() !== session) return;
      status.textContent = success;
      if (change.method !== 'PUT') await loadEntries(session);
    } catch (error) {
      if (getToken() === session) status.textContent = error.message;
    } finally {
      if (getToken() === session) {
        for (const button of buttons) button.disabled = false;
      }
    }
  }

  panel.addEventListener('toggle', async () => {
    if (!panel.open || !getToken()) return;
    reset();
    const session = getToken();
    loadCatalog(session);
    try {
      await loadEntries(session);
    } catch (error) {
      if (getToken() === session) status.textContent = error.message;
    }
  });

  addForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(addForm));
    changeEntry(addForm, '/wishlist', { method: 'POST', body }, 'Restaurante guardado.');
  });

  return reset;
}

export function wishlistLabel(entry) {
  const priorities = { low: 'Baixa', medium: 'Média', high: 'Alta' };
  const name = entry.restaurantName ?? 'Restaurante indisponível';
  const summary = `${name} — Prioridade: ${priorities[entry.priority]}`;
  return entry.notes ? `${summary} — ${entry.notes}` : summary;
}
