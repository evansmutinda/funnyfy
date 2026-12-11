// Removes metadata from uploaded photos, including EXIF location (GPS) data.
//
// Photos from a phone can carry the place they were taken. We re-encode each
// uploaded image with sharp, applying its rotation first so it still displays
// the right way up. sharp writes no metadata by default, so nothing from the
// original file is kept. The output keeps the original format (JPEG, PNG or WebP).

import sharp from 'sharp';

const UPLOAD_DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/;

/**
 * Returns the image without metadata. Non-upload URLs (https) are returned
 * unchanged. Throws if an upload cannot be read, so the caller can reject it
 * rather than store a photo with metadata still in it.
 */
export async function stripImageMetadata(imageUrl: string): Promise<string> {
  if (!imageUrl.startsWith('data:image/')) return imageUrl;

  const match = imageUrl.match(UPLOAD_DATA_URL);
  if (!match) throw new Error('UNSUPPORTED_IMAGE_FORMAT');

  const [, mime, base64] = match;
  const input = Buffer.from(base64.replace(/\s/g, ''), 'base64');
  const output = await sharp(input, { failOn: 'error' }).rotate().toBuffer();
  return `data:${mime};base64,${output.toString('base64')}`;
}
