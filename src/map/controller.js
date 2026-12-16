import { listMapRestaurants, listNearbyRestaurants } from './service.js';
import { parseMapRestaurantsQuery, parseNearbyQuery } from './validation.js';

export async function listMapRestaurantsController(request, response) {
  const filters = parseMapRestaurantsQuery(request.query);
  const result = await listMapRestaurants(filters, request.auth.userId);
  response.status(200).json(result);
}

export async function listNearbyRestaurantsController(request, response) {
  const params = parseNearbyQuery(request.query);
  const result = await listNearbyRestaurants(params, request.auth.userId);
  response.status(200).json(result);
}
