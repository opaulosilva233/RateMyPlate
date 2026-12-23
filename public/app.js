import { addIcon } from './icons.js';
import './admin.js';
import { addReviewActions } from './review-actions.js';
import { request } from './auth.js';

const params = new URLSearchParams(location.search);
const page = document.body.dataset.page;
const restaurantId = page === 'restaurant' ? location.pathname.split('/')[2] : null;
const destinations = {
  reviews: { endpoint: '/reviews', empty: 'Ainda não há avaliações.' },
  saved: { endpoint: '/wishlist', empty: 'Ainda não guardaste nenhum restaurante.' },
};
const destination = destinations[page] ?? {
  endpoint: '/restaurants', empty: 'Não encontrámos restaurantes.',
};
const nav = document.querySelector('#navigation');
const catalog = document.querySelector('#catalog');
const heading = document.querySelector('#page-title');
const status = document.querySelector('#catalog-status');
const results = document.querySelector('#catalog-results');
const pagination = document.querySelector('#catalog-pages');
const search = document.querySelector('#catalog-search');
const term = params.get('q') ?? '';
const currentPage = Number(params.get('p')) || 1;

function element(tag, label, parent) {
  const node = document.createElement(tag);
  node.textContent = label;
  parent.append(node);
  return node;
}

function restaurantLink(parent, id, label) {
  const link = element('a', label, parent);
  link.href = '/restaurantes/' + encodeURIComponent(id);
  return link;
}

function renderRestaurant(restaurant, parent, detail = false) {
  const card = element('article', '', parent);
  card.className = 'card';
  if (!detail) restaurantLink(element('h2', '', card), restaurant._id, restaurant.name);
  const meta = [detail && restaurant.address, restaurant.city, restaurant.priceRange && '€'.repeat(restaurant.priceRange)].filter(Boolean);
  if (meta.length) addIcon(element('p', meta.join(' · '), card), 'map-pin');
  const rating = element('p', restaurant.averageRating == null ? 'Sem avaliações' :
    Number(restaurant.averageRating).toLocaleString('pt-PT') + ' · ' + restaurant.reviewCount + ' visitas', card);
  rating.className = 'rating';
  if (restaurant.averageRating != null) addIcon(rating, 'star');
  if (detail && restaurant.description) element('p', restaurant.description, card);
}

function renderReview(review, parent, showRestaurant, user) {
  const card = element('article', '', parent);
  card.className = 'card review-card';
  const header = element('header', '', card);
  const identity = element('div', '', header);
  const author = review.author?.name ?? review.user?.name ?? review.userId?.name ?? 'Membro';
  const restaurant = review.restaurant ?? review.restaurantId;
  const id = restaurant?._id ?? restaurant;
  const title = element('h3', '', identity);
  if (showRestaurant && id) restaurantLink(title, id, restaurant?.name ?? 'Ver restaurante');
  else title.textContent = author;

  const meta = element('p', showRestaurant ? author : '', identity);
  meta.className = 'review-byline';
  const date = new Date(review.visitDate);
  if (Number.isFinite(date.getTime())) {
    if (showRestaurant) meta.append(' · ');
    const time = element('time', date.toLocaleDateString('pt-PT', {dateStyle: 'medium'}), meta);
    time.dateTime = date.toISOString();
  }

  if (review.ratings?.overall != null) {
    const score = element('p', review.ratings.overall + '/5', header);
    score.className = 'review-score';
    addIcon(score, 'star');
  }
  if (review.comment) element('blockquote', review.comment, card);
  const details = [review.mealType, Number.isFinite(review.pricePerPerson)
    ? new Intl.NumberFormat('pt-PT', {style: 'currency', currency: 'EUR'}).format(review.pricePerPerson) + ' / pessoa'
    : null].filter(Boolean);
  if (details.length) element('p', details.join(' · '), card).className = 'review-byline';
  if (page === 'reviews') addReviewActions(card, review, user, () => loadCatalog(user));
}

