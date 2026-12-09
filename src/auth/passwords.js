import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
const options = { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const encoding = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/;

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 1024) {
    throw new Error('A palavra-passe deve ter pelo menos 12 caracteres e até 1024 bytes.');
  }

  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64, options);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, passwordHash) {
  const match = encoding.exec(passwordHash);
  if (!match || typeof password !== 'string' || Buffer.byteLength(password) > 1024) return false;

  const salt = Buffer.from(match[1], 'hex');
  const expectedKey = Buffer.from(match[2], 'hex');
  const key = await deriveKey(password, salt, expectedKey.length, options);
  return timingSafeEqual(key, expectedKey);
}
