import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createAccessToken } from '../src/auth/tokens.js';
import { connectDatabase, disconnectDatabase, isDatabaseReady } from '../src/database.js';
import { Category, Restaurant, Review, User } from '../src/models/index.js';

const testUri = process.env.TEST_MONGODB_URI;

test('API de avaliações', { skip: !testUri && 'Define TEST_MONGODB_URI.' }, async (t) => {
  const database = `rmp_reviews_${randomUUID().replaceAll('-', '')}`;
  const uri = testUri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${database}`);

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

  const category = await Category.create({
    name: `Categoria ${randomUUID()}`,
    slug: `categoria-${randomUUID().slice(0, 8)}`,
  });
  const otherCategory = await Category.create({
    name: `Outra categoria ${randomUUID()}`,
    slug: `outra-${randomUUID().slice(0, 8)}`,
  });
  const preferences = {
    favoriteCuisine: category._id,
    leastFavoriteCuisine: otherCategory._id,
  };
  const member = await User.create({
    name: 'Membro',
    username: `membro-${randomUUID().slice(0, 8)}`,
    email: `membro-${randomUUID()}@example.test`,
    passwordHash: 'hash-teste',
    preferences,
  });
  const admin = await User.create({
    name: 'Administrador',
    username: `admin-${randomUUID().slice(0, 8)}`,
    email: `admin-${randomUUID()}@example.test`,
    passwordHash: 'hash-teste',
    role: 'admin',
    preferences,
  });
  const restaurant = await Restaurant.create({
    name: 'Restaurante Teste',
    address: 'Rua Teste, 1',
    city: 'Porto',
    country: 'Portugal',
    location: { type: 'Point', coordinates: [-8.611, 41.149] },
    categories: [category._id],
    createdBy: admin._id,
  });

  const secret = 'r'.repeat(32);
  const server = createApp({ jwtSecret: secret }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/v1/reviews`;
  const memberHeaders = { Authorization: `Bearer ${createAccessToken(member._id, secret)}` };
  const adminHeaders = { Authorization: `Bearer ${createAccessToken(admin._id, secret)}` };
  const postReview = (body, headers = memberHeaders) => fetch(base, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  await t.test('401 sem token', async () => {
    assert.equal((await fetch(base)).status, 401);
  });

  const ratings = { food: 5, service: 4, atmosphere: 4, valueForMoney: 5, overall: 5 };
  let firstReview;

  await t.test('201 com userId do token e 404 para restaurante inexistente', async () => {
    const response = await postReview({
      restaurantId: restaurant.id,
      userId: admin.id,
      visitDate: '2026-01-02T18:00:00Z',
      ratings,
      pricePerPerson: 18.5,
    });
    assert.equal(response.status, 201);
    firstReview = await response.json();
    assert.equal(firstReview.userId, member.id);
    assert.equal(firstReview.pricePerPerson, 18.5);

    const missing = await postReview({
      restaurantId: new mongoose.Types.ObjectId().toString(),
      visitDate: '2026-01-02T18:00:00Z',
      ratings,
    });
    assert.equal(missing.status, 404);
  });

  await t.test('422 para nota 6 e permite duas visitas repetidas', async () => {
    const invalid = await postReview({
      restaurantId: restaurant.id,
      visitDate: '2026-01-03T18:00:00Z',
      ratings: { ...ratings, food: 6 },
    });
    assert.equal(invalid.status, 422);

    const repeated = await postReview({
      restaurantId: restaurant.id,
      visitDate: '2026-01-04T18:00:00Z',
      ratings,
    });
    assert.equal(repeated.status, 201);
    assert.equal(await Review.countDocuments({ restaurantId: restaurant._id, userId: member._id }), 2);
  });

  await t.test('403 ao editar a avaliação de outro utilizador', async () => {
    const adminReview = await Review.create({
      restaurantId: restaurant._id,
      userId: admin._id,
      visitDate: '2026-01-05T18:00:00Z',
      ratings,
    });
    const response = await fetch(`${base}/${adminReview.id}`, {
      method: 'PUT',
      headers: { ...memberHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ comment: 'Tentativa indevida' }),
    });
    assert.equal(response.status, 403);
  });

  await t.test('204 quando admin elimina uma avaliação', async () => {
    const response = await fetch(`${base}/${firstReview._id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert.equal(response.status, 204);
  });
});