function addPagination(totalPages) {
  for (const [label, target] of [['Anterior', currentPage - 1], ['Seguinte', currentPage + 1]]) {
    if (target < 1 || target > totalPages) continue;
    const url = new URL(location.href);
    url.searchParams.set('p', target);
    const link = element('a', label, pagination);
    link.href = url.href;
    addIcon(link, target < currentPage ? 'arrow-left' : 'arrow-right');
  }
}

async function loadCatalog(user) {
  results.replaceChildren();
  pagination.replaceChildren();
  catalog.hidden = false;
  if (search) search.elements.q.value = term;
  status.textContent = 'A carregar…';
  let restaurantLoaded = false;

  try {
    const query = new URLSearchParams({ page: currentPage });
    if (term && !restaurantId && page === 'explore') query.set('search', term);
    if (page === 'reviews' && params.has('minhas')) query.set('userId', user._id);
    const endpoint = restaurantId ? '/restaurants/' + encodeURIComponent(restaurantId) : destination.endpoint;
    if (restaurantId) {
      const restaurant = await request(endpoint, { authenticated: true });
      restaurantLoaded = true;
      heading.textContent = restaurant.name;
      const back = element('a', 'Explorar restaurantes', results);
      back.href = '/';
      addIcon(back, 'arrow-left');
      renderRestaurant(restaurant, results, true);
      element('h2', 'Avaliações deste restaurante', results);
    }
    const data = await request((restaurantId ? endpoint + '/reviews' : endpoint) + '?' + query, { authenticated: true });
    const items = data.items ?? data;
    const list = element('div', '', results);
    if (page === 'reviews' || restaurantId) list.classList.add('review-grid');
    if (page === 'saved') list.className = 'saved-list';
    if (!restaurantId && page === 'explore') list.className = 'restaurant-grid';
    for (const item of items) {
      if (restaurantId || page === 'reviews') renderReview(item, list, !restaurantId, user);
      else if (page === 'saved') {
        const restaurant = item.restaurant ?? item.restaurantId;
        if (restaurant) {
          const card = element('article', '', list);
          card.className = 'card';
          restaurantLink(element('h2', '', card), restaurant._id ?? restaurant, restaurant.name ?? 'Ver restaurante');
          const priorities = { low: 'Baixa', medium: 'Média', high: 'Alta' };
          if (Object.hasOwn(priorities, item.priority)) element('p', 'Prioridade: ' + priorities[item.priority], card);
          if (item.notes) element('p', item.notes, card);
        }
      } else renderRestaurant(item, list);
    }
    addPagination(data.pagination?.totalPages ?? 0);
    status.dataset.state = 'empty';
    const empty = restaurantId ? 'Este restaurante ainda não foi avaliado.' : destination.empty;
    if (restaurantId && !items.length) element('p', empty, list);
    status.textContent = items.length || restaurantId ? '' : empty;
    if (status.textContent) addIcon(status, 'inbox');
  } catch (error) {
    const unavailable = page === 'saved' && !restaurantId ? 'Os guardados ainda não estão disponíveis nesta versão.'
      : (page === 'reviews' || restaurantLoaded) ? 'As avaliações ainda não estão disponíveis nesta versão.'
      : restaurantId && error.status === 404 ? 'Não encontrámos este restaurante ou o catálogo ainda não está disponível.'
      : 'O catálogo de restaurantes ainda não está disponível nesta versão.';
    const message = error.status === 404 ? unavailable : error.message;
    status.dataset.state = 'unavailable';
    if (restaurantLoaded) {
      status.textContent = '';
      const notice = element('p', message, results);
      notice.className = 'catalog-notice';
      notice.setAttribute('role', 'status');
      addIcon(notice, 'circle-alert');
    } else {
      status.textContent = message;
      addIcon(status, 'circle-alert');
    }
  }
}

document.addEventListener('ratemyplate:session', event => {
  const active = restaurantId ? '/' : location.pathname;
  nav.querySelector('[href="' + active + '"]')?.setAttribute('aria-current', 'page');
  if (page === 'reviews') {
    const filter = params.has('minhas') ? '/avaliacoes?minhas=1' : '/avaliacoes';
    document.querySelector('.review-filters a[href="' + filter + '"]').setAttribute('aria-current', 'page');
  }
  if (catalog) loadCatalog(event.detail);
});
