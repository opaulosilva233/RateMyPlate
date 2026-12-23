import { addIcon } from './icons.js';
import { request } from './auth.js';

const admin = document.querySelector('#admin');
const adminLink = document.querySelector('#admin-link');

function add(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

async function showAccounts(user) {
  const status = admin.querySelector('[role=status]');
  const list = admin.querySelector('#admin-accounts');
  try {
    const accounts = await request('/admin/users', { authenticated: true });
    list.replaceChildren();
    if (!accounts.length) status.textContent = 'Não há contas para mostrar.';
    for (const account of accounts) {
      const row = add(list, 'article', '');
      row.className = 'card admin-account';
      const identity = add(row, 'div', '');
      addIcon(add(identity, 'h3', account.name), 'user-round');
      const details = add(identity, 'p', '');
      const actions = add(row, 'div', '');
      actions.className = 'review-actions';

      function updateLabels() {
        details.textContent = '@' + account.username + ' · ' +
          (account.role === 'admin' ? 'Administrador' : 'Membro') + ' · ' +
          (account.active ? 'Conta ativa' : 'Conta inativa');
        role.textContent = account.role === 'admin' ? 'Tornar membro' : 'Tornar administrador';
        access.textContent = account.active ? 'Desativar' : 'Reativar';
        addIcon(role, account.role === 'admin' ? 'user-round' : 'lock-keyhole');
        addIcon(access, account.active ? 'user-round-x' : 'user-round-plus');
      }

      const role = add(actions, 'button', '');
      const access = add(actions, 'button', '');
      for (const button of [role, access]) {
        button.type = 'button';
        button.className = 'secondary-button';
        button.disabled = account._id === user._id;
      }

      async function change(endpoint, body, question) {
        if (!confirm(question + ' (@' + account.username + ')')) return;
        role.disabled = access.disabled = true;
        status.textContent = '';
        try {
          const updated = await request('/admin/users/' + encodeURIComponent(account._id) + '/' + endpoint, {
            method: 'PATCH', body, authenticated: true,
          });
          Object.assign(account, updated);
          updateLabels();
          status.textContent = 'Conta atualizada.';
        } catch (error) {
          status.textContent = error.message;
        } finally {
          role.disabled = access.disabled = false;
        }
      }

      role.onclick = () => change('role', { role: account.role === 'admin' ? 'user' : 'admin' }, 'Alterar o papel desta conta?');
      access.onclick = () => change('status', { active: !account.active }, 'Alterar o estado desta conta?');
      updateLabels();
    }
  } catch (error) {
    status.textContent = error.message;
  }
}

document.addEventListener('ratemyplate:session', ({ detail: user }) => {
  const isAdmin = user.role === 'admin';
  adminLink.hidden = !isAdmin;
  if (!admin) return;
  if (!isAdmin) {
    location.replace('/perfil');
    return;
  }
  adminLink.setAttribute('aria-current', 'page');
  admin.hidden = false;
  showAccounts(user);
});
