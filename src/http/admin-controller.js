import { User, userRoles } from '../models/user.js';
import { updateAccountAccess } from './account-access.js';
import { HttpError } from './errors.js';

export async function listAccounts(_request, response) {
  response.json(await User.find().sort({ username: 1 }));
}

export async function updateStatus(request, response) {
  const { active } = request.body ?? {};
  if (typeof active !== 'boolean') {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Indica um estado válido.', ['active']);
  }
  response.json(await updateAccountAccess(request.params.id, { active }, request.auth.userId));
}

export async function updateRole(request, response) {
  const { role } = request.body ?? {};
  if (!userRoles.includes(role)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Indica um papel válido.', ['role']);
  }
  response.json(await updateAccountAccess(request.params.id, { role }, request.auth.userId));
}
