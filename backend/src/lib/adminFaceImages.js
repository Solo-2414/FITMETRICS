import sharp from 'sharp';
import { IdentityInputError, sniffImageMime, validateIdentityImage } from './faceImageInput.js';

const MAX_PROCESSED_BYTES = 900 * 1024;
const MAX_INPUT_PIXELS = 20_000_000;
const IMAGE_OPTIONS = Object.freeze({
  selfie: {
    maxBytes: MAX_PROCESSED_BYTES,
    maxDimension: 1600,
    qualities: [82, 72, 62, 52, 42],
  },
  document: {
    maxBytes: 3 * 1024 * 1024,
    maxDimension: 2400,
    qualities: [90, 86, 82, 78],
  },
});
export const ADMIN_FACE_BUCKET = 'admin-face-reference';

const safeMime = (mime) => mime === 'image/jpeg' || mime === 'image/png' ? mime : 'unsupported';

export async function normalizeAdminFaceImageWithDiagnostics(file, purpose = 'selfie') {
  const options = IMAGE_OPTIONS[purpose];
  if (!options) throw new TypeError('An image processing purpose is required.');
  const inputDiagnostics = {
    purpose,
    declared_mime: safeMime(file?.mimetype),
    detected_mime: safeMime(sniffImageMime(file?.buffer)),
    input_bytes: Buffer.isBuffer(file?.buffer) ? file.buffer.length : 0,
    input_width: null,
    input_height: null,
    malformed: false,
  };
  try {
    validateIdentityImage(file);
  } catch (error) {
    if (error instanceof IdentityInputError) {
      error.imageDiagnostics = inputDiagnostics;
    }
    throw error;
  }

  try {
    const sourceMetadata = await sharp(file.buffer, {
      failOn: 'error',
      limitInputPixels: MAX_INPUT_PIXELS,
    }).metadata();
    inputDiagnostics.input_width = Number.isInteger(sourceMetadata.width) ? sourceMetadata.width : null;
    inputDiagnostics.input_height = Number.isInteger(sourceMetadata.height) ? sourceMetadata.height : null;

    for (const quality of options.qualities) {
      const buffer = await sharp(file.buffer, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize({
          width: options.maxDimension,
          height: options.maxDimension,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
      if (buffer.length > options.maxBytes) continue;

      const outputMetadata = await sharp(buffer).metadata();
      const inputMaxDimension = Math.max(inputDiagnostics.input_width, inputDiagnostics.input_height);
      const outputMaxDimension = Math.max(outputMetadata.width || 0, outputMetadata.height || 0);
      const scaleRatio = inputMaxDimension > 0 ? outputMaxDimension / inputMaxDimension : 0;
      return {
        buffer,
        diagnostics: {
          ...inputDiagnostics,
          normalized_mime: 'image/jpeg',
          normalized_bytes: buffer.length,
          normalized_width: outputMetadata.width || null,
          normalized_height: outputMetadata.height || null,
          jpeg_quality: quality,
          downscaled: outputMaxDimension < inputMaxDimension,
          scale_ratio: Number(scaleRatio.toFixed(3)),
          downscaled_by_more_than_half: scaleRatio > 0 && scaleRatio < 0.5,
        },
      };
    }
  } catch {
    throw new IdentityInputError(
      'The selected image could not be decoded. Choose a clear JPG or PNG image.',
      400,
      { ...inputDiagnostics, malformed: true },
    );
  }
  throw new IdentityInputError(
    'This image is too detailed to process safely. Choose a smaller, clearer image.',
    413,
    inputDiagnostics,
  );
}

export async function normalizeAdminFaceImage(file) {
  return (await normalizeAdminFaceImageWithDiagnostics(file, 'selfie')).buffer;
}
