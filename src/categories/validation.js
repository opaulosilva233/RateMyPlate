import { Types } from 'mongoose';
import { HttpError } from '../http/errors.js';

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const ALLOWED_CATEGORY_FIELDS = new Set([
  'name',
  'slug',
  'description',
  'icon',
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

function ensureOnlyAllowedFields(body) {
  if (!isPlainObject(body)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'O corpo do pedido tem de ser um objeto JSON.');
  }

  const unexpected = Object.keys(body).filter((key) => !ALLOWED_CATEGORY_FIELDS.has(key));
  if (unexpected.length > 0) {
    throw validationError(`Campos não permitidos: ${unexpected.join(', ')}.`);
  }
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

export function normalizeSlug(value) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseSlug(value, fieldName = 'slug') {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw validationError(`O campo "${fieldName}" tem de ser texto não vazio.`);
  }

  const normalized = normalizeSlug(value);
  if (!SLUG_PATTERN.test(normalized)) {
    throw validationError(`O campo "${fieldName}" não gera um slug válido.`);
  }
  return normalized;
}

export function parseCategoryId(rawId) {
  if (!isObjectIdString(rawId)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Identificador de categoria inválido.');
  }
  return new Types.ObjectId(rawId);
}

export function parseCreateCategoryInput(body) {
  ensureOnlyAllowedFields(body);

  const name = parseNonEmptyString(body.name, 'name');
  const slug = body.slug !== undefined ? parseSlug(body.slug, 'slug') : parseSlug(name, 'name');

  const input = { name, slug };

  if (body.description !== undefined) {
    input.description = parseOptionalString(body.description, 'description');
  }
  if (body.icon !== undefined) {
    input.icon = parseNullableString(body.icon, 'icon');
  }

  return input;
}

export function parseUpdateCategoryInput(body) {
  ensureOnlyAllowedFields(body);

  const input = {};

  if (body.name !== undefined) input.name = parseNonEmptyString(body.name, 'name');
  if (body.slug !== undefined) input.slug = parseSlug(body.slug, 'slug');
  if (body.description !== undefined) input.description = parseOptionalString(body.description, 'description');
  if (body.icon !== undefined) input.icon = parseNullableString(body.icon, 'icon');

  if (Object.keys(input).length === 0) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Indica pelo menos um campo para atualizar.');
  }

  return input;
}
