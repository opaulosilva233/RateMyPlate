import { request } from './auth.js';

const ratingLabels = {
  overall: 'Nota geral', food: 'Comida', service: 'Serviço',
  atmosphere: 'Ambiente', valueForMoney: 'Relação qualidade/preço',
};
const dialog = document.querySelector('#review-editor');
const form = dialog?.querySelector('form');
const status = document.querySelector('#review-feedback');
let selected;

function localDate(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

if (form) {
  for (const [name, title] of Object.entries(ratingLabels)) {
    const label = document.createElement('label');
    label.textContent = title;
    const select = document.createElement('select');
    select.name = name;
    select.required = true;
    select.add(new Option('Selecionar nota', ''));
    for (let rating = 1; rating <= 5; rating++) select.add(new Option(rating + '/5', rating));
    label.append(select);
    form.querySelector('#review-ratings').append(label);
  }

  const cancel = dialog.querySelector('#review-cancel');
  cancel.onclick = () => dialog.close();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const values = new FormData(form);
    const ratings = Object.fromEntries(Object.keys(ratingLabels).map(name => [name, Number(values.get(name))]));
    const body = {
      visitDate: new Date(values.get('visitDate')).toISOString(),
      ratings,
      comment: values.get('comment').trim(),
      mealType: values.get('mealType').trim(),
      dishes: values.get('dishes').split(',').map(dish => dish.trim()).filter(Boolean),
    };
    if (values.get('pricePerPerson') !== '') body.pricePerPerson = Number(values.get('pricePerPerson'));
    const button = form.querySelector('[type=submit]');
    const error = form.querySelector('[role=status]');
    button.disabled = true;
    cancel.disabled = true;
    error.textContent = '';
    try {
      if (selected.review) {
        await request('/reviews/' + encodeURIComponent(selected.review._id), { method: 'PUT', body, authenticated: true });
      } else {
        await request('/reviews', { method: 'POST', body: { ...body, restaurantId: selected.restaurant._id }, authenticated: true });
      }
      const { refresh, review } = selected;
      dialog.close();
      status.textContent = review ? 'Avaliação atualizada.' : 'Visita registada.';
      await refresh();
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      button.disabled = false;
      cancel.disabled = false;
    }
  });
  dialog.addEventListener('cancel', event => {
    if (form.querySelector('[type=submit]').disabled) event.preventDefault();
  });
}

function openEditor(restaurant, nextRefresh, review) {
  selected = { restaurant, refresh: nextRefresh, review };
  form.reset();
  const fields = form.elements;
  fields.visitDate.max = localDate(Date.now());
  fields.visitDate.value = localDate(review?.visitDate ?? Date.now());
  fields.comment.value = review?.comment ?? '';
  fields.mealType.value = review?.mealType ?? '';
  fields.dishes.value = (review?.dishes ?? []).join(', ');
  fields.pricePerPerson.value = review?.pricePerPerson ?? '';
  for (const name of Object.keys(ratingLabels)) fields[name].value = review?.ratings?.[name] ?? '';
  form.querySelector('[role=status]').textContent = '';
  dialog.querySelector('h2').textContent = review ? 'Editar avaliação' : 'Registar nova visita';
  dialog.querySelector('#review-restaurant').textContent = restaurant?.name ?? '';
  dialog.showModal();
}

function action(parent, title, handler, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = title;
  button.className = className;
  button.addEventListener('click', () => handler(button));
  parent.append(button);
}

export function addReviewActions(card, review, user, refresh) {
  if (!form) return;
  const author = review.userId?._id ?? review.userId;
  const restaurant = review.restaurantId;
  const owns = author === user._id;
  const actions = document.createElement('div');
  actions.className = 'review-actions';
  if (restaurant?._id) action(actions, 'Registar nova visita', () => openEditor(restaurant, refresh), 'secondary-button');
  if (owns) action(actions, 'Editar avaliação', () => openEditor(restaurant, refresh, review), 'secondary-button');
  if (owns || user.role === 'admin') {
    action(actions, 'Apagar avaliação', async button => {
      if (!confirm('Queres apagar esta avaliação? Esta ação não pode ser desfeita.')) return;
      button.disabled = true;
      try {
        await request('/reviews/' + encodeURIComponent(review._id), { method: 'DELETE', authenticated: true });
        status.textContent = 'Avaliação apagada.';
        await refresh();
      } catch (failure) {
        status.textContent = failure.message;
      } finally {
        button.disabled = false;
      }
    }, 'secondary-button danger-button');
  }
  if (actions.childElementCount) card.append(actions);
}
