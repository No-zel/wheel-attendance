import sharp from 'sharp';
import { HttpError } from '../middleware/errors.js';
export async function sanitizeImage(buffer: Buffer) {
  try {
    const image = sharp(buffer, { limitInputPixels: 16000000, animated: false });
    const meta = await image.metadata();
    if (!['png', 'jpeg'].includes(meta.format ?? '')) throw new Error('format');
    return await image
      .rotate()
      .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    throw new HttpError(400, 'Choose a valid PNG or JPEG, no larger than 2 MB and 16 megapixels.');
  }
}
