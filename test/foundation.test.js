import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/auth/passwords.js';
import { createAccessToken, readAccessToken } from '../src/auth/tokens.js';
import { readConfig } from '../src/config.js';

test('configuração explícita do MongoDB e do JWT', () => {
  const env = { MONGODB_URI: 'mongodb://127.0.0.1/ratemyplate', JWT_SECRET: 't'.repeat(32) };
  assert.equal(readConfig(env).port, 3000);
  assert.throws(() => readConfig({ ...env, PORT: '65536' }), /PORT/);
  assert.throws(() => readConfig({ ...env, JWT_SECRET: 'curta' }), /JWT_SECRET/);
  assert.throws(() => readConfig({ ...env, MONGODB_URI: '' }), /MONGODB_URI/);
});

test('hash com salt aleatório e verificação de palavra-passe', async () => {
  const password = 'frase usada num teste';
  const hash = await hashPassword(password);
  assert.notEqual(hash, await hashPassword(password));
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('outra palavra-passe', hash), false);
  assert.equal(await verifyPassword(password, 'formato incorreto'), false);
});

test('o token identifica o utilizador e exige a chave de assinatura', () => {
  const secret = 'a'.repeat(32);
  const token = createAccessToken('utilizador', secret);
  const claims = readAccessToken(token, secret);
  assert.equal(claims.sub, 'utilizador');
  assert.equal(claims.exp - claims.iat, 3600);
  assert.throws(() => readAccessToken(token, 'b'.repeat(32)), /signature/);
});

test('serve o frontend e responde com JSON no prefixo da API', async (t) => {
  const server = createServer(createApp({ jwtSecret: 's'.repeat(32) })).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;

  const home = await fetch(url);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /data-page="explore"/);
  for (const [path, page] of [
    ['/entrar', 'login'], ['/criar-conta', 'register'], ['/perfil', 'profile'],
    ['/restaurantes/exemplo', 'restaurant'], ['/avaliacoes', 'reviews'], ['/guardados', 'saved'], ['/comunidade', 'community'],
  ]) {
    const response = await fetch(url + path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /id="logout"/);
    if (page === 'reviews') assert.match(html, /<h1 id="page-title">Avaliações<\/h1>/);
    assert.ok(html.includes('data-page="' + page + '"'));
    if (page !== 'login') assert.doesNotMatch(html, /<form id="login">/);
    if (page !== 'register') assert.doesNotMatch(html, /<form id="register">/);
  }
  const health = await fetch(`${url}/api/v1/health`);
  assert.equal(health.status, 503);
  assert.deepEqual(await health.json(), { status: 'unavailable', database: 'disconnected' });
  const missing = await fetch(`${url}/api/v1/inexistente`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'NOT_FOUND');
  const invalid = await fetch(`${url}/api/v1/inexistente`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'INVALID_REQUEST');
  assert.equal((await fetch(`${url}/api/v1/auth/me`)).status, 401);
  assert.equal((await fetch(`${url}/api/v1/auth/logout`, { method: 'POST' })).status, 401);
  assert.equal((await fetch(`${url}/api/v1/users`)).status, 401);
  const incomplete = await fetch(`${url}/api/v1/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(incomplete.status, 422);
  assert.ok((await incomplete.json()).error.fields.includes('password'));
});
