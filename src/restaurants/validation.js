import { Types } from 'mongoose';
import { HttpError } from '../http/errors.js';

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const ALLOWED_RESTAURANT_FIELDS = new Set([
  'name',
  'description',
  'address',
  'postalCode',
  'city',
  'country',
  'location',
  'categories',
  'priceRange',
  'phone',
  'website',
]);

const SORTABLE_FIELDS = new Set([
  'name',
  'createdAt',
  'averageRating',
  'reviewCount',
  'priceRange',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isObjectIdString(value) {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value) && Types.ObjectId.isValid(value);
}

function validationError(message) {
  return new HttpError(422, 'VALIDATION_ERROR', message);
}

function parseNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw validationError(`O campo "${fieldName}" tem de ser texto não vazio.`);
  }
  return value.trim();
}

function parseOptionalString(value, fieldName) {
  if (typeof value !== 'string') {
    throw validationError(`O campo "${fieldName}" tem de ser texto.`);
  }
  return value.trim();
}

function parseNullableString(value, fieldName) {
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw validationError(`O campo "${fieldName}" tem de ser texto ou null.`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseLocation(value) {
  if (!isPlainObject(value)) {
    throw validationError('O campo "location" tem de ser um objeto GeoJSON Point.');
  }

  const allowedKeys = Object.keys(value).every((key) => key === 'type' || key === 'coordinates');
  if (!allowedKeys) {
    throw validationError('O campo "location" aceita apenas "type" e "coordinates".');
  }

  if (value.type !== undefined && value.type !== 'Point') {
    throw validationError('O tipo de localização tem de ser "Point".');
  }

  const { coordinates } = value;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) {
    throw validationError('Indica coordenadas válidas na ordem [longitude, latitude].');
  }

  const [longitude, latitude] = coordinates;
  const validCoordinates = typeof longitude === 'number'
    && typeof latitude === 'number'
    && Number.isFinite(longitude)
    && Number.isFinite(latitude)
    && Math.abs(longitude) <= 180
    && Math.abs(latitude) <= 90;

  if (!validCoordinates) {
    throw validationError('Indica coordenadas válidas na ordem [longitude, latitude].');
  }

  return { type: 'Point', coordinates: [longitude, latitude] };
}

function parseCategories(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw validationError('Indica pelo menos uma categoria.');
  }

  const ids = value.map((item) => {
    if (!isObjectIdString(item)) {
      throw validationError('Todas as categorias têm de ser identificadores válidos.');
    }
    return item;
  });

  if (new Set(ids).size !== ids.length) {
    throw validationError('Não repitas categorias no mesmo restaurante.');
  }

  return ids.map((id) => new Types.ObjectId(id));
}

function parsePriceRange(value) {
  if (value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 4) {
    throw validationError('O campo "priceRange" tem de ser um número inteiro entre 1 e 4.');
  }
  return value;
}

function parsePositiveInteger(rawValue, fieldName, { min = 1, max = Number.MAX_SAFE_INTEGER, fallback }) {
  if (rawValue === undefined || rawValue === '') return fallback;
  if (typeof rawValue !== 'string' || !/^\d+$/.test(rawValue)) {
    throw validationError(`O parâmetro "${fieldName}" tem de ser um número inteiro.`);
  }
  const parsed = Number.parseInt(rawValue, 10);
  if (parsed < min || parsed > max) {
    throw validationError(`O parâmetro "${fieldName}" tem de estar entre ${min} e ${max}.`);
  }
  return parsed;
}

function ensureOnlyAllowedFields(body) {
  if (!isPlainObject(body)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'O corpo do pedido tem de ser um objeto JSON.');
  }

  const unexpected = Object.keys(body).filter((key) => !ALLOWED_RESTAURANT_FIELDS.has(key));
  if (unexpected.length > 0) {
    throw validationError(`Campos não permitidos: ${unexpected.join(', ')}.`);
  }
}

export function parseRestaurantId(rawId) {
  if (!isObjectIdString(rawId)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Identificador de restaurante inválido.');
  }
  return new Types.ObjectId(rawId);
}

export function parseCreateRestaurantInput(body) {
  ensureOnlyAllowedFields(body);

  const input = {
    name: parseNonEmptyString(body.name, 'name'),
    address: parseNonEmptyString(body.address, 'address'),
    city: parseNonEmptyString(body.city, 'city'),
    country: parseNonEmptyString(body.country, 'country'),
    location: parseLocation(body.location),
    categories: parseCategories(body.categories),
  };

  if (body.description !== undefined) {
    input.description = parseOptionalString(body.description, 'description');
  }
  if (body.postalCode !== undefined) {
    input.postalCode = parseOptionalString(body.postalCode, 'postalCode');
  }
  if (body.priceRange !== undefined) {
    const priceRange = parsePriceRange(body.priceRange);
    if (priceRange !== undefined) input.priceRange = priceRange;
  }
  if (body.phone !== undefined) {
    input.phone = parseNullableString(body.phone, 'phone');
  }
  if (body.website !== undefined) {
    input.website = parseNullableString(body.website, 'website');
  }

  return input;
}

