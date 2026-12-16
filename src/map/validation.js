import { HttpError } from '../http/errors.js';

const ALLOWED_PREFERENCES = new Set(['favorite', 'excludeLeastFavorite']);

function validationError(message) {
  return new HttpError(422, 'VALIDATION_ERROR', message);
}

function parseRequiredFiniteNumber(rawValue, fieldName, { min, max, exclusiveMin = false }) {
  if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
    throw validationError(`O parâmetro "${fieldName}" é obrigatório e tem de ser numérico.`);
  }

  const parsed = Number(rawValue.trim());
  if (!Number.isFinite(parsed)) {
    throw validationError(`O parâmetro "${fieldName}" tem de ser um número válido.`);
  }

  const belowMin = exclusiveMin ? parsed <= min : parsed < min;
  if (belowMin || parsed > max) {
    const bound = exclusiveMin ? `maior que ${min} e até ${max}` : `entre ${min} e ${max}`;
    throw validationError(`O parâmetro "${fieldName}" tem de ser ${bound}.`);
  }

  return parsed;
}

function parseOptionalPreference(rawValue) {
  if (rawValue === undefined || rawValue === '') return null;
  if (typeof rawValue !== 'string' || !ALLOWED_PREFERENCES.has(rawValue)) {
    throw validationError('O parâmetro "preference" tem de ser "favorite" ou "excludeLeastFavorite".');
  }
  return rawValue;
}

function parseOptionalLimit(rawValue, { min = 1, max = 100, fallback = 20 } = {}) {
  if (rawValue === undefined || rawValue === '') return fallback;
  if (typeof rawValue !== 'string' || !/^\d+$/.test(rawValue.trim())) {
    throw validationError('O parâmetro "limit" tem de ser um número inteiro.');
  }

  const parsed = Number.parseInt(rawValue.trim(), 10);
  if (parsed < min || parsed > max) {
    throw validationError(`O parâmetro "limit" tem de estar entre ${min} e ${max}.`);
  }
  return parsed;
}

export function parseMapRestaurantsQuery(query = {}) {
  return {
    preference: parseOptionalPreference(query.preference),
  };
}

export function parseNearbyQuery(query = {}) {
  const lat = parseRequiredFiniteNumber(query.lat, 'lat', { min: -90, max: 90 });
  const lng = parseRequiredFiniteNumber(query.lng, 'lng', { min: -180, max: 180 });
  const radiusKm = parseRequiredFiniteNumber(query.radiusKm, 'radiusKm', {
    min: 0,
    max: 100,
    exclusiveMin: true,
  });
  const limit = parseOptionalLimit(query.limit, { min: 1, max: 100, fallback: 20 });
  const preference = parseOptionalPreference(query.preference);

  return {
    lat,
    lng,
    radiusKm,
    limit,
    preference,
  };
}
