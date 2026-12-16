import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import { createAccessToken } from '../src/auth/tokens.js';
import { createCategoriesRouter } from '../src/categories/routes.js';
import {
  normalizeSlug,
  parseCategoryId,
  parseCreateCategoryInput,
  parseUpdateCategoryInput,
} from '../src/categories/validation.js';
import { connectDatabase, disconnectDatabase, isDatabaseReady } from '../src/database.js';
import { Category, Restaurant, User } from '../src/models/index.js';

const testUri = process.env.TEST_MONGODB_URI;

test('validação de inputs e normalização de slug de categorias', () => {
  const validId = new mongoose.Types.ObjectId().toString();
  assert.equal(parseCategoryId(validId).toString(), validId);
  assert.throws(() => parseCategoryId('id-invalido'), { status: 400, code: 'INVALID_REQUEST' });

  assert.equal(normalizeSlug('Cozinha Árabe & Libanesa!'), 'cozinha-arabe-libanesa');

  const autoSlug = parseCreateCategoryInput({
    name: '  Comida Japonesa  ',
    description: '  Sushi e ramen  ',
  });
  assert.deepEqual(autoSlug, {
    name: 'Comida Japonesa',
    slug: 'comida-japonesa',
    description: 'Sushi e ramen',
  });

  const explicitSlug = parseCreateCategoryInput({
    name: 'Tailandesa',
    slug: '  Thai Food  ',
    icon: null,
  });
  assert.deepEqual(explicitSlug, {
    name: 'Tailandesa',
    slug: 'thai-food',
    icon: null,
  });

  assert.throws(() => parseCreateCategoryInput({ name: '   ' }), { status: 422, code: 'VALIDATION_ERROR' });
  assert.throws(() => parseCreateCategoryInput({ name: 'Teste', slug: '!!!' }), { status: 422, code: 'VALIDATION_ERROR' });
  assert.throws(() => parseCreateCategoryInput({ name: 'Teste', extra: true }), { status: 422, code: 'VALIDATION_ERROR' });
  assert.throws(() => parseCreateCategoryInput(null), { status: 400, code: 'INVALID_REQUEST' });

  assert.deepEqual(parseUpdateCategoryInput({ slug: 'Nova Cozinha', icon: 'utensils' }), {
    slug: 'nova-cozinha',
    icon: 'utensils',
  });
  assert.throws(() => parseUpdateCategoryInput({}), { status: 400, code: 'INVALID_REQUEST' });
  assert.throws(() => parseUpdateCategoryInput({ createdAt: new Date() }), { status: 422, code: 'VALIDATION_ERROR' });

  assert.throws(() => createCategoriesRouter(), /requireAuth|jwtSecret/);
});

