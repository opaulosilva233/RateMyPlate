import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import { hashPassword } from '../src/auth/passwords.js';
import { createAccessToken } from '../src/auth/tokens.js';
import { connectDatabase, disconnectDatabase, isDatabaseReady } from '../src/database.js';
import { handleError, notFound } from '../src/http/errors.js';
import { Category, Favorite, Restaurant, Review, User, Wishlist } from '../src/models/index.js';
import { createRestaurantsRouter } from '../src/restaurants/routes.js';
import {
  parseCreateRestaurantInput,
  parseRestaurantId,
  parseRestaurantListQuery,
  parseRestaurantReviewsQuery,
  parseUpdateRestaurantInput,
} from '../src/restaurants/validation.js';

const testUri = process.env.TEST_MONGODB_URI;

test('validação de inputs e filtros de restaurantes', () => {
  const validId = new mongoose.Types.ObjectId().toString();
  assert.equal(parseRestaurantId(validId).toString(), validId);
  assert.throws(() => parseRestaurantId('id-invalido'), { status: 400, code: 'INVALID_REQUEST' });

  const createPayload = {
    name: '  Taberna do Porto  ',
    address: 'Rua das Flores, 10',
    city: 'Porto',
    country: 'Portugal',
    location: { type: 'Point', coordinates: [-8.611, 41.149] },
    categories: [validId],
    priceRange: 2,
    phone: '+351 220 000 000',
    website: null,
  };
  const parsedCreate = parseCreateRestaurantInput(createPayload);
  assert.equal(parsedCreate.name, 'Taberna do Porto');
  assert.equal(parsedCreate.categories.length, 1);
  assert.equal(parsedCreate.priceRange, 2);

  assert.throws(
    () => parseCreateRestaurantInput({ ...createPayload, createdBy: validId }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );
  assert.throws(
    () => parseCreateRestaurantInput({ ...createPayload, categories: [validId, validId] }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );
  assert.throws(
    () => parseCreateRestaurantInput({ ...createPayload, location: { type: 'Point', coordinates: [200, 41] } }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );
  assert.throws(
    () => parseCreateRestaurantInput({ ...createPayload, priceRange: 5 }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );

  assert.deepEqual(parseUpdateRestaurantInput({ description: '  Atualizado  ' }), { description: 'Atualizado' });
  assert.throws(() => parseUpdateRestaurantInput({}), { status: 400, code: 'INVALID_REQUEST' });
  assert.throws(() => parseUpdateRestaurantInput({ images: [] }), { status: 422, code: 'VALIDATION_ERROR' });

  const defaultQuery = parseRestaurantListQuery({});
  assert.equal(defaultQuery.page, 1);
  assert.equal(defaultQuery.limit, 20);
  assert.equal(defaultQuery.sortBy, 'createdAt');
  assert.equal(defaultQuery.order, 'desc');

  const slugQuery = parseRestaurantListQuery({
    search: 'francesinha',
    city: 'Porto',
    category: 'Portuguesa',
    priceRange: '2',
    minRating: '4',
    sortBy: 'averageRating',
    order: 'desc',
    page: '2',
    limit: '10',
  });
  assert.deepEqual(slugQuery.category, { type: 'slug', value: 'portuguesa' });
  assert.equal(slugQuery.priceRange, 2);
  assert.equal(slugQuery.minRating, 4);
  assert.equal(slugQuery.page, 2);
  assert.equal(slugQuery.limit, 10);

  const idQuery = parseRestaurantListQuery({ category: validId });
  assert.equal(idQuery.category.type, 'id');
  assert.equal(idQuery.category.value.toString(), validId);

  assert.throws(() => parseRestaurantListQuery({ minRating: '6' }), { status: 422, code: 'VALIDATION_ERROR' });
  assert.throws(() => parseRestaurantListQuery({ sortBy: 'invalido' }), { status: 422, code: 'VALIDATION_ERROR' });

  assert.deepEqual(parseRestaurantReviewsQuery({}), { page: 1, limit: 20, order: 'desc' });
  assert.throws(() => parseRestaurantReviewsQuery({ order: 'random' }), { status: 422, code: 'VALIDATION_ERROR' });

  assert.throws(() => createRestaurantsRouter(), /requireAuth|jwtSecret/);
});

test('integração das rotas de restaurantes com MongoDB', { skip: !testUri && 'Define TEST_MONGODB_URI.' }, async (t) => {
  const database = `ratemyplate_restaurants_${randomUUID().replaceAll('-', '')}`;
  const uri = testUri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${database}`);
  const jwtSecret = 'r'.repeat(32);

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

  const [portuguesa, italiana] = await Category.create([
    { name: 'Portuguesa', slug: 'portuguesa', description: 'Cozinha portuguesa' },
    { name: 'Italiana', slug: 'italiana', description: 'Cozinha italiana' },
  ]);

  const passwordHash = await hashPassword('palavra-passe-segura-123');
  const [admin, member] = await User.create([
    {
      username: 'admin-rest',
      name: 'Admin',
      email: 'admin-rest@example.test',
      passwordHash,
      role: 'admin',
      preferences: { favoriteCuisine: portuguesa._id, leastFavoriteCuisine: italiana._id },
    },
    {
      username: 'member-rest',
      name: 'Membro',
      email: 'member-rest@example.test',
      passwordHash,
      role: 'user',
      preferences: { favoriteCuisine: italiana._id, leastFavoriteCuisine: portuguesa._id },
    },
  ]);

  const adminToken = createAccessToken(admin._id, jwtSecret);
  const memberToken = createAccessToken(member._id, jwtSecret);

  const app = express();
  app.use('/api/v1/restaurants', express.json({ limit: '100kb' }), createRestaurantsRouter({ jwtSecret }));
  app.use(notFound);
  app.use(handleError);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/restaurants`;

  const requestJson = (path, { method = 'GET', token, body } = {}) => fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const sampleRestaurant = {
    name: 'Café Majestic',
    description: 'Clássico no Porto',
    address: 'Rua Santa Catarina, 112',
    postalCode: '4000-442',
    city: 'Porto',
    country: 'Portugal',
    location: { type: 'Point', coordinates: [-8.6066, 41.1489] },
    categories: [portuguesa._id.toString()],
    priceRange: 3,
  };

  let createdId;

  await t.test('exige autenticação e restringe escrita ao admin', async () => {
    assert.equal((await requestJson('')).status, 401);

    const memberCreate = await requestJson('', { method: 'POST', token: memberToken, body: sampleRestaurant });
    assert.equal(memberCreate.status, 403);
  });

  await t.test('admin cria restaurante e impede duplicados normalizados', async () => {
    const createResponse = await requestJson('', { method: 'POST', token: adminToken, body: sampleRestaurant });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    createdId = created._id;

    assert.equal(created.name, 'Café Majestic');
    assert.equal(created.createdBy, admin._id.toString());
    assert.equal(created.averageRating, null);
    assert.equal(created.reviewCount, 0);
    assert.equal(created.ratingLabel, 'Sem avaliações');
    assert.equal(created.normalizedName, undefined);
    assert.equal(created.categories[0].slug, 'portuguesa');

    const duplicate = await requestJson('', {
      method: 'POST',
      token: adminToken,
      body: {
        ...sampleRestaurant,
        name: '  cafe   MAJESTIC ',
        address: 'Rua Santa Catarina , 112',
      },
    });
    assert.equal(duplicate.status, 409);
  });

  await t.test('consulta, atualiza e calcula média dinâmica com múltiplas visitas', async () => {
    const updateResponse = await requestJson(`/${createdId}`, {
      method: 'PUT',
      token: adminToken,
      body: { description: 'Histórico no centro do Porto', priceRange: 4 },
    });
    assert.equal(updateResponse.status, 200);
    const updated = await updateResponse.json();
    assert.equal(updated.description, 'Histórico no centro do Porto');
    assert.equal(updated.priceRange, 4);

    // Duas visitas do mesmo utilizador ao mesmo restaurante
    await Review.create([
      {
        restaurantId: createdId,
        userId: member._id,
        visitDate: '2026-10-01T13:00:00Z',
        ratings: { food: 4, service: 4, atmosphere: 5, valueForMoney: 3, overall: 4 },
        pricePerPerson: '22.50',
        comment: 'Primeira visita',
      },
      {
        restaurantId: createdId,
        userId: member._id,
        visitDate: '2026-11-15T20:00:00Z',
        ratings: { food: 5, service: 5, atmosphere: 5, valueForMoney: 4, overall: 5 },
        pricePerPerson: '25.00',
        comment: 'Segunda visita ainda melhor',
      },
    ]);

    const detailResponse = await requestJson(`/${createdId}`, { token: memberToken });
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.reviewCount, 2);
    assert.equal(detail.averageRating, 4.5);
    assert.equal(detail.ratingLabel, '4.5');

    const reviewsResponse = await requestJson(`/${createdId}/reviews`, { token: memberToken });
    assert.equal(reviewsResponse.status, 200);
    const reviewsPayload = await reviewsResponse.json();
    assert.equal(reviewsPayload.pagination.total, 2);
    assert.equal(reviewsPayload.items[0].comment, 'Segunda visita ainda melhor');
    assert.equal(reviewsPayload.items[0].pricePerPerson, '25.00');
    assert.equal(reviewsPayload.items[0].user.username, 'member-rest');
    assert.equal(reviewsPayload.items[0].user.passwordHash, undefined);
  });

  await t.test('pesquisa e filtra restaurantes por categoria, preço, cidade e minRating', async () => {
    const secondResponse = await requestJson('', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Cantina Roma',
        description: 'Massas artesanais',
        address: 'Avenida da Liberdade, 50',
        city: 'Lisboa',
        country: 'Portugal',
        location: { type: 'Point', coordinates: [-9.146, 38.720] },
        categories: [italiana._id.toString()],
        priceRange: 2,
      },
    });
    assert.equal(secondResponse.status, 201);

    const bySlug = await (await requestJson('?category=italiana', { token: memberToken })).json();
    assert.equal(bySlug.pagination.total, 1);
    assert.equal(bySlug.items[0].name, 'Cantina Roma');

    const byMinRating = await (await requestJson('?minRating=4', { token: memberToken })).json();
    assert.equal(byMinRating.pagination.total, 1);
    assert.equal(byMinRating.items[0].name, 'Café Majestic');

    const byCityAndSearch = await (await requestJson('?city=Lisboa&search=massas', { token: memberToken })).json();
    assert.equal(byCityAndSearch.pagination.total, 1);
    assert.equal(byCityAndSearch.items[0].name, 'Cantina Roma');
  });

  await t.test('bloqueia eliminação com referências e permite eliminar sem referências', async () => {
    // Tem reviews -> bloqueado (409)
    const blockedByReview = await requestJson(`/${createdId}`, { method: 'DELETE', token: adminToken });
    assert.equal(blockedByReview.status, 409);

    const second = await Restaurant.findOne({ name: 'Cantina Roma' }).orFail();
    await Favorite.create({ userId: member._id, restaurantId: second._id });

    // Tem favorito -> bloqueado (409)
    const blockedByFavorite = await requestJson(`/${second._id}`, { method: 'DELETE', token: adminToken });
    assert.equal(blockedByFavorite.status, 409);

    await Favorite.deleteMany({ restaurantId: second._id });
    await Wishlist.create({ userId: member._id, restaurantId: second._id, priority: 'high' });

    // Tem wishlist -> bloqueado (409)
    const blockedByWishlist = await requestJson(`/${second._id}`, { method: 'DELETE', token: adminToken });
    assert.equal(blockedByWishlist.status, 409);

    await Wishlist.deleteMany({ restaurantId: second._id });

    // Sem referências -> 204
    const deleted = await requestJson(`/${second._id}`, { method: 'DELETE', token: adminToken });
    assert.equal(deleted.status, 204);

    const afterDelete = await requestJson(`/${second._id}`, { token: memberToken });
    assert.equal(afterDelete.status, 404);
  });
});
