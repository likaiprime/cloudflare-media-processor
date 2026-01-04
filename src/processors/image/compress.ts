/**
 * Image Compression using FFmpeg Container
 * Supports multiple formats: AVIF, WebP, JPEG, PNG
 */
import { getRandomContainer } from '../../containers/ffmpeg';
import { Env } from '../../types';

export type ImageFormat = 'avif' | 'webp' | 'jpeg' | 'png';

export interface CompressOptions {
  format?: ImageFormat;  // Output format (default: 'avif')
  quality?: number;      // Quality setting (format-dependent)
  effort?: number;       // Compression effort (not used for FFmpeg currently)
  lossless?: boolean;    // Lossless mode (not used for FFmpeg currently)
}

/**
 * Compress image to specified format using FFmpeg container
 */
export async function compress(
  sourceUrl: string,
  options: CompressOptions = {},
  env: Env
): Promise<Blob> {
  const format = options.format ?? 'avif';
  const quality = options.quality ?? (format === 'avif' ? 30 : format === 'webp' ? 80 : 85);

  console.log(`[compress] Compressing image to ${format.toUpperCase()}`, {
    sourceUrl,
    format,
    quality,
  });

  try {
    // Get FFmpeg container
    if (!env.FFMPEG_CONTAINER) {
      throw new Error('FFMPEG_CONTAINER binding not available');
    }
    const container = await getRandomContainer(env.FFMPEG_CONTAINER);

    // Call image-compress endpoint
    const response = await container.fetch('http://container/image-compress', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: sourceUrl,
        format,
        quality,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`FFmpeg compression failed: ${response.status} ${error}`);
    }

    const blob = await response.blob();

    console.log(`[compress] Compression to ${format.toUpperCase()} complete`, {
      compressedSize: blob.size,
    });

    return blob;

  } catch (error) {
    console.error(`[compress] Error compressing to ${format}:`, error);
    throw new Error(`${format.toUpperCase()} compression failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}
