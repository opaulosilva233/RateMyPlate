import { Category, Restaurant, User } from '../models/index.js';
import { HttpError } from '../http/errors.js';

function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : value ?? null;
}

export function formatCategoryDocument(doc) {
  return {
    _id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? '',
    icon: doc.icon ?? null,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export async function listCategories() {
  const categories = await Category.find().sort({ name: 1, _id: 1 }).lean();
  return {
    items: categories.map(formatCategoryDocument),
  };
}

export async function getCategoryById(categoryId) {
  const category = await Category.findById(categoryId).lean();
  if (!category) {
    throw new HttpError(404, 'NOT_FOUND', 'Categoria não encontrada.');
  }
  return formatCategoryDocument(category);
}

export async function createCategory(input) {
  try {
    const created = await Category.create(input);
    return formatCategoryDocument(created);
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe uma categoria com este slug.');
    }
    throw error;
  }
}

export async function updateCategory(categoryId, input) {
  const category = await Category.findById(categoryId);
  if (!category) {
    throw new HttpError(404, 'NOT_FOUND', 'Categoria não encontrada.');
  }

  for (const [key, value] of Object.entries(input)) {
    category[key] = value;
  }

  try {
    await category.save();
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe uma categoria com este slug.');
    }
    throw error;
  }

  return formatCategoryDocument(category);
}

export async function deleteCategory(categoryId) {
  const exists = await Category.exists({ _id: categoryId });
  if (!exists) {
    throw new HttpError(404, 'NOT_FOUND', 'Categoria não encontrada.');
  }

  const [usedByRestaurant, usedByUser] = await Promise.all([
    Restaurant.exists({ categories: categoryId }),
    User.exists({
      $or: [
        { 'preferences.favoriteCuisine': categoryId },
        { 'preferences.leastFavoriteCuisine': categoryId },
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

  await Category.deleteOne({ _id: categoryId });
}
