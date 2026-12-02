export const FACE_IMAGE_MAX_FILE_BYTES = 8 * 1024 * 1024;

export class IdentityInputError extends Error {
  constructor(message, statusCode = 400, imageDiagnostics = null) {
    super(message);
    this.name = 'IdentityInputError';
    this.statusCode = statusCode;
    this.imageDiagnostics = imageDiagnostics;
  }
}

export function sniffImageMime(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  return null;
}

export function validateIdentityImage(file) {
  if (!file?.buffer?.length || file.buffer.length > FACE_IMAGE_MAX_FILE_BYTES) {
    throw new IdentityInputError('Choose an image smaller than 8 MB.');
  }
  const detectedMime = sniffImageMime(file.buffer);
  if (!detectedMime || detectedMime !== file.mimetype) {
    throw new IdentityInputError('The selected file is not a valid JPG or PNG image.');
  }
  return detectedMime;
}
