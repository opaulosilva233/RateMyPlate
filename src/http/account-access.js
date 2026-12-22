import { User } from '../models/user.js';
import { HttpError } from './errors.js';

let pendingUpdate = Promise.resolve();

export function updateAccountAccess(userId, changes, adminId) {
  // Serializa alterações de acesso neste processo, incluindo a desativação pelo perfil.
  const operation = pendingUpdate.then(async () => {
    if (adminId && !await User.exists({ _id: adminId, active: true, role: 'admin' })) {
      throw new HttpError(403, 'FORBIDDEN', 'Esta operação exige permissões de administrador.');
    }

    const user = await User.findById(userId);
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'Utilizador não encontrado.');

    const removesActiveAdmin = user.active && user.role === 'admin'
      && (changes.active === false || changes.role === 'user');
    if (removesActiveAdmin) {
      const otherAdmin = await User.exists({ _id: { $ne: user._id }, active: true, role: 'admin' });
      if (!otherAdmin) {
        throw new HttpError(409, 'LAST_ADMIN', 'Não podes desativar ou despromover o último administrador ativo.');
      }
    }
    if (Object.entries(changes).every(([field, value]) => user[field] === value)) return user;

    return User.findByIdAndUpdate(user._id, changes, { returnDocument: 'after', runValidators: true });
  });
  pendingUpdate = operation.catch(() => {});
  return operation;
}
