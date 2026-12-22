import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { verifyPassword } from '../src/auth/passwords.js';
import { createAccessToken } from '../src/auth/tokens.js';
import { connectDatabase, disconnectDatabase, isDatabaseReady } from '../src/database.js';
import { createRequireAuth, requireAdmin } from '../src/http/auth.js';
import { handleError } from '../src/http/errors.js';
import { Category, Favorite, Restaurant, Review, User, Wishlist } from '../src/models/index.js';

const run = promisify(execFile);
const seedScript = fileURLToPath(new URL('../scripts/seed.js', import.meta.url));
const testUri = process.env.TEST_MONGODB_URI;

test('integração da fundação com MongoDB', { skip: !testUri && 'Define TEST_MONGODB_URI.' }, async (t) => {
  const database = `rmp_t_${randomUUID().replaceAll('-', '')}`;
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
  assert.equal(mongoose.connection.name, database);

  const password = 'palavra-passe de teste';
  const env = {
    ...process.env,
    MONGODB_URI: uri,
    SEED_ADMIN_USERNAME: 'teste-admin',
    SEED_ADMIN_NAME: 'Administrador de teste',
    SEED_ADMIN_EMAIL: 'admin@example.test',
    SEED_ADMIN_PASSWORD: password,
  };
  await Promise.all([
    run(process.execPath, [seedScript], { env }),
    run(process.execPath, [seedScript], { env: {
      ...env, SEED_ADMIN_USERNAME: 'teste-admin-2', SEED_ADMIN_EMAIL: 'admin2@example.test',
    } }),
  ]);
  const categories = await Category.find().sort('slug');
  const admin = await User.findOne({ role: 'admin' }).select('+passwordHash').orFail();

  await t.test('registo, login, sessão e logout', async (context) => {
    const server = createApp({ jwtSecret: 't'.repeat(32) }).listen(0, '127.0.0.1');
    context.after(() => new Promise((resolve) => server.close(resolve)));
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api/v1`;
    const post = (path, body) => fetch(`${base}/auth/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const catalog = await fetch(`${base}/categories`);
    assert.equal(catalog.status, 200);
    assert.equal((await catalog.json()).length, 5);
    const preferences = { favoriteCuisine: categories[0].id, leastFavoriteCuisine: categories[1].id };
    const data = { name: 'Membro', username: 'membro', email: 'membro@example.test', password, preferences, role: 'admin' };
    for (const leastFavoriteCuisine of [preferences.favoriteCuisine, new mongoose.Types.ObjectId().toString()]) {
      const invalid = await post('register', { ...data, preferences: { ...preferences, leastFavoriteCuisine } });
      assert.equal(invalid.status, 422);
    }
    const registered = await post('register', data);
    assert.equal(registered.status, 201);
    const user = await registered.json();
    assert.equal(user.role, 'user');
    assert.equal(user.passwordHash, undefined);
    assert.equal(user.password, undefined);
    assert.equal((await post('register', { ...data, username: 'outro' })).status, 409);
    assert.equal((await post('register', { ...data, email: 'outro@example.test' })).status, 409);

    const login = await post('login', { email: data.email.toUpperCase(), password });
    assert.equal(login.status, 200);
    const headers = { Authorization: `Bearer ${(await login.json()).token}` };
    const me = await fetch(`${base}/auth/me`, { headers });
    assert.equal(me.status, 200);
    const profile = await me.json();
    assert.equal(profile._id, user._id);
    assert.equal(profile.passwordHash, undefined);
    assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers })).status, 204);

    const userRequest = (id, method = 'GET', body, authHeaders = headers, suffix = '') =>
      fetch(`${base}/users/${id}${suffix}`, {
        method, headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
    const otherProfile = await (await userRequest(admin.id)).json();
    assert.equal(otherProfile.name, admin.name);
    assert.equal(otherProfile.email, undefined);
    assert.equal((await userRequest(admin.id, 'PUT', { name: 'Outra pessoa' })).status, 403);
    assert.equal((await userRequest(admin.id, 'DELETE')).status, 403);

    const updated = await userRequest(user._id, 'PUT', {
      bio: 'Gosto de experimentar restaurantes.', role: 'admin', active: false,
      preferences: { favoriteCuisine: preferences.leastFavoriteCuisine, leastFavoriteCuisine: preferences.favoriteCuisine },
    });
    assert.equal(updated.status, 200);
    const updatedUser = await updated.json();
    assert.equal(updatedUser.role, 'user');
    assert.equal(updatedUser.active, true);
    assert.equal(updatedUser.preferences.favoriteCuisine, preferences.leastFavoriteCuisine);
    assert.equal(updatedUser.bio, 'Gosto de experimentar restaurantes.');
    assert.equal((await userRequest(user._id, 'PUT', {
      preferences: { ...preferences, leastFavoriteCuisine: preferences.favoriteCuisine },
    })).status, 422);

    const newPassword = 'nova palavra-passe de teste';
    assert.equal((await userRequest(user._id, 'PATCH', {
      currentPassword: 'incorreta', newPassword,
    }, headers, '/password')).status, 403);
    assert.equal((await userRequest(user._id, 'PATCH', {
      currentPassword: password, newPassword,
    }, headers, '/password')).status, 204);
    assert.equal((await post('login', { email: data.email, password: newPassword })).status, 200);

    const adminHeaders = { Authorization: `Bearer ${createAccessToken(admin.id, 't'.repeat(32))}` };
    assert.equal((await userRequest(admin.id, 'DELETE', undefined, adminHeaders)).status, 409);
    const wrong = await post('login', { email: data.email, password: 'palavra-passe errada' });
    assert.equal(wrong.status, 401);
    assert.equal((await userRequest(user._id, 'DELETE')).status, 204);
    assert.equal((await User.findById(user._id)).active, false);
    const activeUsers = await (await fetch(`${base}/users`, { headers: adminHeaders })).json();
    assert.ok(activeUsers.every((entry) => entry._id !== user._id && entry.email === undefined));
    const inactive = await post('login', { email: data.email, password: newPassword });
    assert.equal(inactive.status, 401);
    assert.deepEqual(await inactive.json(), await wrong.json());
    assert.equal((await fetch(`${base}/auth/me`, { headers })).status, 401);
  });

  await t.test('seed repetível, preserva categorias e guarda apenas o hash', async () => {
    await Category.updateOne({ _id: categories[0]._id }, { name: 'Categoria alterada' });
    await run(process.execPath, [seedScript], { env });
    assert.equal(await Category.countDocuments(), 5);
    assert.equal((await Category.findById(categories[0]._id)).name, 'Categoria alterada');
    assert.equal(await User.countDocuments({ role: 'admin' }), 1);
    assert.equal(await verifyPassword(password, admin.passwordHash), true);
    assert.equal(admin.toJSON().passwordHash, undefined);
    assert.equal((await User.findById(admin._id)).passwordHash, undefined);
  });

  const restaurantData = {
    name: 'Café Teste',
    address: 'Praça Um, 1',
    city: 'Porto',
    country: 'Portugal',
    location: { type: 'Point', coordinates: [-8.611, 41.149] },
    categories: [categories[0]._id],
    createdBy: admin._id,
  };
  const restaurant = await Restaurant.create(restaurantData);

  await t.test('preferências, referências e unicidade por nome e morada', async () => {
    const user = new User({
      username: 'preferencias', name: 'Teste de preferências', email: 'user@example.test',
      passwordHash: admin.passwordHash,
      preferences: { favoriteCuisine: categories[0]._id, leastFavoriteCuisine: categories[0]._id },
    });
    await assert.rejects(user.save(), { name: 'ValidationError' });
    user.preferences.leastFavoriteCuisine = new mongoose.Types.ObjectId();
    await assert.rejects(user.save(), { name: 'ValidationError' });
    await assert.rejects(Restaurant.create({ ...restaurantData, name: 'Outro', categories: [new mongoose.Types.ObjectId()] }),
      { name: 'ValidationError' });
    await assert.rejects(Restaurant.create({ ...restaurantData, name: ' CAFE  teste ', address: 'Praca Um , 1' }),
      { code: 11000 });

    const indexes = await Restaurant.collection.indexes();
    assert.ok(indexes.some((index) => index.key.location === '2dsphere'));
  });

  await t.test('visitas repetidas, preços decimais e listas independentes', async () => {
    const entry = { restaurantId: restaurant._id, userId: admin._id };
    const ratings = { food: 5, service: 4, atmosphere: 4, valueForMoney: 5, overall: 5 };
    const review = await Review.create({ ...entry, ratings, visitDate: '2026-01-02T18:00:00Z', pricePerPerson: '18.50' });
    await Review.create({ ...entry, ratings, visitDate: '2026-01-04T18:00:00Z' });
    assert.equal(await Review.countDocuments(entry), 2);
    assert.equal(review.toJSON().pricePerPerson, '18.50');
    await assert.rejects(Review.create({ ...entry, ratings, visitDate: new Date(), pricePerPerson: '-0.01' }),
      { name: 'ValidationError' });

    await Favorite.create(entry);
    await Wishlist.create(entry);
    await assert.rejects(Favorite.create(entry), { code: 11000 });
    assert.equal(await Wishlist.countDocuments(entry), 1);
  });

  await t.test('wishlist: adicionar, consultar, editar e remover', async (context) => {
    const secret = 'w'.repeat(32);
    const member = await User.create({
      name: 'Membro wishlist', username: 'membro-wishlist', email: 'wishlist@example.test',
      passwordHash: admin.passwordHash, preferences: admin.preferences,
    });
    const server = createApp({ jwtSecret: secret }).listen(0, '127.0.0.1');
    context.after(() => new Promise((resolve) => server.close(resolve)));
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/api/v1/wishlist`;
    const headers = {
      Authorization: `Bearer ${createAccessToken(member.id, secret)}`,
      'Content-Type': 'application/json',
    };
    const add = (body) => fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });

    assert.equal((await fetch(url)).status, 401);
    const empty = await fetch(url, { headers });
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), []);
    assert.equal((await add({ restaurantId: new mongoose.Types.ObjectId() })).status, 422);
    assert.equal((await add({ restaurantId: restaurant.id, priority: 'urgent' })).status, 422);

    const created = await add({ restaurantId: restaurant.id, userId: admin.id });
    assert.equal(created.status, 201);
    const entry = await created.json();
    assert.equal(entry.userId, member.id);
    assert.equal(entry.priority, 'medium');
    assert.equal(entry.notes, '');
    assert.equal((await add({ restaurantId: restaurant.id })).status, 409);

    const listed = await fetch(url, { headers });
    assert.equal(listed.status, 200);
    assert.deepEqual((await listed.json()).map(({ _id, restaurantId, restaurantName }) => ({
      _id, restaurantId, restaurantName,
    })), [{ _id: entry._id, restaurantId: restaurant.id, restaurantName: restaurant.name }]);

    const adminHeaders = { ...headers, Authorization: `Bearer ${createAccessToken(admin.id, secret)}` };
    const otherList = await fetch(new URL(`users/${member.id}/wishlist`, url), { headers: adminHeaders });
    assert.equal(otherList.status, 200);
    assert.deepEqual((await otherList.json()).map((item) => item._id), [entry._id]);

    const entryUrl = `${url}/${entry._id}`;
    const edit = (body, authHeaders = headers) => fetch(entryUrl, {
      method: 'PUT', headers: authHeaders, body: JSON.stringify(body),
    });
    assert.equal((await edit({ priority: 'high' }, adminHeaders)).status, 403);
    assert.equal((await fetch(entryUrl, { method: 'DELETE', headers: adminHeaders })).status, 403);
    assert.equal((await edit({ notes: 12 })).status, 422);

    const updated = await edit({ notes: 'Experimentar a francesinha' });
    assert.equal(updated.status, 200);
    const saved = await updated.json();
    assert.equal(saved.notes, 'Experimentar a francesinha');
    assert.equal(saved.priority, 'medium');
    assert.equal(saved.restaurantId, restaurant.id);

    const removed = await fetch(entryUrl, { method: 'DELETE', headers });
    assert.equal(removed.status, 204);
    assert.deepEqual(await (await fetch(url, { headers })).json(), []);
    assert.equal((await edit({ priority: 'high' })).status, 404);
  });

  await t.test('histórico próprio e de outros membros mantém visitas repetidas', async (context) => {
    const secret = 'h'.repeat(32);
    const member = await User.create({
      name: 'Outro membro', username: 'outro-membro', email: 'historico@example.test',
      passwordHash: admin.passwordHash, preferences: admin.preferences,
    });
    const server = createApp({ jwtSecret: secret }).listen(0, '127.0.0.1');
    context.after(() => new Promise((resolve) => server.close(resolve)));
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api/v1/users`;
    const headers = { Authorization: `Bearer ${createAccessToken(member.id, secret)}` };
    const history = (id, path) => fetch(`${base}/${id}/${path}`, { headers });

    assert.equal((await fetch(`${base}/${admin.id}/visits`)).status, 401);
    assert.equal((await history(new mongoose.Types.ObjectId(), 'visits')).status, 404);
    const ownVisits = await history(member.id, 'visits');
    assert.equal(ownVisits.status, 200);
    assert.deepEqual(await ownVisits.json(), []);

    const visitsResponse = await history(admin.id, 'visits');
    assert.equal(visitsResponse.status, 200);
    const visits = await visitsResponse.json();
    assert.deepEqual(visits.map((visit) => visit.visitDate), [
      '2026-01-04T18:00:00.000Z', '2026-01-02T18:00:00.000Z',
    ]);
    assert.ok(visits.every((visit) => visit.restaurant._id === restaurant.id && visit.rating === 5));

    const reviewsResponse = await history(admin.id, 'reviews');
    assert.equal(reviewsResponse.status, 200);
    const reviews = await reviewsResponse.json();
    assert.deepEqual(reviews.map((review) => review._id), visits.map((visit) => visit._id));
    assert.equal(reviews[1].pricePerPerson, '18.50');

    const restaurantsResponse = await history(admin.id, 'restaurants');
    assert.equal(restaurantsResponse.status, 200);
    assert.deepEqual((await restaurantsResponse.json()).map((entry) => entry._id), [restaurant.id]);
  });

  await t.test('API ligada e permissões refletem alterações da conta', async (context) => {
    const secret = 's'.repeat(32);
    const token = createAccessToken(admin._id, secret);
    const app = express();
    app.get('/protegida', createRequireAuth(secret), requireAdmin, (_request, response) => response.sendStatus(204));
    app.use(createApp());
    app.use(handleError);

    const server = app.listen(0, '127.0.0.1');
    context.after(() => new Promise((resolve) => server.close(resolve)));
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}`;
    const request = () => fetch(`${url}/protegida`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal((await fetch(`${url}/api/v1/health`)).status, 200);
    assert.equal((await request()).status, 204);

    admin.role = 'user';
    await admin.save();
    assert.equal((await request()).status, 403);
    await assert.rejects(Restaurant.create({ ...restaurantData, name: 'Outro restaurante' }), { name: 'ValidationError' });
    restaurant.description = 'Estabelecimento já registado';
    await restaurant.save();

    admin.active = false;
    await admin.save();
    assert.equal((await request()).status, 401);
  });
});
