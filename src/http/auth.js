import jwt from 'jsonwebtoken';
import { isObjectIdOrHexString } from 'mongoose';
import { readAccessToken } from '../auth/tokens.js';
import { User } from '../models/user.js';
import { HttpError } from './errors.js';

function unauthenticated() {
  return new HttpError(401, 'UNAUTHENTICATED', 'Sessão inválida ou expirada.');
}

export function createRequireAuth(jwtSecret) {
  return async function requireAuth(request, _response, next) {
    const token = /^Bearer (\S+)$/i.exec(request.get('authorization') ?? '')?.[1];
    if (!token) throw unauthenticated();

    let claims;
    try {
      claims = readAccessToken(token, jwtSecret);
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) throw unauthenticated();
      throw error;
    }

    if (!isObjectIdOrHexString(claims.sub)) throw unauthenticated();
    const user = await User.findOne({ _id: claims.sub, active: true }).select('role').lean();
    if (!user) throw unauthenticated();

    request.auth = { userId: user._id.toString(), role: user.role };
    next();
  };
}

export function requireAdmin(request, _response, next) {
  if (!request.auth) return next(unauthenticated());
  if (request.auth.role !== 'admin') {
    return next(new HttpError(403, 'FORBIDDEN', 'Esta operação exige permissões de administrador.'));
  }
  return next();
}
