import { Types, isObjectIdOrHexString } from 'mongoose';
import { Category, Favorite, Restaurant, Review, Wishlist } from '../models/index.js';
import { HttpError } from '../http/errors.js';

const ALLOWED_FIELDS = new Set([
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

const SORTABLE_FIELDS = new Set(['name', 'createdAt', 'averageRating', 'reviewCount', 'priceRange']);
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function checkId(id) {
  if (!isObjectIdOrHexString(id)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Identificador de restaurante inválido.');
  }
}

// Copia explicitamente apenas os campos permitidos (bloqueia createdBy, images, etc.)
function pickAllowedFields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'O corpo do pedido tem de ser um objeto JSON.');
  }

  const extra = Object.keys(body).filter((key) => !ALLOWED_FIELDS.has(key));
  if (extra.length > 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', `Campos não permitidos: ${extra.join(', ')}.`);
  }

  const data = {};
  for (const key of ALLOWED_FIELDS) {
    if (body[key] !== undefined) {
      data[key] = key === 'priceRange' && body[key] === null ? undefined : body[key];
    }
  }
  return data;
}

function readPositiveInt(rawValue, name, min, max, fallback) {
  if (rawValue === undefined || rawValue === '') return fallback;
  if (typeof rawValue !== 'string' || !/^\d+$/.test(rawValue)) {
    throw new HttpError(422, 'VALIDATION_ERROR', `O parâmetro "${name}" tem de ser um número inteiro.`);
  }
  const value = Number.parseInt(rawValue, 10);
  if (value < min || value > max) {
    throw new HttpError(422, 'VALIDATION_ERROR', `O parâmetro "${name}" tem de estar entre ${min} e ${max}.`);
  }
  return value;
}

// Etapas da agregação para calcular dinamicamente a média de ratings.overall, total de reviews e categorias
function ratingAndCategoryStages() {
  return [
    // 1. Junta as reviews do restaurante e calcula a média de ratings.overall e a contagem
    {
      $lookup: {
        from: Review.collection.name,
        localField: '_id',
        foreignField: 'restaurantId',
        pipeline: [
          {
            $group: {
              _id: null,
              reviewCount: { $sum: 1 },
              averageRating: { $avg: '$ratings.overall' },
            },
          },
        ],
        as: 'stats',
      },
    },
    // 2. Define reviewCount = 0 e averageRating = null quando ainda não há avaliações
    {
      $addFields: {
        reviewCount: { $ifNull: [{ $first: '$stats.reviewCount' }, 0] },
        averageRating: {
          $cond: [
            { $gt: [{ $size: '$stats' }, 0] },
            { $round: [{ $first: '$stats.averageRating' }, 2] },
            null,
          ],
        },
      },
    },
    // 3. Junta os dados públicos das categorias do restaurante
    {
      $lookup: {
        from: Category.collection.name,
        localField: 'categories',
        foreignField: '_id',
        pipeline: [{ $project: { _id: 1, name: 1, slug: 1, icon: 1 } }],
        as: 'categoryDocs',
      },
    },
    // 4. Projeta apenas campos públicos (nunca expõe normalizedName nem normalizedAddress)
    {
      $project: {
        _id: 1,
        name: 1,
        description: 1,
        address: 1,
        postalCode: 1,
        city: 1,
        country: 1,
        location: 1,
        categories: '$categoryDocs',
        priceRange: 1,
        phone: 1,
        website: 1,
        images: 1,
        createdBy: 1,
        createdAt: 1,
        updatedAt: 1,
        averageRating: 1,
        reviewCount: 1,
      },
    },
  ];
}

function withRatingLabel(doc) {
  return {
    ...doc,
    priceRange: doc.priceRange ?? null,
    ratingLabel: doc.reviewCount === 0 ? 'Sem avaliações' : String(doc.averageRating),
  };
}

async function findRestaurantWithRating(id) {
  const [doc] = await Restaurant.aggregate([
    { $match: { _id: new Types.ObjectId(id) } },
    ...ratingAndCategoryStages(),
  ]);
  if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  return withRatingLabel(doc);
}

