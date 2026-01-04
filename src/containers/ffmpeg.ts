/**
 * FFmpeg Container Class
 *
 * Wraps the FFmpeg Docker container for video processing
 */
import { Container } from '@cloudflare/containers';

export class FFmpegContainer extends Container {
  // Container configuration
  defaultPort = 8080;
  sleepAfter = '30s';  // Sleep after 30 seconds of inactivity

  override onStart() {
    console.log('[FFmpegContainer] Container started');
  }

  override onStop() {
    console.log('[FFmpegContainer] Container stopped');
  }

  override onError(error: unknown) {
    console.error('[FFmpegContainer] Error:', error);
  }
}

// Re-export utility functions
export { getRandomContainer, getContainerById } from './utils';
