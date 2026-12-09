export function readDatabaseUri(env = process.env, allowNoDatabase = false) {
  const uri = env.MONGODB_URI?.trim();
  if (!uri && allowNoDatabase) return null;
  if (!uri || !/^mongodb(?:\+srv)?:\/\//.test(uri)) {
    throw new Error('Define MONGODB_URI com um endereço MongoDB válido.');
  }
  return uri;
}

export function readConfig(env = process.env) {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT tem de ser um número inteiro entre 1 e 65535.');
  }

  const jwtSecret = env.JWT_SECRET?.trim();
  if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
    throw new Error('Define JWT_SECRET com pelo menos 32 bytes.');
  }

  const allowNoDatabase = env.ALLOW_NO_DATABASE === 'true';

  return {
    host: env.HOST?.trim() || '127.0.0.1',
    port,
    databaseUri: readDatabaseUri(env, allowNoDatabase),
    allowNoDatabase,
    jwtSecret,
  };
}
