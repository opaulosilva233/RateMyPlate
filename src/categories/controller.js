import {
  createCategory,
  deleteCategory,
  getCategoryById,
  listCategories,
  updateCategory,
} from './service.js';
import {
  parseCategoryId,
  parseCreateCategoryInput,
  parseUpdateCategoryInput,
} from './validation.js';

export async function listCategoriesController(_request, response) {
  const result = await listCategories();
  response.status(200).json(result);
}

export async function getCategoryController(request, response) {
  const categoryId = parseCategoryId(request.params.id);
  const category = await getCategoryById(categoryId);
  response.status(200).json(category);
}

export async function createCategoryController(request, response) {
  const input = parseCreateCategoryInput(request.body);
  const category = await createCategory(input);
  response.status(201).json(category);
}

export async function updateCategoryController(request, response) {
  const categoryId = parseCategoryId(request.params.id);
  const input = parseUpdateCategoryInput(request.body);
  const category = await updateCategory(categoryId, input);
  response.status(200).json(category);
}

export async function deleteCategoryController(request, response) {
  const categoryId = parseCategoryId(request.params.id);
  await deleteCategory(categoryId);
  response.sendStatus(204);
}
