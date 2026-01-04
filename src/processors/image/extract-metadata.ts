/**
 * Extract Image Metadata using FFmpeg Container
 */
import { getRandomContainer } from '../../containers/ffmpeg';
import { Env } from '../../types';

export interface ImageMetadata {
  width?: number;
  height?: number;
  format?: string;
  duration?: number;
  bitrate?: number;
  codec?: string;
}

/**
 * Extract metadata from image using FFmpeg probe
 */
export async function extractMetadata(sourceUrl: string, env: Env): Promise<ImageMetadata> {
  try {
    // Get FFmpeg container
    if (!env.FFMPEG_CONTAINER) {
      throw new Error('FFMPEG_CONTAINER binding not available');
    }
    const container = await getRandomContainer(env.FFMPEG_CONTAINER);

    // Call probe endpoint
    const response = await container.fetch('http://container/probe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: sourceUrl,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`FFmpeg probe failed: ${response.status} ${error}`);
    }

    const metadata = await response.json() as any;

    // Extract video stream info (images are treated as single-frame videos)
    const videoStream = metadata.streams?.find((s: any) => s.codec_type === 'video');

    return {
      width: videoStream?.width,
      height: videoStream?.height,
      format: metadata.format?.format_name,
      duration: parseFloat(metadata.format?.duration || '0'),
      bitrate: parseInt(metadata.format?.bit_rate || '0'),
      codec: videoStream?.codec_name,
    };
  } catch (error) {
    console.error('[extractMetadata] Error:', error);
    throw new Error(`Failed to extract image metadata: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}
