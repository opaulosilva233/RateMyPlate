import { Category, Restaurant, Review, User } from '../models/index.js';

function buildReviewMetricsStages() {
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
  ];
}

function buildCategoryLookupStage() {
  return {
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
  };
}

function formatCategories(categories = []) {
  return categories.map((category) => ({
    _id: category._id.toString(),
    name: category.name,
    slug: category.slug,
    icon: category.icon ?? null,
  }));
}

export function formatMapRestaurant(doc) {
  const reviewCount = doc.reviewCount ?? 0;
  const averageRating = reviewCount === 0 || doc.averageRating == null ? null : doc.averageRating;

  return {
    _id: doc._id.toString(),
    name: doc.name,
    address: doc.address,
    city: doc.city,
    country: doc.country,
    location: doc.location,
    categories: formatCategories(doc.categories),
    priceRange: doc.priceRange ?? null,
    averageRating,
    reviewCount,
    ratingLabel: averageRating === null ? 'Sem avaliações' : String(averageRating),
  };
}

export function formatNearbyRestaurant(doc) {
  return {
    ...formatMapRestaurant(doc),
    distanceKm: doc.distanceKm,
  };
}

export async function resolvePreferenceFilter(preference, userId) {
  if (!preference) return {};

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

export async function listMapRestaurants({ preference } = {}, userId) {
  const match = await resolvePreferenceFilter(preference, userId);

  const pipeline = [];
  if (Object.keys(match).length > 0) {
    pipeline.push({ $match: match });
  }

  pipeline.push(
    ...buildReviewMetricsStages(),
    buildCategoryLookupStage(),
    {
      $sort: { name: 1, _id: 1 },
    },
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
  return {
    items: docs.map(formatMapRestaurant),
  };
}

export async function listNearbyRestaurants({ lat, lng, radiusKm, limit, preference }, userId) {
  const preferenceQuery = await resolvePreferenceFilter(preference, userId);

  const geoNearStage = {
    $geoNear: {
      near: { type: 'Point', coordinates: [lng, lat] },
      distanceField: 'distanceMeters',
      maxDistance: radiusKm * 1000,
      spherical: true,
      ...(Object.keys(preferenceQuery).length > 0 ? { query: preferenceQuery } : {}),
    },
  };

  const pipeline = [
    geoNearStage,
    ...buildReviewMetricsStages(),
    {
      $match: {
        reviewCount: { $gt: 0 },
      },
    },
    {
      $sort: {
        averageRating: -1,
        reviewCount: -1,
        distanceMeters: 1,
        _id: 1,
      },
    },
    {
      $limit: limit,
    },
    buildCategoryLookupStage(),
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
  return {
    items: docs.map(formatNearbyRestaurant),
  };
}