test('integração das rotas /api/v1/categories com MongoDB', { skip: !testUri && 'Define TEST_MONGODB_URI.' }, async (t) => {
  const database = `ratemyplate_categories_${randomUUID().replaceAll('-', '')}`;
  const uri = testUri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${database}`);
  const jwtSecret = 'c'.repeat(32);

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

  const [portuguesa, italiana, mexicana] = await Category.create([
    { name: 'Portuguesa', slug: 'portuguesa', description: 'Cozinha portuguesa' },
    { name: 'Italiana', slug: 'italiana', description: 'Cozinha italiana' },
    { name: 'Mexicana', slug: 'mexicana', description: 'Cozinha mexicana' },
  ]);

  const passwordHash = await hashPassword('palavra-passe-segura-123');
  const [admin, member] = await User.create([
    {
      username: 'admin-cat',
      name: 'Admin',
      email: 'admin-cat@example.test',
      passwordHash,
      role: 'admin',
      preferences: { favoriteCuisine: portuguesa._id, leastFavoriteCuisine: italiana._id },
    },
    {
      username: 'member-cat',
      name: 'Membro',
      email: 'member-cat@example.test',
      passwordHash,
      role: 'user',
      preferences: { favoriteCuisine: italiana._id, leastFavoriteCuisine: portuguesa._id },
    },
  ]);

  const adminToken = createAccessToken(admin._id, jwtSecret);
  const memberToken = createAccessToken(member._id, jwtSecret);

  const server = createServer(createApp({ jwtSecret })).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/categories`;

  const requestJson = (path, { method = 'GET', token, body } = {}) => fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  await t.test('GET /categories é público e GET /categories/:id exige autenticação', async () => {
    const publicList = await requestJson('');
    assert.equal(publicList.status, 200);
    const listData = await publicList.json();
    assert.equal(listData.items.length, 3);
    assert.equal(listData.items[0].slug, 'italiana');
    assert.equal(listData.items[0].icon, null);
    assert.match(listData.items[0].createdAt, /Z$/);

    assert.equal((await requestJson(`/${portuguesa._id}`)).status, 401);

    const detailResponse = await requestJson(`/${portuguesa._id}`, { token: memberToken });
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.slug, 'portuguesa');

    assert.equal((await requestJson(`/${new mongoose.Types.ObjectId()}`, { token: memberToken })).status, 404);
    assert.equal((await requestJson('/id-invalido', { token: memberToken })).status, 400);
  });

  let createdId;

  await t.test('apenas admin pode criar, atualizar e eliminar categorias', async () => {
    assert.equal((await requestJson('', { method: 'POST', body: { name: 'Japonesa' } })).status, 401);
    assert.equal((await requestJson('', { method: 'POST', token: memberToken, body: { name: 'Japonesa' } })).status, 403);
    assert.equal((await requestJson(`/${mexicana._id}`, { method: 'PUT', token: memberToken, body: { name: 'Tex-Mex' } })).status, 403);
    assert.equal((await requestJson(`/${mexicana._id}`, { method: 'DELETE', token: memberToken })).status, 403);
  });

  await t.test('admin cria e atualiza categoria com validação de slug único (409)', async () => {
    const createResponse = await requestJson('', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Cozinha Japonesa', description: 'Sushi e izakaya', icon: 'sushi' },
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    createdId = created._id;
    assert.equal(created.slug, 'cozinha-japonesa');
    assert.equal(created.icon, 'sushi');

    const duplicateCreate = await requestJson('', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Outra', slug: 'Cozinha Japonesa' },
    });
    assert.equal(duplicateCreate.status, 409);

    const updateResponse = await requestJson(`/${createdId}`, {
      method: 'PUT',
      token: adminToken,
      body: { name: 'Japonesa', slug: 'japonesa' },
    });
    assert.equal(updateResponse.status, 200);
    assert.equal((await updateResponse.json()).slug, 'japonesa');

    const duplicateUpdate = await requestJson(`/${createdId}`, {
      method: 'PUT',
      token: adminToken,
      body: { slug: 'portuguesa' },
    });
    assert.equal(duplicateUpdate.status, 409);
  });

  await t.test('bloqueia eliminação (409) com referências em restaurantes ou utilizadores e permite sem referências (204)', async () => {
    // Referenciada em users.preferences.favoriteCuisine
    assert.equal((await requestJson(`/${portuguesa._id}`, { method: 'DELETE', token: adminToken })).status, 409);

    // Referenciada em users.preferences.leastFavoriteCuisine
    assert.equal((await requestJson(`/${italiana._id}`, { method: 'DELETE', token: adminToken })).status, 409);

    // Referenciada em restaurants.categories
    const restaurant = await Restaurant.create({
      name: 'Taqueria Teste',
      address: 'Rua do Taco, 5',
      city: 'Porto',
      country: 'Portugal',
      location: { type: 'Point', coordinates: [-8.611, 41.149] },
      categories: [mexicana._id],
      createdBy: admin._id,
    });
    assert.equal((await requestJson(`/${mexicana._id}`, { method: 'DELETE', token: adminToken })).status, 409);

    // Remover referência no restaurante -> agora já pode eliminar (204)
    await Restaurant.deleteOne({ _id: restaurant._id });
    assert.equal((await requestJson(`/${mexicana._id}`, { method: 'DELETE', token: adminToken })).status, 204);
    assert.equal((await requestJson(`/${mexicana._id}`, { token: memberToken })).status, 404);

    // Categoria criada sem referências -> 204
    assert.equal((await requestJson(`/${createdId}`, { method: 'DELETE', token: adminToken })).status, 204);
  });
});
