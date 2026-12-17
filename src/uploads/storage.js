import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { HttpError } from '../http/errors.js';

export const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
export const DEFAULT_MAX_FILES = 5;

const UPLOADS_PREFIX = '/uploads/';
const DEFAULT_UPLOADS_DIR = path.resolve(fileURLToPath(new URL('../../uploads/', import.meta.url)));

// Formatos permitidos: MIME type, extensão final e verificação dos primeiros bytes (magic bytes)
const IMAGE_TYPES = {
  'image/jpeg': {
    ext: '.jpg',
    allowedExts: ['.jpg', '.jpeg'],
    checkBytes: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  'image/png': {
    ext: '.png',
    allowedExts: ['.png'],
    checkBytes: (buf) =>
      buf.length >= 8
      && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
      && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a,
  },
  'image/webp': {
    ext: '.webp',
    allowedExts: ['.webp'],
    checkBytes: (buf) =>
      buf.length >= 12
      && buf.subarray(0, 4).toString('ascii') === 'RIFF'
      && buf.subarray(8, 12).toString('ascii') === 'WEBP',
  },
};

export function getDefaultUploadsDir() {
  return DEFAULT_UPLOADS_DIR;
}

// Garante que o URL aponta apenas para um ficheiro dentro da pasta de uploads (evita path traversal)
export function resolveSafeUploadPath(url, uploadsDir = DEFAULT_UPLOADS_DIR) {
  if (typeof url !== 'string' || !url.startsWith(UPLOADS_PREFIX)) return null;

  const filename = url.slice(UPLOADS_PREFIX.length);
  if (!filename || filename.includes('/') || filename.includes('\\')) return null;
  if (filename === '.' || filename === '..' || path.basename(filename) !== filename) return null;

  const root = path.resolve(uploadsDir);
  const fullPath = path.resolve(root, filename);
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;

  return fullPath.startsWith(prefix) ? fullPath : null;
}

// Valida MIME type, extensão e conteúdo binário real (magic bytes) do ficheiro
export function validateImageFile(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O ficheiro de imagem está vazio ou inválido.');
  }

  const mime = (file.mimetype || '').toLowerCase();
  const type = IMAGE_TYPES[mime];
  if (!type) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Formato não suportado. Usa JPEG, PNG ou WebP.');
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext && !type.allowedExts.includes(ext)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'A extensão do ficheiro não corresponde ao tipo de imagem.');
  }

  if (!type.checkBytes(file.buffer)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'O ficheiro não é uma imagem JPEG, PNG ou WebP válida.');
  }

  return { buffer: file.buffer, ext: type.ext };
}

// Guarda o buffer no disco com um nome aleatório (UUID) para nunca confiar no nome enviado pelo cliente
export async function saveImage(buffer, ext, uploadsDir = DEFAULT_UPLOADS_DIR) {
  const root = path.resolve(uploadsDir);
  await mkdir(root, { recursive: true });

  const filename = `${randomUUID()}${ext}`;
  await writeFile(path.join(root, filename), buffer);

  return `${UPLOADS_PREFIX}${filename}`;
}

// Apaga um ficheiro do disco de forma segura (ignora se já não existir)
export async function deleteStoredImage(url, uploadsDir = DEFAULT_UPLOADS_DIR) {
  const fullPath = resolveSafeUploadPath(url, uploadsDir);
  if (!fullPath) return false;

  try {
    await unlink(fullPath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function deleteStoredImages(urls = [], uploadsDir = DEFAULT_UPLOADS_DIR) {
  await Promise.all(urls.map((url) => deleteStoredImage(url, uploadsDir)));
}

// Middleware multer em memória: converte erros de limite em 422 VALIDATION_ERROR
export function createUploadMiddleware({ field, multiple = false, maxFiles = DEFAULT_MAX_FILES, maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE }) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxFileSizeBytes,
      files: multiple ? maxFiles : 1,
    },
  });

  const handler = multiple ? upload.array(field, maxFiles) : upload.single(field);

  return (req, res, next) => {
    handler(req, res, (error) => {
      if (!error) return next();

      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          return next(new HttpError(422, 'VALIDATION_ERROR', 'O ficheiro excede o tamanho máximo permitido.'));
        }
        if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
          return next(new HttpError(422, 'VALIDATION_ERROR', 'Número de ficheiros ou campo de upload inválido.'));
        }
        return next(new HttpError(422, 'VALIDATION_ERROR', 'Pedido multipart/form-data inválido.'));
      }

      return next(error);
    });
  };
}
