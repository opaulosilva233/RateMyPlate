import jwt from 'jsonwebtoken';

const issuer = 'ratemyplate';
const audience = 'ratemyplate-api';
const algorithm = 'HS256';

export function createAccessToken(userId, secret) {
  return jwt.sign({}, secret, {
    subject: String(userId),
    algorithm,
    issuer,
    audience,
    expiresIn: '1h',
  });
}

export function readAccessToken(token, secret) {
  return jwt.verify(token, secret, { algorithms: [algorithm], issuer, audience });
}