export function parseUpdateRestaurantInput(body) {
  ensureOnlyAllowedFields(body);

  const input = {};

  if (body.name !== undefined) input.name = parseNonEmptyString(body.name, 'name');
  if (body.description !== undefined) input.description = parseOptionalString(body.description, 'description');
  if (body.address !== undefined) input.address = parseNonEmptyString(body.address, 'address');
  if (body.postalCode !== undefined) input.postalCode = parseOptionalString(body.postalCode, 'postalCode');
  if (body.city !== undefined) input.city = parseNonEmptyString(body.city, 'city');
  if (body.country !== undefined) input.country = parseNonEmptyString(body.country, 'country');
  if (body.location !== undefined) input.location = parseLocation(body.location);
  if (body.categories !== undefined) input.categories = parseCategories(body.categories);
  if (body.priceRange !== undefined) input.priceRange = parsePriceRange(body.priceRange);
  if (body.phone !== undefined) input.phone = parseNullableString(body.phone, 'phone');
  if (body.website !== undefined) input.website = parseNullableString(body.website, 'website');

  if (Object.keys(input).length === 0) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Indica pelo menos um campo para atualizar.');
  }

  return input;
}

export function parseRestaurantListQuery(query = {}) {
  const search = typeof query.search === 'string' && query.search.trim().length > 0
    ? query.search.trim()
    : null;

  const city = typeof query.city === 'string' && query.city.trim().length > 0
    ? query.city.trim()
    : null;

  let category = null;
  if (query.category !== undefined && query.category !== '') {
    if (typeof query.category !== 'string') {
      throw validationError('O parâmetro "category" é inválido.');
    }
    const rawCategory = query.category.trim();
    if (isObjectIdString(rawCategory)) {
      category = { type: 'id', value: new Types.ObjectId(rawCategory) };
    } else if (SLUG_PATTERN.test(rawCategory.toLowerCase())) {
      category = { type: 'slug', value: rawCategory.toLowerCase() };
    } else {
      throw validationError('O parâmetro "category" tem de ser um ID ou slug válido.');
    }
  }

  let priceRange = null;
  if (query.priceRange !== undefined && query.priceRange !== '') {
    priceRange = parsePositiveInteger(query.priceRange, 'priceRange', { min: 1, max: 4, fallback: null });
  }

  let minRating = null;
  if (query.minRating !== undefined && query.minRating !== '') {
    const parsedRating = Number(query.minRating);
    if (!Number.isFinite(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      throw validationError('O parâmetro "minRating" tem de ser um número entre 1 e 5.');
    }
    minRating = parsedRating;
  }

  let sortBy = 'createdAt';
  if (query.sortBy !== undefined && query.sortBy !== '') {
    if (typeof query.sortBy !== 'string' || !SORTABLE_FIELDS.has(query.sortBy)) {
      throw validationError('O parâmetro "sortBy" é inválido.');
    }
    sortBy = query.sortBy;
  }

  let order = sortBy === 'name' ? 'asc' : 'desc';
  if (query.order !== undefined && query.order !== '') {
    if (query.order !== 'asc' && query.order !== 'desc') {
      throw validationError('O parâmetro "order" tem de ser "asc" ou "desc".');
    }
    order = query.order;
  }

  const page = parsePositiveInteger(query.page, 'page', { min: 1, fallback: 1 });
  const limit = parsePositiveInteger(query.limit, 'limit', { min: 1, max: 100, fallback: 20 });

  return {
    search,
    city,
    category,
    priceRange,
    minRating,
    sortBy,
    order,
    page,
    limit,
  };
}

export function parseRestaurantReviewsQuery(query = {}) {
  const page = parsePositiveInteger(query.page, 'page', { min: 1, fallback: 1 });
  const limit = parsePositiveInteger(query.limit, 'limit', { min: 1, max: 100, fallback: 20 });

  let order = 'desc';
  if (query.order !== undefined && query.order !== '') {
    if (query.order !== 'asc' && query.order !== 'desc') {
      throw validationError('O parâmetro "order" tem de ser "asc" ou "desc".');
    }
    order = query.order;
  }

  return { page, limit, order };
}
