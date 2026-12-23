import { isObjectIdOrHexString } from 'mongoose';
import { Review } from '../models/review.js';
import { Restaurant } from '../models/restaurant.js';
import { HttpError } from './errors.js';

const ratingKeys = ['food', 'service', 'atmosphere', 'valueForMoney', 'overall'];
const editableFields = ['visitDate', 'mealType', 'ratings', 'pricePerPerson', 'dishes', 'comment', 'wouldReturn', 'images'];
const sortableFields = ['visitDate', 'createdAt', 'ratings.overall', 'pricePerPerson'];

function invalidRequest(message = 'Pedido inválido.') {
  return new HttpError(400, 'INVALID_REQUEST', message);
}

function validation(fields, message = 'Verifica os campos do pedido.') {
  return new HttpError(422, 'VALIDATION_ERROR', message, fields);
}

function reviewNotFound() {
  return new HttpError(404, 'NOT_FOUND', 'Avaliação não encontrada.');
}

function parseDate(value) {
  if (typeof value !== 'string' && !(value instanceof Date)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function validateRatings(ratings) {
  if (!ratings || typeof ratings !== 'object' || Array.isArray(ratings)) return ratingKeys.slice();
  return ratingKeys.filter((key) => {
    const rating = ratings[key];
    return !Number.isInteger(rating) || rating < 1 || rating > 5;
  });
}

function validatePrice(value) {
  if (value == null) return false;
  if (typeof value === 'boolean') return false;
  const price = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(price) && price >= 0;
}

function toResponse(review) {
  const result = review.toJSON();
  if (result.pricePerPerson != null) result.pricePerPerson = Number(result.pricePerPerson.toString());
  return result;
}

export async function createReview(request, response) {
  const body = request.body ?? {};
  if (!isObjectIdOrHexString(body.restaurantId)) {
    throw invalidRequest('Identificador de restaurante inválido.');
  }
  if (!await Restaurant.exists({ _id: body.restaurantId })) {
    throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  }

  const fields = [];
  const ratingFields = validateRatings(body.ratings);
  if (ratingFields.length) fields.push(...ratingFields.map((field) => `ratings.${field}`));

  const visitDate = parseDate(body.visitDate);
  if (!visitDate) fields.push('visitDate');
  else if (visitDate.getTime() > Date.now()) fields.push('visitDate');

  if (body.pricePerPerson != null && !validatePrice(body.pricePerPerson)) fields.push('pricePerPerson');
  if (fields.length) throw validation(fields);

  const review = await Review.create({
    restaurantId: body.restaurantId,
    userId: request.auth.userId,
    visitDate,
    mealType: body.mealType,
    ratings: body.ratings,
    pricePerPerson: body.pricePerPerson,
    dishes: body.dishes,
    comment: body.comment,
    wouldReturn: body.wouldReturn,
    images: body.images,
  });

  response.status(201).json(toResponse(review));
}

export async function listReviews(request, response) {
  const query = request.query;
  const page = Number.parseInt(query.page, 10);
  const limit = Number.parseInt(query.limit, 10);

  if (query.page !== undefined && (!Number.isInteger(page) || page < 1)) {
    throw invalidRequest('page tem de ser um inteiro positivo.');
  }
  if (query.limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100)) {
    throw invalidRequest('limit tem de estar entre 1 e 100.');
  }

  const filter = {};
  if (query.restaurantId !== undefined) {
    if (!isObjectIdOrHexString(query.restaurantId)) throw invalidRequest('Identificador de restaurante inválido.');
    filter.restaurantId = query.restaurantId;
  }
  if (query.userId !== undefined) {
    if (!isObjectIdOrHexString(query.userId)) throw invalidRequest('Identificador de utilizador inválido.');
    filter.userId = query.userId;
  }
  if (query.minRating !== undefined) {
    const minRating = Number(query.minRating);
    if (!Number.isInteger(minRating) || minRating < 1 || minRating > 5) {
      throw validation(['minRating'], 'minRating tem de ser um inteiro entre 1 e 5.');
    }
    filter['ratings.overall'] = { $gte: minRating };
  }
  if (query.mealType !== undefined) filter.mealType = String(query.mealType);

  if (query.from !== undefined || query.to !== undefined) {
    filter.visitDate = {};
    if (query.from !== undefined) {
      const from = parseDate(String(query.from));
      if (!from) throw invalidRequest('from deve ser uma data válida.');
      filter.visitDate.$gte = from;
    }
    if (query.to !== undefined) {
      const to = parseDate(String(query.to));
      if (!to) throw invalidRequest('to deve ser uma data válida.');
      filter.visitDate.$lte = to;
    }
    if (filter.visitDate.$gte && filter.visitDate.$lte && filter.visitDate.$gte > filter.visitDate.$lte) {
      throw validation(['from', 'to'], 'O intervalo de datas é inválido.');
    }
  }

  const sortBy = query.sortBy === undefined ? 'visitDate' : String(query.sortBy);
  if (!sortableFields.includes(sortBy)) throw invalidRequest('sortBy inválido.');
  const order = query.order === undefined || query.order === 'desc'
    ? -1
    : query.order === 'asc' ? 1 : null;
  if (order === null) throw invalidRequest('order tem de ser asc ou desc.');

  const currentPage = query.page === undefined ? 1 : page;
  const currentLimit = query.limit === undefined ? 10 : limit;
  const skip = (currentPage - 1) * currentLimit;

  const [items, total] = await Promise.all([
    Review.find(filter)
      .populate('userId', 'username name avatar')
      .populate('restaurantId', 'name city')
      .sort({ [sortBy]: order, _id: -1 })
      .skip(skip)
      .limit(currentLimit),
    Review.countDocuments(filter),
  ]);

  response.json({
    items: items.map(toResponse),
    page: currentPage,
    limit: currentLimit,
    total,
    pages: Math.ceil(total / currentLimit),
  });
}

export async function getReview(request, response) {
  const review = await Review.findById(request.params.id)
    .populate('userId', 'username name avatar')
    .populate('restaurantId', 'name city');
  if (!review) throw reviewNotFound();
  response.json(toResponse(review));
}

export async function updateReview(request, response) {
  if ('userId' in (request.body ?? {}) || 'restaurantId' in (request.body ?? {})) {
    throw invalidRequest('Não podes alterar o utilizador ou o restaurante da avaliação.');
  }

  const review = await Review.findById(request.params.id);
  if (!review) throw reviewNotFound();
  if (review.userId.toString() !== request.auth.userId) {
    throw new HttpError(403, 'FORBIDDEN', 'Só o autor pode editar esta avaliação.');
  }

  const body = request.body ?? {};
  const fields = [];

  if (body.visitDate !== undefined) {
    const visitDate = parseDate(body.visitDate);
    if (!visitDate || visitDate.getTime() > Date.now()) fields.push('visitDate');
    else review.visitDate = visitDate;
  }
  if (body.pricePerPerson !== undefined) {
    if (!validatePrice(body.pricePerPerson)) fields.push('pricePerPerson');
    else review.pricePerPerson = body.pricePerPerson;
  }

  if (body.ratings !== undefined) {
    if (!body.ratings || typeof body.ratings !== 'object' || Array.isArray(body.ratings)) {
      fields.push('ratings');
    } else {
      const proposed = {
        food: review.ratings.food,
        service: review.ratings.service,
        atmosphere: review.ratings.atmosphere,
        valueForMoney: review.ratings.valueForMoney,
        overall: review.ratings.overall,
        ...body.ratings,
      };
      const ratingFields = validateRatings(proposed);
      if (ratingFields.length) fields.push(...ratingFields.map((field) => `ratings.${field}`));
      else {
        for (const key of ratingKeys) {
          if (body.ratings[key] !== undefined) review.ratings[key] = body.ratings[key];
        }
      }
    }
  }

  for (const field of ['mealType', 'dishes', 'comment', 'wouldReturn', 'images']) {
    if (body[field] !== undefined) review[field] = body[field];
  }

  if (fields.length) throw validation(fields);
  await review.save();

  await review.populate('userId', 'username name avatar');
  await review.populate('restaurantId', 'name city');
  response.json(toResponse(review));
}

export async function deleteReview(request, response) {
  const review = await Review.findById(request.params.id);
  if (!review) throw reviewNotFound();
  if (review.userId.toString() !== request.auth.userId && request.auth.role !== 'admin') {
    throw new HttpError(403, 'FORBIDDEN', 'Sem permissão para eliminar esta avaliação.');
  }
  await review.deleteOne();
  response.status(204).end();
}

export function countByRestaurant(restaurantId) {
  return Review.countDocuments({ restaurantId });
}

export function countByUser(userId) {
  return Review.countDocuments({ userId });
}
