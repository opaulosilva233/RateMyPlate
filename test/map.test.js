import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import { createAccessToken } from '../src/auth/tokens.js';
import { connectDatabase, disconnectDatabase, isDatabaseReady } from '../src/database.js';
import { createMapRouter } from '../src/map/routes.js';
import { parseMapRestaurantsQuery, parseNearbyQuery } from '../src/map/validation.js';
import { Category, Restaurant, Review, User } from '../src/models/index.js';

const testUri = process.env.TEST_MONGODB_URI;

test('validação de parâmetros geográficos e preferências do mapa', () => {
  assert.deepEqual(parseMapRestaurantsQuery({}), { preference: null });
  assert.deepEqual(parseMapRestaurantsQuery({ preference: 'favorite' }), { preference: 'favorite' });
  assert.deepEqual(parseMapRestaurantsQuery({ preference: 'excludeLeastFavorite' }), {
    preference: 'excludeLeastFavorite',
  });
  assert.throws(
    () => parseMapRestaurantsQuery({ preference: 'invalido' }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );

  assert.deepEqual(parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '5' }), {
    lat: 41.149,
    lng: -8.611,
    radiusKm: 5,
    limit: 20,
    preference: null,
  });

  assert.deepEqual(parseNearbyQuery({
    lat: '41.149',
    lng: '-8.611',
    radiusKm: '100',
    limit: '15',
    preference: 'favorite',
  }), {
    lat: 41.149,
    lng: -8.611,
    radiusKm: 100,
    limit: 15,
    preference: 'favorite',
  });

  // Strings vazias ou apenas espaços não podem ser convertidas em 0
  assert.throws(() => parseNearbyQuery({ lat: '', lng: '-8.611', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '   ', lng: '-8.611', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '  ', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '   ' }), { status: 422 });

  // Limites de latitude, longitude, raio e limit
  assert.throws(() => parseNearbyQuery({ lat: '91', lng: '-8.611', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '-91', lng: '-8.611', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '181', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-181', radiusKm: '5' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '0' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '-2' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '100.1' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '5', limit: '0' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '5', limit: '101' }), { status: 422 });
  assert.throws(() => parseNearbyQuery({ lat: '41.149', lng: '-8.611', radiusKm: '5', limit: 'abc' }), { status: 422 });

  assert.throws(() => createMapRouter(), /requireAuth|jwtSecret/);
});

test('integração das rotas /api/v1/map com MongoDB', { skip: !testUri && 'Define TEST_MONGODB_URI.' }, async (t) => {
  const database = `ratemyplate_map_${randomUUID().replaceAll('-', '')}`;
  const uri = testUri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${database}`);
  const jwtSecret = 'm'.repeat(32);

  t.after(async () => {
    try {
      if (isDatabaseReady() && mongoose.connection.name === database) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await disconnectDatabase();
    }
  });

  await connectDatabase(uri);
  await Restaurant.syncIndexes();

  // Garantir explicitamente o índice 2dsphere antes de executar $geoNear
  const indexes = await Restaurant.collection.indexes();
  assert.ok(indexes.some((index) => index.key.location === '2dsphere'));

  const [portuguesa, italiana, japonesa] = await Category.create([
    { name: 'Portuguesa', slug: 'portuguesa', description: 'Cozinha portuguesa' },
    { name: 'Italiana', slug: 'italiana', description: 'Cozinha italiana' },
    { name: 'Japonesa', slug: 'japonesa', description: 'Cozinha japonesa' },
  ]);

  const passwordHash = await hashPassword('palavra-passe-segura-123');
  const [admin, member] = await User.create([
    {
      username: 'admin-map',
      name: 'Admin',
      email: 'admin-map@example.test',
      passwordHash,
      role: 'admin',
      preferences: { favoriteCuisine: italiana._id, leastFavoriteCuisine: portuguesa._id },
    },
    {
      username: 'member-map',
      name: 'Membro',
      email: 'member-map@example.test',
      passwordHash,
      role: 'user',
      preferences: { favoriteCuisine: portuguesa._id, leastFavoriteCuisine: japonesa._id },
    },
  ]);

  const memberToken = createAccessToken(member._id, jwtSecret);

  const [restA, restB, restC, restD, restNoReviews, restFar] = await Restaurant.create([
    {
      name: 'A - Nota 5 com 2 reviews',
      address: 'Rua A, 1',
      city: 'Porto',
      country: 'Portugal',
      location: { type: 'Point', coordinates: [-8.613, 41.151] },
      categories: [portuguesa._id],
      priceRange: 2,
      createdBy: admin._id,
    },
    {
      name: 'B - Nota 5 com 1 review mais perto',
      address: 'Rua B, 2',
      city: 'Porto',
      country: 'Portugal',
      location: { type: 'Point', coordinates: [-8.6115, 41.1495] },
      categories: [italiana._id],
      priceRange: 3,
      createdBy: admin._id,
    },
    {
      name: 'C - Nota 4 mais perto',
      address: 'Rua C, 3',
      city: 'Porto',
      country: 'Portugal',
      location: { type: 'Point', coordinates: [-8.614, 41.152] },
      categories: [portuguesa._id],
      priceRange: 2,
      createdBy: admin._id,
    },
    {
      name: 'D - Nota 4 mais longe',
      address: 'Rua D, 4',
      city: 'Porto',
      country: 'Portugal',
      location: { type: 'Point', coordinates: [-8.622, 41.158] },
      categories: [japonesa._id],
      priceRange: 4,
      createdBy: admin._id,
    },
    {
      name: 'E - Sem reviews dentro do raio',
      address: 'Rua E, 5',
      city: 'Porto',
      country: 'Portugal',
      location: { type: 'Point', coordinates: [-8.6112, 41.1492] },
      categories: [portuguesa._id],
      priceRange: 1,
      createdBy: admin._id,
    },
    {
      name: 'F - Lisboa fora do raio',
      address: 'Rua F, 6',
      city: 'Lisboa',
      country: 'Portugal',
      location: { type: 'Point', coordinates: [-9.146, 38.720] },
      categories: [portuguesa._id],
      priceRange: 2,
      createdBy: admin._id,
    },
  ]);

  const makeRatings = (overall) => ({
    food: overall,
    service: overall,
    atmosphere: overall,
    valueForMoney: overall,
    overall,
  });

  await Review.create([
    { restaurantId: restA._id, userId: member._id, visitDate: '2026-10-01T13:00:00Z', ratings: makeRatings(5) },
    { restaurantId: restA._id, userId: admin._id, visitDate: '2026-10-02T13:00:00Z', ratings: makeRatings(5) },
    { restaurantId: restB._id, userId: member._id, visitDate: '2026-10-03T13:00:00Z', ratings: makeRatings(5) },
    { restaurantId: restC._id, userId: member._id, visitDate: '2026-10-04T13:00:00Z', ratings: makeRatings(4) },
    { restaurantId: restD._id, userId: member._id, visitDate: '2026-10-05T13:00:00Z', ratings: makeRatings(4) },
    { restaurantId: restFar._id, userId: member._id, visitDate: '2026-10-06T13:00:00Z', ratings: makeRatings(5) },
  ]);

  const server = createServer(createApp({ jwtSecret })).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/map`;

  const requestJson = (path, { token } = {}) => fetch(`${baseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  await t.test('exige autenticação em ambas as rotas do mapa', async () => {
    assert.equal((await requestJson('/restaurants')).status, 401);
    assert.equal((await requestJson('/nearby?lat=41.149&lng=-8.611&radiusKm=5')).status, 401);
  });

  await t.test('GET /map/restaurants devolve coordenadas e suporta filtro por preferência sem alterar a nota global', async () => {
    const allRes = await requestJson('/restaurants', { token: memberToken });
    assert.equal(allRes.status, 200);
    const allData = await allRes.json();
    assert.equal(allData.items.length, 6);

    const noReviewItem = allData.items.find((item) => item._id === restNoReviews._id.toString());
    assert.equal(noReviewItem.averageRating, null);
    assert.equal(noReviewItem.reviewCount, 0);
    assert.equal(noReviewItem.ratingLabel, 'Sem avaliações');
    assert.deepEqual(noReviewItem.location.coordinates, [-8.6112, 41.1492]);

    const favoriteRes = await requestJson('/restaurants?preference=favorite', { token: memberToken });
    assert.equal(favoriteRes.status, 200);
    const favoriteData = await favoriteRes.json();
    assert.equal(favoriteData.items.length, 4);
    assert.ok(favoriteData.items.every((item) => item.categories.some((cat) => cat.slug === 'portuguesa')));
    const restAItem = favoriteData.items.find((item) => item._id === restA._id.toString());
    assert.equal(restAItem.averageRating, 5);
    assert.equal(restAItem.reviewCount, 2);

    const excludeLeastRes = await requestJson('/restaurants?preference=excludeLeastFavorite', { token: memberToken });
    assert.equal(excludeLeastRes.status, 200);
    const excludeLeastData = await excludeLeastRes.json();
    assert.equal(excludeLeastData.items.length, 5);
    assert.ok(excludeLeastData.items.every((item) => item._id !== restD._id.toString()));
  });

  await t.test('GET /map/nearby aplica $geoNear, exclui sem reviews e ordena por média, total, distância e _id', async () => {
    const emptyParamRes = await requestJson('/nearby?lat=&lng=-8.611&radiusKm=5', { token: memberToken });
    assert.equal(emptyParamRes.status, 422);

    const nearbyRes = await requestJson('/nearby?lat=41.149&lng=-8.611&radiusKm=5&limit=20', { token: memberToken });
    assert.equal(nearbyRes.status, 200);
    const nearbyData = await nearbyRes.json();

    // Exclui restNoReviews (0 reviews) e restFar (fora de 5 km)
    assert.deepEqual(
      nearbyData.items.map((item) => item._id),
      [
        restA._id.toString(),
        restB._id.toString(),
        restC._id.toString(),
        restD._id.toString(),
      ],
    );

    assert.equal(nearbyData.items[0].averageRating, 5);
    assert.equal(nearbyData.items[0].reviewCount, 2);
    assert.equal(typeof nearbyData.items[0].distanceKm, 'number');
    assert.ok(nearbyData.items[0].distanceKm >= 0 && nearbyData.items[0].distanceKm <= 5);
    assert.deepEqual(nearbyData.items[0].location.coordinates, [-8.613, 41.151]);

    // Desempate por distância entre C (mais perto) e D (mais longe)
    assert.ok(nearbyData.items[2].distanceKm < nearbyData.items[3].distanceKm);

    // Respeita limit
    const limitedRes = await requestJson('/nearby?lat=41.149&lng=-8.611&radiusKm=5&limit=2', { token: memberToken });
    assert.equal(limitedRes.status, 200);
    const limitedData = await limitedRes.json();
    assert.equal(limitedData.items.length, 2);
    assert.deepEqual(
      limitedData.items.map((item) => item._id),
      [restA._id.toString(), restB._id.toString()],
    );
  });
});
