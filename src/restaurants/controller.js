import {
  createRestaurant,
  deleteRestaurant,
  getRestaurantById,
  listRestaurantReviews,
  listRestaurants,
  updateRestaurant,
} from './service.js';
import {
  parseCreateRestaurantInput,
  parseRestaurantId,
  parseRestaurantListQuery,
  parseRestaurantReviewsQuery,
  parseUpdateRestaurantInput,
} from './validation.js';

export async function listRestaurantsController(request, response) {
  const filters = parseRestaurantListQuery(request.query);
  const result = await listRestaurants(filters);
  response.status(200).json(result);
}

export async function getRestaurantController(request, response) {
  const restaurantId = parseRestaurantId(request.params.id);
  const restaurant = await getRestaurantById(restaurantId);
  response.status(200).json(restaurant);
}

export async function createRestaurantController(request, response) {
  const input = parseCreateRestaurantInput(request.body);
  const restaurant = await createRestaurant(input, request.auth.userId);
  response.status(201).json(restaurant);
}

export async function updateRestaurantController(request, response) {
  const restaurantId = parseRestaurantId(request.params.id);
  const input = parseUpdateRestaurantInput(request.body);
  const restaurant = await updateRestaurant(restaurantId, input);
  response.status(200).json(restaurant);
}

export async function deleteRestaurantController(request, response) {
  const restaurantId = parseRestaurantId(request.params.id);
  await deleteRestaurant(restaurantId);
  response.sendStatus(204);
}

export async function listRestaurantReviewsController(request, response) {
  const restaurantId = parseRestaurantId(request.params.id);
  const query = parseRestaurantReviewsQuery(request.query);
  const result = await listRestaurantReviews(restaurantId, query);
  response.status(200).json(result);
}
