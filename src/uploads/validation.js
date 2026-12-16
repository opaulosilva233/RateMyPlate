import path from 'node:path';
import multer from 'multer';
import { Types } from 'mongoose';
import { HttpError } from '../http/errors.js';

export const DEFAULT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_MAX_IMAGES_PER_REQUEST = 5;

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', { extension: '.jpg', allowedExtensions: new Set(['.jpg', '.jpeg']), detect: isJpeg }],
  ['image/png', { extension: '.png', allowedExtensions: new Set(['.png']), detect: isPng }],
  ['image/webp', { extension: '.webp', allowedExtensions: new Set(['.webp']), detect: isWebp }],
]);

function isJpeg(buffer) {
  return buffer.length >= 3
    && buffer[0] === 0xff
    && buffer[1] === 0xd8
    && buffer[2] === 0xff;
}

function isPng(buffer) {
  return buffer.length >= 8
    && buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47
    && buffer[4] === 0x0d
    && buffer[5] === 0x0a
    && buffer[6] === 0x1a
    && buffer[7] === 0x0a;
}

function isWebp(buffer) {
  return buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
}

function validationError(message) {
  return new HttpError(422, 'VALIDATION_ERROR', message);
}

export function parseObjectIdParam(rawId, label = 'recurso') {
  if (typeof rawId !== 'string' || !OBJECT_ID_PATTERN.test(rawId) || !Types.ObjectId.isValid(rawId)) {
    throw new HttpError(400, 'INVALID_REQUEST', `Identificador de ${label} inválido.`);
  }
  return new Types.ObjectId(rawId);
}

export function validateImageFile(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw validationError('O ficheiro de imagem está vazio ou inválido.');
  }

  const mimeType = typeof file.mimetype === 'string' ? file.mimetype.toLowerCase() : '';
  const typeConfig = ALLOWED_IMAGE_TYPES.get(mimeType);
  if (!typeConfig) {
    throw validationError('Formato de imagem não suportado. Usa JPEG, PNG ou WebP.');
  }

  const originalExtension = path.extname(file.originalname ?? '').toLowerCase();
  if (originalExtension && !typeConfig.allowedExtensions.has(originalExtension)) {
    throw validationError('A extensão do ficheiro não corresponde ao tipo de imagem indicado.');
  }

  if (!typeConfig.detect(file.buffer)) {
    throw validationError('O conteúdo do ficheiro não corresponde a uma imagem JPEG, PNG ou WebP válida.');
  }

  return {
    buffer: file.buffer,
    extension: typeConfig.extension,
    mimeType,
  };
}

export function validateUploadedImages(files) {
  if (!Array.isArray(files) || files.length === 0) {
    throw validationError('Envia pelo menos uma imagem no campo "images".');
  }
  return files.map(validateImageFile);
}

export function validateUploadedAvatar(file) {
  if (!file) {
    throw validationError('Envia uma imagem no campo "avatar".');
  }
  return validateImageFile(file);
}

function wrapMulterMiddleware(multerMiddleware, { maxFileSizeBytes, maxFiles }) {
  return function handleUpload(request, response, next) {
    multerMiddleware(request, response, (error) => {
      if (!error) return next();

      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          const maxMb = (maxFileSizeBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
          return next(validationError(`O ficheiro excede o tamanho máximo permitido de ${maxMb} MB.`));
        }
        if (error.code === 'LIMIT_FILE_COUNT') {
          return next(validationError(`Podes enviar no máximo ${maxFiles} imagens por pedido.`));
        }
        if (error.code === 'LIMIT_UNEXPECTED_FILE') {
          return next(validationError('Campo de ficheiro inesperado ou número excessivo de ficheiros.'));
        }
        return next(validationError('Pedido multipart/form-data inválido.'));
      }

      return next(error);
    });
  };
}

export function createImagesUploadMiddleware({
  maxFiles = DEFAULT_MAX_IMAGES_PER_REQUEST,
  maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES,
} = {}) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxFileSizeBytes,
      files: maxFiles,
    },
  });

  return wrapMulterMiddleware(upload.array('images', maxFiles), { maxFileSizeBytes, maxFiles });
}

export function createAvatarUploadMiddleware({
  maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES,
} = {}) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxFileSizeBytes,
      files: 1,
    },
  });

  return wrapMulterMiddleware(upload.single('avatar'), { maxFileSizeBytes, maxFiles: 1 });
}
