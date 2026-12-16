import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_UPLOADS_DIR = fileURLToPath(new URL('../../uploads/', import.meta.url));
const UPLOADS_URL_PREFIX = '/uploads/';

export function getDefaultUploadsDir() {
  return path.resolve(DEFAULT_UPLOADS_DIR);
}

export function resolveSafeUploadPath(url, uploadsDir = getDefaultUploadsDir()) {
  if (typeof url !== 'string' || !url.startsWith(UPLOADS_URL_PREFIX)) {
    return null;
  }

  const relativeName = url.slice(UPLOADS_URL_PREFIX.length);
  if (!relativeName || relativeName.includes('/') || relativeName.includes('\\')) {
    return null;
  }
  if (relativeName === '.' || relativeName === '..' || path.basename(relativeName) !== relativeName) {
    return null;
  }

  const rootDir = path.resolve(uploadsDir);
  const targetPath = path.resolve(rootDir, relativeName);
  const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;

  if (!targetPath.startsWith(rootPrefix)) {
    return null;
  }

  return targetPath;
}

export async function saveImageBuffer(buffer, extension, uploadsDir = getDefaultUploadsDir()) {
  const rootDir = path.resolve(uploadsDir);
  await mkdir(rootDir, { recursive: true });

  const safeExtension = extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
  const filename = `${randomUUID()}${safeExtension}`;
  const targetPath = path.resolve(rootDir, filename);

  await writeFile(targetPath, buffer);
  return {
    filename,
    url: `${UPLOADS_URL_PREFIX}${filename}`,
  };
}

export async function deleteStoredImage(url, uploadsDir = getDefaultUploadsDir()) {
  const targetPath = resolveSafeUploadPath(url, uploadsDir);
  if (!targetPath) return false;

  try {
    await unlink(targetPath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function deleteStoredImages(urls = [], uploadsDir = getDefaultUploadsDir()) {
  await Promise.all(urls.map((url) => deleteStoredImage(url, uploadsDir)));
}
