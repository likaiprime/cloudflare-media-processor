/**
 * Video Thumbnail Extraction using FFmpeg Container
 */

export interface ThumbnailOptions {
  time?: number;
  format?: 'jpg' | 'jpeg' | 'png' | 'webp' | 'avif';
  quality?: number;  // 1-100, FFmpeg quality setting
}

/**
 * Extract thumbnail from video using FFmpeg container
 */
export async function extractThumbnail(
  container: DurableObjectStub,
  videoUrl: string,
  options: ThumbnailOptions = {}
): Promise<Blob> {
  const response = await container.fetch('http://container/thumbnail', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: videoUrl,
      time: options.time,
      format: options.format || 'jpg',
      quality: options.quality,
    }),
  });

  if (!response.ok) {
    const error = await response.json() as { error?: string };
    throw new Error(error.error || 'Failed to extract thumbnail');
  }

  return await response.blob();
}
