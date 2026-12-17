import { isObjectIdOrHexString } from 'mongoose';
import { Category, Restaurant, User } from '../models/index.js';
import { HttpError } from '../http/errors.js';

const ALLOWED_FIELDS = new Set(['name', 'slug', 'description', 'icon']);
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Converte texto em slug URL-friendly (ex.: "Cozinha Árabe" -> "cozinha-arabe")
export function normalizeSlug(value) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function checkBodyFields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'O corpo do pedido tem de ser um objeto JSON.');
  }

  const extra = Object.keys(body).filter((key) => !ALLOWED_FIELDS.has(key));
  if (extra.length > 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', `Campos não permitidos: ${extra.join(', ')}.`);
  }
}

// GET /api/v1/categories (público — usado no registo para escolher preferências)
export async function listCategories(_req, res) {
  const items = await Category.find().sort({ name: 1, _id: 1 });
  res.status(200).json({ items });
}

// GET /api/v1/categories/:id (autenticado)
export async function getCategory(req, res) {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Identificador de categoria inválido.');
  }

  const category = await Category.findById(id);
  if (!category) throw new HttpError(404, 'NOT_FOUND', 'Categoria não encontrada.');

  res.status(200).json(category);
}

// POST /api/v1/categories (apenas admin)
export async function createCategory(req, res) {
  checkBodyFields(req.body);
  const { name, slug, description, icon } = req.body;

  if (typeof name !== 'string' || !name.trim()) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "name" é obrigatório.');
  }

  // Gera o slug automaticamente a partir do name se não vier no body
  const rawSlug = slug !== undefined ? slug : name;
  if (typeof rawSlug !== 'string' || !rawSlug.trim()) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "slug" tem de ser texto não vazio.');
  }
  const finalSlug = normalizeSlug(rawSlug);
  if (!SLUG_REGEX.test(finalSlug)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O slug gerado é inválido.');
  }

  const data = { name: name.trim(), slug: finalSlug };

  if (description !== undefined) {
    if (typeof description !== 'string') {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "description" tem de ser texto.');
    }
    data.description = description.trim();
  }

  if (icon !== undefined) {
    if (icon !== null && typeof icon !== 'string') {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "icon" tem de ser texto ou null.');
    }
    data.icon = icon === null ? null : (icon.trim() || null);
  }

  try {
    const category = await Category.create(data);
    res.status(201).json(category);
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe uma categoria com este slug.');
    }
    throw error;
  }
}

// PUT /api/v1/categories/:id (apenas admin)
export async function updateCategory(req, res) {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Identificador de categoria inválido.');
  }

  checkBodyFields(req.body);
  if (Object.keys(req.body).length === 0) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Indica pelo menos um campo para atualizar.');
  }

  const category = await Category.findById(id);
  if (!category) throw new HttpError(404, 'NOT_FOUND', 'Categoria não encontrada.');

  const { name, slug, description, icon } = req.body;

  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "name" tem de ser texto não vazio.');
    }
    category.name = name.trim();
  }

  if (slug !== undefined) {
    if (typeof slug !== 'string' || !slug.trim()) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "slug" tem de ser texto não vazio.');
    }
    const finalSlug = normalizeSlug(slug);
    if (!SLUG_REGEX.test(finalSlug)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O slug indicado é inválido.');
    }
    category.slug = finalSlug;
  }

  if (description !== undefined) {
    if (typeof description !== 'string') {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "description" tem de ser texto.');
    }
    category.description = description.trim();
  }

  if (icon !== undefined) {
    if (icon !== null && typeof icon !== 'string') {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O campo "icon" tem de ser texto ou null.');
    }
    category.icon = icon === null ? null : (icon.trim() || null);
  }

  try {
    // Usa .save() para voltar a validar o documento e manter a unicidade do slug
    await category.save();
    res.status(200).json(category);
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe uma categoria com este slug.');
    }
    throw error;
  }
}

// DELETE /api/v1/categories/:id (apenas admin; bloqueado com 409 se houver referências)
export async function deleteCategory(req, res) {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Identificador de categoria inválido.');
  }

  const exists = await Category.exists({ _id: id });
  if (!exists) throw new HttpError(404, 'NOT_FOUND', 'Categoria não encontrada.');

  // Verifica se a categoria está a ser usada em algum restaurante ou preferência de utilizador
  const [usedByRestaurant, usedByUser] = await Promise.all([
    Restaurant.exists({ categories: id }),
    User.exists({
      $or: [
        { 'preferences.favoriteCuisine': id },
        { 'preferences.leastFavoriteCuisine': id },
      ],
    }),
  ]);

  if (usedByRestaurant || usedByUser) {
    throw new HttpError(
      409,
      'CONFLICT',
      'Não é possível eliminar uma categoria associada a restaurantes ou preferências de utilizadores.',
    );
  }

  await Category.deleteOne({ _id: id });
  res.sendStatus(204);
}
