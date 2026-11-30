import sharp from 'sharp';
import { IdentityInputError, validateIdentityImage } from './identityVerification.js';

const MAX_PROCESSED_BYTES = 900 * 1024;
const MAX_INPUT_PIXELS = 20_000_000;
export const ADMIN_FACE_BUCKET = 'admin-face-reference';

export async function normalizeAdminFaceImage(file) {
  validateIdentityImage(file);
  try {
    for (const quality of [82, 72, 62, 52, 42]) {
      const buffer = await sharp(file.buffer, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
      if (buffer.length <= MAX_PROCESSED_BYTES) return buffer;
    }
  } catch {
    throw new IdentityInputError('The selected image could not be decoded. Choose a clear JPG or PNG image.');
  }
  throw new IdentityInputError('This image is too detailed to process safely. Choose a smaller, clearer image.', 413);
}
