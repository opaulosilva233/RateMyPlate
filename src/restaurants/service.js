import { Category, Favorite, Restaurant, Review, Wishlist } from '../models/index.js';
import { HttpError } from '../http/errors.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : value ?? null;
}

function buildPagination(page, limit, total) {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export function buildRestaurantMetricsStages() {
  return [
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
        as: 'reviewStats',
      },
    },
    {
      $lookup: {
        from: Category.collection.name,
        localField: 'categories',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              _id: 1,
              name: 1,
              slug: 1,
              icon: 1,
            },
          },
        ],
        as: 'categoryDocs',
      },
    },
    {
      $addFields: {
        reviewCount: { $ifNull: [{ $first: '$reviewStats.reviewCount' }, 0] },
        averageRating: {
          $let: {
            vars: { avg: { $first: '$reviewStats.averageRating' } },
            in: {
              $cond: [
                { $eq: ['$$avg', null] },
                null,
                { $round: ['$$avg', 2] },
              ],
            },
          },
        },
      },
    },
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

export function formatRestaurantDocument(doc) {
  const reviewCount = doc.reviewCount ?? 0;
  const averageRating = reviewCount === 0 || doc.averageRating == null ? null : doc.averageRating;

  return {
    _id: doc._id.toString(),
    name: doc.name,
    description: doc.description ?? '',
    address: doc.address,
    postalCode: doc.postalCode ?? null,
    city: doc.city,
    country: doc.country,
    location: doc.location,
    categories: (doc.categories ?? []).map((category) => ({
      _id: category._id.toString(),
      name: category.name,
      slug: category.slug,
      icon: category.icon ?? null,
    })),
    priceRange: doc.priceRange ?? null,
    phone: doc.phone ?? null,
    website: doc.website ?? null,
    images: (doc.images ?? []).map((image) => ({
      _id: image._id.toString(),
      url: image.url,
    })),
    createdBy: doc.createdBy.toString(),
    averageRating,
    reviewCount,
    ratingLabel: averageRating === null ? 'Sem avaliações' : String(averageRating),
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

function formatReviewDocument(review) {
  const author = review.userId && typeof review.userId === 'object' && review.userId._id
    ? {
      _id: review.userId._id.toString(),
      username: review.userId.username,
      name: review.userId.name,
      avatar: review.userId.avatar ?? null,
    }
    : null;

  return {
    _id: review._id.toString(),
    restaurantId: review.restaurantId.toString(),
    userId: author ? author._id : review.userId.toString(),
    user: author,
    visitDate: toIsoString(review.visitDate),
    mealType: review.mealType ?? null,
    ratings: review.ratings,
    pricePerPerson: review.pricePerPerson != null ? review.pricePerPerson.toString() : null,
    dishes: review.dishes ?? [],
    comment: review.comment ?? '',
    wouldReturn: review.wouldReturn ?? null,
    images: (review.images ?? []).map((image) => ({
      _id: image._id.toString(),
      url: image.url,
    })),
    createdAt: toIsoString(review.createdAt),
    updatedAt: toIsoString(review.updatedAt),
  };
}

export async function listRestaurants(filters) {
  const match = {};

  if (filters.city) {
    match.city = { $regex: `^${escapeRegex(filters.city)}$`, $options: 'i' };
  }

  if (filters.priceRange !== null) {
    match.priceRange = filters.priceRange;
  }

  if (filters.category) {
    if (filters.category.type === 'id') {
      match.categories = filters.category.value;
    } else {
      const categoryDoc = await Category.findOne({ slug: filters.category.value }).select('_id').lean();
      if (!categoryDoc) {
        return {
          items: [],
          pagination: buildPagination(filters.page, filters.limit, 0),
        };
      }
      match.categories = categoryDoc._id;
    }
  }

  if (filters.search) {
    const pattern = { $regex: escapeRegex(filters.search), $options: 'i' };
    match.$or = [
      { name: pattern },
      { address: pattern },
      { city: pattern },
      { description: pattern },
    ];
  }

  const pipeline = [];
  if (Object.keys(match).length > 0) {
    pipeline.push({ $match: match });
  }

  pipeline.push(...buildRestaurantMetricsStages());

  if (filters.minRating !== null) {
    pipeline.push({
      $match: {
        averageRating: { $gte: filters.minRating },
      },
    });
  }

  const sortDirection = filters.order === 'asc' ? 1 : -1;
  pipeline.push({
    $sort: {
      [filters.sortBy]: sortDirection,
      _id: 1,
    },
  });

  const skip = (filters.page - 1) * filters.limit;
  pipeline.push({
    $facet: {
      items: [{ $skip: skip }, { $limit: filters.limit }],
      meta: [{ $count: 'total' }],
    },
  });

  const [result] = await Restaurant.aggregate(pipeline);
  const items = (result?.items ?? []).map(formatRestaurantDocument);
  const total = result?.meta?.[0]?.total ?? 0;

  return {
    items,
    pagination: buildPagination(filters.page, filters.limit, total),
  };
}

export async function getRestaurantById(restaurantId) {
  const [doc] = await Restaurant.aggregate([
    { $match: { _id: restaurantId } },
    ...buildRestaurantMetricsStages(),
  ]);

  if (!doc) {
    throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  }

  return formatRestaurantDocument(doc);
}

export async function createRestaurant(input, adminUserId) {
  try {
    const created = await Restaurant.create({
      ...input,
      createdBy: adminUserId,
    });
    return await getRestaurantById(created._id);
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe um restaurante com o mesmo nome e morada.');
    }
    throw error;
  }
}

export async function updateRestaurant(restaurantId, input) {
  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) {
    throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  }

  for (const [key, value] of Object.entries(input)) {
    restaurant[key] = value;
  }

  try {
    await restaurant.save();
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'CONFLICT', 'Já existe um restaurante com o mesmo nome e morada.');
    }
    throw error;
  }

  return getRestaurantById(restaurant._id);
}

export async function deleteRestaurant(restaurantId) {
  const exists = await Restaurant.exists({ _id: restaurantId });
  if (!exists) {
    throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  }

  const [hasReviews, hasFavorites, hasWishlist] = await Promise.all([
    Review.exists({ restaurantId }),
    Favorite.exists({ restaurantId }),
    Wishlist.exists({ restaurantId }),
  ]);

  if (hasReviews || hasFavorites || hasWishlist) {
    throw new HttpError(
      409,
      'CONFLICT',
      'Não é possível eliminar um restaurante com avaliações ou referências em favoritos ou wishlist.',
    );
  }

  await Restaurant.deleteOne({ _id: restaurantId });
}

export async function listRestaurantReviews(restaurantId, { page, limit, order }) {
  const exists = await Restaurant.exists({ _id: restaurantId });
  if (!exists) {
    throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  }

  const sortDirection = order === 'asc' ? 1 : -1;
  const skip = (page - 1) * limit;

  const [reviews, total] = await Promise.all([
    Review.find({ restaurantId })
      .sort({ visitDate: sortDirection, _id: sortDirection })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'username name avatar')
      .lean(),
    Review.countDocuments({ restaurantId }),
  ]);

  return {
    items: reviews.map(formatReviewDocument),
    pagination: buildPagination(page, limit, total),
  };
}