// GET /api/v1/restaurants
export async function listRestaurants(req, res) {
  const { search, city, category, priceRange, minRating, sortBy = 'createdAt', order } = req.query;

  // Validar filtros e paginação da query
  const page = readPositiveInt(req.query.page, 'page', 1, Number.MAX_SAFE_INTEGER, 1);
  const limit = readPositiveInt(req.query.limit, 'limit', 1, 100, 20);

  if (!SORTABLE_FIELDS.has(sortBy)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "sortBy" é inválido.');
  }

  const sortOrder = order || (sortBy === 'name' ? 'asc' : 'desc');
  if (sortOrder !== 'asc' && sortOrder !== 'desc') {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "order" tem de ser "asc" ou "desc".');
  }

  const match = {};

  if (typeof city === 'string' && city.trim()) {
    match.city = { $regex: `^${escapeRegex(city.trim())}$`, $options: 'i' };
  }

  if (priceRange !== undefined && priceRange !== '') {
    match.priceRange = readPositiveInt(priceRange, 'priceRange', 1, 4, null);
  }

  if (typeof search === 'string' && search.trim()) {
    const pattern = { $regex: escapeRegex(search.trim()), $options: 'i' };
    match.$or = [
      { name: pattern },
      { address: pattern },
      { city: pattern },
      { description: pattern },
    ];
  }

  // Filtro de categoria aceita ObjectId ou slug (ex.: ?category=portuguesa)
  if (category !== undefined && category !== '') {
    if (typeof category !== 'string') {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "category" é inválido.');
    }
    const rawCat = category.trim();
    if (isObjectIdOrHexString(rawCat)) {
      match.categories = new Types.ObjectId(rawCat);
    } else if (SLUG_REGEX.test(rawCat.toLowerCase())) {
      const catDoc = await Category.findOne({ slug: rawCat.toLowerCase() }).select('_id').lean();
      if (!catDoc) {
        return res.status(200).json({ items: [], pagination: { page, limit, total: 0, totalPages: 0 } });
      }
      match.categories = catDoc._id;
    } else {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "category" tem de ser um ID ou slug válido.');
    }
  }

  let parsedMinRating = null;
  if (minRating !== undefined && minRating !== '') {
    parsedMinRating = Number(minRating);
    if (!Number.isFinite(parsedMinRating) || parsedMinRating < 1 || parsedMinRating > 5) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "minRating" tem de ser entre 1 e 5.');
    }
  }

  const pipeline = [];
  if (Object.keys(match).length > 0) pipeline.push({ $match: match });

  // Calcula média e contagem de reviews antes de aplicar minRating e ordenação
  pipeline.push(...ratingAndCategoryStages());

  if (parsedMinRating !== null) {
    pipeline.push({ $match: { averageRating: { $gte: parsedMinRating } } });
  }

  pipeline.push(
    { $sort: { [sortBy]: sortOrder === 'asc' ? 1 : -1, _id: 1 } },
    {
      $facet: {
        items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        meta: [{ $count: 'total' }],
      },
    },
  );

  const [result] = await Restaurant.aggregate(pipeline);
  const items = (result?.items ?? []).map(withRatingLabel);
  const total = result?.meta?.[0]?.total ?? 0;

  res.status(200).json({
    items,
    pagination: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
  });
}

// GET /api/v1/restaurants/:id
export async function getRestaurant(req, res) {
  checkId(req.params.id);
  const restaurant = await findRestaurantWithRating(req.params.id);
  res.status(200).json(restaurant);
}

// POST /api/v1/restaurants (apenas admin)
export async function createRestaurant(req, res) {
  const data = pickAllowedFields(req.body);

  try {
    // O modelo Restaurant valida campos obrigatórios, coordenadas, priceRange, categorias e normalização
    const created = await Restaurant.create({
      ...data,
      createdBy: req.auth.userId,
    });
    const restaurant = await findRestaurantWithRating(created._id);
    res.status(201).json(restaurant);
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe um restaurante com o mesmo nome e morada.');
    }
    throw error;
  }
}

// PUT /api/v1/restaurants/:id (apenas admin)
export async function updateRestaurant(req, res) {
  checkId(req.params.id);
  const data = pickAllowedFields(req.body);

  if (Object.keys(data).length === 0) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Indica pelo menos um campo para atualizar.');
  }

  const restaurant = await Restaurant.findById(req.params.id);
  if (!restaurant) throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');

  Object.assign(restaurant, data);

  try {
    // Usa .save() para recalcular normalizedName/normalizedAddress e validar categorias
    await restaurant.save();
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe um restaurante com o mesmo nome e morada.');
    }
    throw error;
  }

  const updated = await findRestaurantWithRating(restaurant._id);
  res.status(200).json(updated);
}

// DELETE /api/v1/restaurants/:id (apenas admin; bloqueia com 409 se houver referências)
export async function deleteRestaurant(req, res) {
  const { id } = req.params;
  checkId(id);

  const exists = await Restaurant.exists({ _id: id });
  if (!exists) throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');

  // Verifica se o restaurante tem reviews, favoritos ou wishlist associados
  const [hasReviews, hasFavorites, hasWishlist] = await Promise.all([
    Review.exists({ restaurantId: id }),
    Favorite.exists({ restaurantId: id }),
    Wishlist.exists({ restaurantId: id }),
  ]);

  if (hasReviews || hasFavorites || hasWishlist) {
    throw new HttpError(
      409,
      'CONFLICT',
      'Não é possível eliminar um restaurante com avaliações ou referências em favoritos ou wishlist.',
    );
  }

  await Restaurant.deleteOne({ _id: id });
  res.sendStatus(204);
}

// GET /api/v1/restaurants/:id/reviews
export async function listRestaurantReviews(req, res) {
  const { id } = req.params;
  checkId(id);

  const page = readPositiveInt(req.query.page, 'page', 1, Number.MAX_SAFE_INTEGER, 1);
  const limit = readPositiveInt(req.query.limit, 'limit', 1, 100, 20);
  const order = req.query.order || 'desc';
  if (order !== 'asc' && order !== 'desc') {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "order" tem de ser "asc" ou "desc".');
  }

  const exists = await Restaurant.exists({ _id: id });
  if (!exists) throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');

  const direction = order === 'asc' ? 1 : -1;
  const [reviews, total] = await Promise.all([
    Review.find({ restaurantId: id })
      .sort({ visitDate: direction, _id: direction })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('userId', 'username name avatar')
      .lean(),
    Review.countDocuments({ restaurantId: id }),
  ]);

  const items = reviews.map((review) => ({
    ...review,
    user: review.userId && typeof review.userId === 'object' ? review.userId : null,
    userId: review.userId?._id ?? review.userId,
    pricePerPerson: review.pricePerPerson != null ? review.pricePerPerson.toString() : null,
  }));

  res.status(200).json({
    items,
    pagination: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
  });
}
