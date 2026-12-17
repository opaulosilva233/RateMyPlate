import { Category, Restaurant, Review, User } from '../models/index.js';
import { HttpError } from '../http/errors.js';

// Lê um número obrigatório da query, rejeitando strings vazias ("") para não virarem 0
function readNumber(rawValue, name, min, max, exclusiveMin = false) {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    throw new HttpError(422, 'VALIDATION_ERROR', `O parâmetro "${name}" é obrigatório e tem de ser numérico.`);
  }

  const value = Number(rawValue.trim());
  if (!Number.isFinite(value)) {
    throw new HttpError(422, 'VALIDATION_ERROR', `O parâmetro "${name}" tem de ser um número válido.`);
  }

  const invalidMin = exclusiveMin ? value <= min : value < min;
  if (invalidMin || value > max) {
    throw new HttpError(422, 'VALIDATION_ERROR', `O parâmetro "${name}" está fora do intervalo permitido.`);
  }

  return value;
}

// Filtro opcional baseado nas preferências gastronómicas do utilizador autenticado (não altera a nota global)
async function getPreferenceFilter(preference, userId) {
  if (!preference) return {};

  if (preference !== 'favorite' && preference !== 'excludeLeastFavorite') {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "preference" tem de ser "favorite" ou "excludeLeastFavorite".');
  }

  const user = await User.findById(userId).select('preferences').lean();
  if (!user?.preferences) return {};

  if (preference === 'favorite' && user.preferences.favoriteCuisine) {
    return { categories: user.preferences.favoriteCuisine };
  }
  if (preference === 'excludeLeastFavorite' && user.preferences.leastFavoriteCuisine) {
    return { categories: { $ne: user.preferences.leastFavoriteCuisine } };
  }

  return {};
}

// Etapas reutilizadas para juntar a média das reviews e os dados das categorias
function reviewAndCategoryStages() {
  return [
    // Junta as avaliações do restaurante para calcular média de ratings.overall e total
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
    // Junta os dados públicos das categorias do restaurante
    {
      $lookup: {
        from: Category.collection.name,
        localField: 'categories',
        foreignField: '_id',
        pipeline: [{ $project: { _id: 1, name: 1, slug: 1, icon: 1 } }],
        as: 'categoryDocs',
      },
    },
  ];
}

// GET /api/v1/map/restaurants
export async function listMapRestaurants(req, res) {
  const preference = req.query.preference || '';
  const match = await getPreferenceFilter(preference, req.auth.userId);

  const pipeline = [];
  if (Object.keys(match).length > 0) {
    pipeline.push({ $match: match });
  }

  pipeline.push(
    ...reviewAndCategoryStages(),
    { $sort: { name: 1, _id: 1 } },
    {
      $project: {
        _id: 1,
        name: 1,
        address: 1,
        city: 1,
        country: 1,
        location: 1,
        categories: '$categoryDocs',
        priceRange: 1,
        averageRating: 1,
        reviewCount: 1,
      },
    },
  );

  const docs = await Restaurant.aggregate(pipeline);
  const items = docs.map((doc) => ({
    ...doc,
    priceRange: doc.priceRange ?? null,
    ratingLabel: doc.reviewCount === 0 ? 'Sem avaliações' : String(doc.averageRating),
  }));

  res.status(200).json({ items });
}

// GET /api/v1/map/nearby?lat=41.149&lng=-8.611&radiusKm=5&limit=20
export async function listNearbyRestaurants(req, res) {
  // 1. Validar latitude, longitude, raio (positivo até 100 km) e limit
  const lat = readNumber(req.query.lat, 'lat', -90, 90);
  const lng = readNumber(req.query.lng, 'lng', -180, 180);
  const radiusKm = readNumber(req.query.radiusKm, 'radiusKm', 0, 100, true);

  let limit = 20;
  if (req.query.limit !== undefined && req.query.limit !== '') {
    if (typeof req.query.limit !== 'string' || !/^\d+$/.test(req.query.limit.trim())) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "limit" tem de ser um número inteiro.');
    }
    limit = Number.parseInt(req.query.limit.trim(), 10);
    if (limit < 1 || limit > 100) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'O parâmetro "limit" tem de estar entre 1 e 100.');
    }
  }

  const preference = req.query.preference || '';
  const preferenceQuery = await getPreferenceFilter(preference, req.auth.userId);

  const pipeline = [
    // 1.ª etapa obrigatória: pesquisa geográfica com o índice 2dsphere (maxDistance em metros)
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distanceMeters',
        maxDistance: radiusKm * 1000,
        spherical: true,
        ...(Object.keys(preferenceQuery).length > 0 ? { query: preferenceQuery } : {}),
      },
    },
    // 2.ª etapa: $lookup às reviews e categorias para calcular média e número de avaliações
    ...reviewAndCategoryStages(),
    // 3.ª etapa: excluir restaurantes sem avaliações do ranking
    { $match: { reviewCount: { $gt: 0 } } },
    // 4.ª etapa: ordenar por média desc, total de avaliações desc, distância asc e _id asc
    {
      $sort: {
        averageRating: -1,
        reviewCount: -1,
        distanceMeters: 1,
        _id: 1,
      },
    },
    // 5.ª etapa: limitar resultados
    { $limit: limit },
    // 6.ª etapa: devolver coordenadas, distância em km, nota e total de avaliações
    {
      $project: {
        _id: 1,
        name: 1,
        address: 1,
        city: 1,
        country: 1,
        location: 1,
        categories: '$categoryDocs',
        priceRange: 1,
        averageRating: 1,
        reviewCount: 1,
        distanceKm: { $round: [{ $divide: ['$distanceMeters', 1000] }, 2] },
      },
    },
  ];

  const docs = await Restaurant.aggregate(pipeline);
  const items = docs.map((doc) => ({
    ...doc,
    priceRange: doc.priceRange ?? null,
    ratingLabel: String(doc.averageRating),
  }));

  res.status(200).json({ items });
}
