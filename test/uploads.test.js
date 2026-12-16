import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import { createAccessToken } from '../src/auth/tokens.js';
import { connectDatabase, disconnectDatabase, isDatabaseReady } from '../src/database.js';
import { Category, Restaurant, Review, User } from '../src/models/index.js';
import { createUploadsRouter } from '../src/uploads/routes.js';
import { deleteStoredImage, resolveSafeUploadPath } from '../src/uploads/storage.js';
import {
  parseObjectIdParam,
  validateImageFile,
  validateUploadedAvatar,
  validateUploadedImages,
} from '../src/uploads/validation.js';

const testUri = process.env.TEST_MONGODB_URI;

const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const VALID_WEBP = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

test('validação de ficheiros e proteção anti-path traversal', async (t) => {
  const validId = new mongoose.Types.ObjectId().toString();
  assert.equal(parseObjectIdParam(validId, 'imagem').toString(), validId);
  assert.throws(() => parseObjectIdParam('invalido', 'imagem'), { status: 400, code: 'INVALID_REQUEST' });

  assert.equal(
    validateImageFile({ buffer: VALID_PNG, mimetype: 'image/png', originalname: 'foto.png' }).extension,
    '.png',
  );
  assert.equal(
    validateImageFile({ buffer: VALID_JPEG, mimetype: 'image/jpeg', originalname: 'prato.jpeg' }).extension,
    '.jpg',
  );
  assert.equal(
    validateImageFile({ buffer: VALID_WEBP, mimetype: 'image/webp', originalname: 'avatar.webp' }).extension,
    '.webp',
  );

  // Rejeições estritas com 422 VALIDATION_ERROR
  assert.throws(
    () => validateImageFile({ buffer: Buffer.from('texto falso'), mimetype: 'image/jpeg', originalname: 'fake.jpg' }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );
  assert.throws(
    () => validateImageFile({ buffer: VALID_PNG, mimetype: 'image/png', originalname: 'errado.jpg' }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );
  assert.throws(
    () => validateImageFile({ buffer: Buffer.from('texto'), mimetype: 'text/plain', originalname: 'nota.txt' }),
    { status: 422, code: 'VALIDATION_ERROR' },
  );
  assert.throws(() => validateUploadedImages([]), { status: 422, code: 'VALIDATION_ERROR' });
  assert.throws(() => validateUploadedAvatar(undefined), { status: 422, code: 'VALIDATION_ERROR' });

  // Proteção anti-path traversal
  const tempRoot = await mkdtemp(path.join(tmpdir(), 'ratemyplate-traversal-'));
  const uploadsDir = path.join(tempRoot, 'uploads');
  const outsideFile = path.join(tempRoot, 'fora.txt');
  await writeFile(outsideFile, 'segredo');
  t.after(() => rm(tempRoot, { recursive: true, force: true }));

  assert.equal(resolveSafeUploadPath('/uploads/../fora.txt', uploadsDir), null);
  assert.equal(resolveSafeUploadPath('/uploads/..\\fora.txt', uploadsDir), null);
  assert.equal(resolveSafeUploadPath('/uploads/sub/foto.png', uploadsDir), null);
  assert.equal(resolveSafeUploadPath('/public/foto.png', uploadsDir), null);
  assert.equal(await deleteStoredImage('/uploads/../fora.txt', uploadsDir), false);
  assert.equal(await fileExists(outsideFile), true);

  assert.throws(() => createUploadsRouter(), /requireAuth|jwtSecret/);
});

test('integração das rotas de uploads com MongoDB e disco', { skip: !testUri && 'Define TEST_MONGODB_URI.' }, async (t) => {
  const database = `ratemyplate_uploads_${randomUUID().replaceAll('-', '')}`;
  const uri = testUri.replace(/^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?/, `$1/${database}`);
  const jwtSecret = 'u'.repeat(32);
  const uploadsDir = await mkdtemp(path.join(tmpdir(), 'ratemyplate-uploads-'));

  t.after(async () => {
    try {
      if (isDatabaseReady() && mongoose.connection.name === database) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await disconnectDatabase();
      await rm(uploadsDir, { recursive: true, force: true });
    }
  });

  await connectDatabase(uri);

  const [portuguesa, italiana] = await Category.create([
    { name: 'Portuguesa', slug: 'portuguesa' },
    { name: 'Italiana', slug: 'italiana' },
  ]);

  const passwordHash = await hashPassword('palavra-passe-segura-123');
  const [admin, author, otherUser] = await User.create([
    {
      username: 'admin-up',
      name: 'Admin',
      email: 'admin-up@example.test',
      passwordHash,
      role: 'admin',
      preferences: { favoriteCuisine: portuguesa._id, leastFavoriteCuisine: italiana._id },
    },
    {
      username: 'author-up',
      name: 'Autor',
      email: 'author-up@example.test',
      passwordHash,
      role: 'user',
      preferences: { favoriteCuisine: italiana._id, leastFavoriteCuisine: portuguesa._id },
    },
    {
      username: 'other-up',
      name: 'Outro',
      email: 'other-up@example.test',
      passwordHash,
      role: 'user',
      preferences: { favoriteCuisine: portuguesa._id, leastFavoriteCuisine: italiana._id },
    },
  ]);

  const restaurant = await Restaurant.create({
    name: 'Tasca dos Uploads',
    address: 'Rua da Foto, 10',
    city: 'Porto',
    country: 'Portugal',
    location: { type: 'Point', coordinates: [-8.611, 41.149] },
    categories: [portuguesa._id],
    createdBy: admin._id,
  });

  const review = await Review.create({
    restaurantId: restaurant._id,
    userId: author._id,
    visitDate: '2026-11-20T20:00:00Z',
    ratings: { food: 5, service: 4, atmosphere: 4, valueForMoney: 5, overall: 5 },
    comment: 'Ótimo prato',
  });

  const adminToken = createAccessToken(admin._id, jwtSecret);
  const authorToken = createAccessToken(author._id, jwtSecret);
  const otherToken = createAccessToken(otherUser._id, jwtSecret);

  const server = createServer(createApp({
    jwtSecret,
    uploadsDir,
    maxFileSizeBytes: 2048,
  })).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const apiBase = `${origin}/api/v1`;

  const uploadForm = (url, { token, field, files = [] }) => {
    const form = new FormData();
    for (const file of files) {
      form.append(field, new Blob([file.buffer], { type: file.mime }), file.name);
    }
    return fetch(`${apiBase}${url}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
  };

  const deleteRequest = (url, { token } = {}) => fetch(`${apiBase}${url}`, {
    method: 'DELETE',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  await t.test('todas as rotas exigem autenticação (401)', async () => {
    const fakeId = new mongoose.Types.ObjectId();
    assert.equal((await uploadForm(`/restaurants/${restaurant._id}/images`, { field: 'images' })).status, 401);
    assert.equal((await deleteRequest(`/restaurants/${restaurant._id}/images/${fakeId}`)).status, 401);
    assert.equal((await uploadForm(`/reviews/${review._id}/images`, { field: 'images' })).status, 401);
    assert.equal((await deleteRequest(`/reviews/${review._id}/images/${fakeId}`)).status, 401);
    assert.equal((await uploadForm(`/users/${author._id}/avatar`, { field: 'avatar' })).status, 401);
    assert.equal((await deleteRequest(`/users/${author._id}/avatar`)).status, 401);
  });

  await t.test('restaurantes: apenas admin adiciona e remove imagens com limpeza do disco', async () => {
    const forbiddenAdd = await uploadForm(`/restaurants/${restaurant._id}/images`, {
      token: authorToken,
      field: 'images',
      files: [{ buffer: VALID_PNG, mime: 'image/png', name: 'sala.png' }],
    });
    assert.equal(forbiddenAdd.status, 403);

    const addRes = await uploadForm(`/restaurants/${restaurant._id}/images`, {
      token: adminToken,
      field: 'images',
      files: [
        { buffer: VALID_PNG, mime: 'image/png', name: 'sala.png' },
        { buffer: VALID_JPEG, mime: 'image/jpeg', name: 'prato.jpg' },
      ],
    });
    assert.equal(addRes.status, 201);
    const { images } = await addRes.json();
    assert.equal(images.length, 2);
    assert.match(images[0].url, /^\/uploads\/.+\.png$/);
    assert.match(images[1].url, /^\/uploads\/.+\.jpg$/);

    // Ficheiro servido via GET /uploads/...
    const served = await fetch(`${origin}${images[0].url}`);
    assert.equal(served.status, 200);

    const forbiddenDelete = await deleteRequest(`/restaurants/${restaurant._id}/images/${images[0]._id}`, {
      token: authorToken,
    });
    assert.equal(forbiddenDelete.status, 403);

    const deleteRes = await deleteRequest(`/restaurants/${restaurant._id}/images/${images[0]._id}`, {
      token: adminToken,
    });
    assert.equal(deleteRes.status, 204);

    // Ficheiro removido do disco e da BD
    const diskPath = resolveSafeUploadPath(images[0].url, uploadsDir);
    assert.equal(await fileExists(diskPath), false);
    const updatedRestaurant = await Restaurant.findById(restaurant._id).lean();
    assert.equal(updatedRestaurant.images.length, 1);

    assert.equal(
      (await deleteRequest(`/restaurants/${restaurant._id}/images/${images[0]._id}`, { token: adminToken })).status,
      404,
    );
  });

  await t.test('reviews: apenas autor adiciona; autor ou admin removem', async () => {
    // Outro utilizador e admin não podem adicionar imagens à review do autor
    assert.equal(
      (await uploadForm(`/reviews/${review._id}/images`, {
        token: otherToken,
        field: 'images',
        files: [{ buffer: VALID_PNG, mime: 'image/png', name: 'r1.png' }],
      })).status,
      403,
    );
    assert.equal(
      (await uploadForm(`/reviews/${review._id}/images`, {
        token: adminToken,
        field: 'images',
        files: [{ buffer: VALID_PNG, mime: 'image/png', name: 'r1.png' }],
      })).status,
      403,
    );

    const addRes = await uploadForm(`/reviews/${review._id}/images`, {
      token: authorToken,
      field: 'images',
      files: [
        { buffer: VALID_PNG, mime: 'image/png', name: 'r1.png' },
        { buffer: VALID_WEBP, mime: 'image/webp', name: 'r2.webp' },
      ],
    });
    assert.equal(addRes.status, 201);
    const { images } = await addRes.json();
    assert.equal(images.length, 2);

    // Outro utilizador não pode remover
    assert.equal(
      (await deleteRequest(`/reviews/${review._id}/images/${images[0]._id}`, { token: otherToken })).status,
      403,
    );

    // Autor pode remover
    assert.equal(
      (await deleteRequest(`/reviews/${review._id}/images/${images[0]._id}`, { token: authorToken })).status,
      204,
    );
    assert.equal(await fileExists(resolveSafeUploadPath(images[0].url, uploadsDir)), false);

    // Admin pode remover (moderação)
    assert.equal(
      (await deleteRequest(`/reviews/${review._id}/images/${images[1]._id}`, { token: adminToken })).status,
      204,
    );
    assert.equal(await fileExists(resolveSafeUploadPath(images[1].url, uploadsDir)), false);
  });

  await t.test('avatares: apenas próprio utilizador, substitui limpando antigo e DELETE é idempotente', async () => {
    // Idempotente quando user.avatar já é null -> 204
    assert.equal((await deleteRequest(`/users/${author._id}/avatar`, { token: authorToken })).status, 204);

    // Outro utilizador e admin não podem alterar ou apagar avatar alheio
    assert.equal(
      (await uploadForm(`/users/${author._id}/avatar`, {
        token: otherToken,
        field: 'avatar',
        files: [{ buffer: VALID_PNG, mime: 'image/png', name: 'a1.png' }],
      })).status,
      403,
    );
    assert.equal(
      (await uploadForm(`/users/${author._id}/avatar`, {
        token: adminToken,
        field: 'avatar',
        files: [{ buffer: VALID_PNG, mime: 'image/png', name: 'a1.png' }],
      })).status,
      403,
    );
    assert.equal((await deleteRequest(`/users/${author._id}/avatar`, { token: adminToken })).status, 403);

    // Upload inicial do próprio utilizador
    const firstRes = await uploadForm(`/users/${author._id}/avatar`, {
      token: authorToken,
      field: 'avatar',
      files: [{ buffer: VALID_PNG, mime: 'image/png', name: 'a1.png' }],
    });
    assert.equal(firstRes.status, 200);
    const { avatar: firstUrl } = await firstRes.json();
    assert.equal(await fileExists(resolveSafeUploadPath(firstUrl, uploadsDir)), true);

    // Substituição limpa o ficheiro anterior
    const secondRes = await uploadForm(`/users/${author._id}/avatar`, {
      token: authorToken,
      field: 'avatar',
      files: [{ buffer: VALID_JPEG, mime: 'image/jpeg', name: 'a2.jpg' }],
    });
    assert.equal(secondRes.status, 200);
    const { avatar: secondUrl } = await secondRes.json();
    assert.notEqual(secondUrl, firstUrl);
    assert.equal(await fileExists(resolveSafeUploadPath(firstUrl, uploadsDir)), false);
    assert.equal(await fileExists(resolveSafeUploadPath(secondUrl, uploadsDir)), true);

    // Eliminação limpa disco e repõe avatar a null
    assert.equal((await deleteRequest(`/users/${author._id}/avatar`, { token: authorToken })).status, 204);
    assert.equal(await fileExists(resolveSafeUploadPath(secondUrl, uploadsDir)), false);
    assert.equal((await User.findById(author._id).lean()).avatar, null);
  });

  await t.test('validações de ficheiro devolvem sempre 422 VALIDATION_ERROR', async () => {
    // Sem ficheiro
    const missingRes = await uploadForm(`/users/${author._id}/avatar`, {
      token: authorToken,
      field: 'avatar',
      files: [],
    });
    assert.equal(missingRes.status, 422);
    assert.equal((await missingRes.json()).error.code, 'VALIDATION_ERROR');

    // Magic bytes inválidos
    const fakeRes = await uploadForm(`/users/${author._id}/avatar`, {
      token: authorToken,
      field: 'avatar',
      files: [{ buffer: Buffer.from('isto nao e uma imagem'), mime: 'image/jpeg', name: 'fake.jpg' }],
    });
    assert.equal(fakeRes.status, 422);
    assert.equal((await fakeRes.json()).error.code, 'VALIDATION_ERROR');

    // Ficheiro demasiado grande (> 2048 bytes configurados no teste)
    const oversized = Buffer.concat([VALID_PNG, Buffer.alloc(3000, 0x01)]);
    const bigRes = await uploadForm(`/users/${author._id}/avatar`, {
      token: authorToken,
      field: 'avatar',
      files: [{ buffer: oversized, mime: 'image/png', name: 'grande.png' }],
    });
    assert.equal(bigRes.status, 422);
    assert.equal((await bigRes.json()).error.code, 'VALIDATION_ERROR');
  });
});
