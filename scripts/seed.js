import { Types } from 'mongoose';
import { hashPassword } from '../src/auth/passwords.js';
import { readDatabaseUri } from '../src/config.js';
import { connectDatabase, disconnectDatabase } from '../src/database.js';
import { Category, User } from '../src/models/index.js';

// Usa o mesmo identificador em todas as execuções para que dois seeds não criem dois administradores.
const initialAdminId = new Types.ObjectId('000000000000000000000001');

const categories = [
  { name: 'Portuguesa', slug: 'portuguesa', description: 'Cozinha tradicional portuguesa' },
  { name: 'Italiana', slug: 'italiana', description: 'Cozinha italiana' },
  { name: 'Japonesa', slug: 'japonesa', description: 'Cozinha japonesa' },
  { name: 'Indiana', slug: 'indiana', description: 'Cozinha indiana' },
  { name: 'Mexicana', slug: 'mexicana', description: 'Cozinha mexicana' },
];

function readAdmin(env) {
  const username = env.SEED_ADMIN_USERNAME?.trim();
  const name = env.SEED_ADMIN_NAME?.trim();
  const email = env.SEED_ADMIN_EMAIL?.trim();
  const password = env.SEED_ADMIN_PASSWORD;
  if ([username, name, email, password].every((value) => !value)) return null;
  if (!username || !name || !email || !password) {
    throw new Error('Preenche as quatro variáveis SEED_ADMIN_* para criar o administrador inicial.');
  }
  return { username, name, email, password };
}

async function seedCategories() {
  const now = new Date();
  for (const category of categories) {
    await Category.updateOne(
      { slug: category.slug },
      { $setOnInsert: { ...category, createdAt: now, updatedAt: now } },
      { upsert: true, runValidators: true, timestamps: false },
    );
  }
}

async function seedAdmin({ username, name, email, password }) {
  if (await User.exists({ role: 'admin' })) return 'Já existe um administrador.';

  const [favorite, leastFavorite, passwordHash] = await Promise.all([
    Category.findOne({ slug: 'portuguesa' }).orFail(),
    Category.findOne({ slug: 'italiana' }).orFail(),
    hashPassword(password),
  ]);

  try {
    await User.create({
      _id: initialAdminId,
      username,
      name,
      email,
      passwordHash,
      role: 'admin',
      preferences: { favoriteCuisine: favorite._id, leastFavoriteCuisine: leastFavorite._id },
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    if (await User.exists({ role: 'admin' })) return 'Já existe um administrador.';
    throw new Error('A conta inicial entra em conflito com um utilizador existente.');
  }

  return 'Administrador inicial criado.';
}

try {
  const admin = readAdmin(process.env);
  await connectDatabase(readDatabaseUri());
  await seedCategories();
  console.log('Categorias iniciais disponíveis.');

  if (admin) console.log(await seedAdmin(admin));
} catch (error) {
  const databaseFailure = error.name.startsWith('Mongo') || error.name === 'MongooseError';
  console.error(databaseFailure ? `Falha no seed MongoDB (${error.code ?? error.name}).` : error.message);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
