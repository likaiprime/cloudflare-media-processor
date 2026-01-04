/**
 * Cloudflare Media Processor - Queue Consumer Worker
 */

import { Env, TaskPayload, MediaProcessItem, ItemProcessResult, OperationResult, BatchProcessCallback } from './types';
import { Logger } from './utils/logger';
import { downloadFile, downloadFromBase64 } from './utils/downloader';
import { uploadFile } from './storage/storage-manager';
import { compress } from './processors/image/compress';
import { sendCallback } from './auth/sign-callback';
import { FFmpegContainer, getRandomContainer } from './containers/ffmpeg';
import { extractThumbnail } from './processors/video/extract-thumbnail';
import { getVideoMetadata } from './processors/video/extract-metadata';
import { getAudioMetadata } from './processors/audio/extract-metadata';

// Export FFmpegContainer for Cloudflare to use as Durable Object
export { FFmpegContainer };

export default {
  async queue(batch: MessageBatch<TaskPayload>, env: Env): Promise<void> {
    console.log('[QUEUE HANDLER] Received batch with', batch.messages.length, 'messages');
    const logger = new Logger('Consumer');

    logger.info('Processing batch', { size: batch.messages.length });

    for (const message of batch.messages) {
      try {
        const request = message.body;
        const startTime = Date.now();

        logger.info('Processing task', {
          taskId: request.taskId,
          requestId: request.requestId,
          projectId: request.projectId,
          items: request.items.length,
        });

        // Update task status (keyed by taskId)
        const taskKey = `task:${request.projectId}:${request.taskId}`;
        await env.TASK_STATUS.put(
          taskKey,
          JSON.stringify({
            status: 'processing',
            startedAt: Date.now(),
          }),
          { expirationTtl: 86400 }
        );

        // Process all items
        const results: ItemProcessResult[] = [];

        await Promise.allSettled(
          request.items.map(async (item) => {
            try {
              const result = await processMediaItem(item, request, env);
              results.push(result);
            } catch (error) {
              results.push({
                itemId: item.id,
                status: 'failed',
                error: error instanceof Error ? error.message : 'Processing failed',
              });
            }
          })
        );

        // Calculate summary
        const succeeded = results.filter(r => r.status === 'completed').length;
        const failed = results.filter(r => r.status === 'failed').length;
        const duration = Date.now() - startTime;

        // Update final task status
        await env.TASK_STATUS.put(
          taskKey,
          JSON.stringify({
            status: 'completed',
            completedAt: Date.now(),
            duration,
          }),
          { expirationTtl: 86400 }
        );

        // Build callback payload
        const callbackPayload: BatchProcessCallback = {
          callbackId: crypto.randomUUID(),
          timestamp: Math.floor(Date.now() / 1000),
          taskId: request.taskId!,     // Server-generated task ID
          requestId: request.requestId!, // Client-provided request ID
          projectId: request.projectId,
          status: failed > 0 ? (succeeded > 0 ? 'partial' : 'failed') : 'completed',
          results,
          summary: {
            total: request.items.length,
            succeeded,
            failed,
            duration,
          },
          metadata: request.metadata,  // Pass through client metadata unchanged
        };

        // Send callback
        await sendCallback(
          callbackPayload,
          request.project.callbackUrl,
          request.project.callbackSecret,
          env
        );

        logger.info('Task completed', {
          taskId: request.taskId,
          requestId: request.requestId,
          succeeded,
          failed,
          duration,
        });

        message.ack();

      } catch (error) {
        logger.error('Task processing failed', {
          error: error instanceof Error ? error.message : 'Unknown error',
        });

        message.retry();
      }
    }
  },
};

async function processMediaItem(
  item: MediaProcessItem,
  request: TaskPayload,
  env: Env
): Promise<ItemProcessResult> {
  const logger = new Logger('MediaProcessor', { itemId: item.id });

  // 1. Get file blob
  const blob = await getFileBlob(item);

  logger.info('File downloaded', { size: blob.size, type: item.type });

  // 2. Execute operations
  const operations: OperationResult[] = [];

  for (const operation of item.operations) {
    try {
      const result = await executeOperation(
        blob,
        operation,
        item.type,
        request,
        env,
        item.sourceUrl
      );

      operations.push({
        type: operation.type,
        status: 'success',
        ...result,
      });

      logger.info('Operation completed', {
        type: operation.type,
        key: result.key,
      });

    } catch (error) {
      operations.push({
        type: operation.type,
        status: 'failed',
        error: error instanceof Error ? error.message : 'Operation failed',
      });

      logger.error('Operation failed', {
        type: operation.type,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  return {
    itemId: item.id,
    status: 'completed',
    operations,
  };
}

async function getFileBlob(item: MediaProcessItem): Promise<Blob> {
  if (item.sourceUrl) {
    return await downloadFile(item.sourceUrl, {
      maxRetries: 5,
      timeout: 300000,  // 5 minutes
    });
  } else if (item.base64) {
    return await downloadFromBase64(item.base64, item.mimeType);
  } else {
    throw new Error('Either sourceUrl or base64 must be provided');
  }
}

async function executeOperation(
  blob: Blob,
  operation: any,
  mediaType: string,
  request: TaskPayload,
  env: Env,
  sourceUrl?: string
): Promise<any> {
  switch (operation.type) {
    case 'save':
      return await executeSave(blob, operation.config, request, env);

    case 'compress':
      return await executeCompress(sourceUrl, operation.config, request, env, blob.size);

    case 'extract_video_thumbnail':
      return await executeExtractVideoThumbnail(sourceUrl, operation.config, request, env);

    case 'extract_video_metadata':
      return await executeExtractVideoMetadata(sourceUrl, env);

    case 'extract_audio_metadata':
      return await executeExtractAudioMetadata(sourceUrl, env);

    // Add more operation types here

    default:
      throw new Error(`Unknown operation type: ${operation.type}`);
  }
}

async function executeSave(
  blob: Blob,
  config: any,
  request: TaskPayload,
  env: Env
): Promise<any> {
  const result = await uploadFile(
    request.projectId,
    request.storage.bucket,
    {
      key: `${request.storage.pathPrefix || ''}${config.key}`,
      blob,
      metadata: config.metadata,
    },
    env
  );

  return {
    key: result.key,
    code: config.code,
    size: result.size,
    url: result.url,
  };
}

async function executeCompress(
  sourceUrl: string | undefined,
  config: any,
  request: TaskPayload,
  env: Env,
  originalSize: number
): Promise<any> {
  if (!sourceUrl) {
    throw new Error('Source URL required for compression');
  }

  const compressedBlob = await compress(sourceUrl, {
    format: config.format || 'avif',
    quality: config.quality,
    effort: config.effort,
    lossless: config.lossless,
  }, env);

  const result = await uploadFile(
    request.projectId,
    request.storage.bucket,
    {
      key: `${request.storage.pathPrefix || ''}${config.key}`,
      blob: compressedBlob,
    },
    env
  );

  return {
    key: result.key,
    code: config.code,
    format: config.format || 'avif',
    size: result.size,
    originalSize,
    compressionRatio: Math.round((1 - result.size / originalSize) * 100),
    url: result.url,
  };
}

async function executeExtractVideoThumbnail(
  sourceUrl: string | undefined,
  config: any,
  request: TaskPayload,
  env: Env
): Promise<any> {
  if (!sourceUrl) {
    throw new Error('Video thumbnail extraction requires sourceUrl (base64 not supported)');
  }

  if (!env.FFMPEG_CONTAINER) {
    throw new Error('FFmpeg Container not configured');
  }

  // Get a random container instance for load balancing
  const container = await getRandomContainer(env.FFMPEG_CONTAINER);

  // Map format to FFmpeg supported format
  const formatMap: Record<string, 'jpg' | 'png' | 'webp' | 'avif'> = {
    'jpeg': 'jpg',
    'jpg': 'jpg',
    'png': 'png',
    'webp': 'webp',
    'avif': 'avif',
  };

  const format = formatMap[config.format || 'jpeg'] || 'jpg';

  // Extract thumbnail using FFmpeg container
  let thumbnailBlob = await extractThumbnail(container, sourceUrl, {
    time: config.timestamp,
    format,
    quality: config.quality,
  });

  const originalSize = thumbnailBlob.size;

  // Optional: Further compress the thumbnail
  // Note: Currently, compress() requires a sourceUrl and uses FFmpeg container
  // If we need to compress an existing blob, we would need to upload it first or use a different method
  // For now, skipping additional compression of thumbnails since they're already compressed by FFmpeg
  if (config.compress) {
    console.warn('[executeExtractVideoThumbnail] Additional compression of thumbnail not supported - thumbnail is already optimized by FFmpeg');
  }

  // Upload to storage
  const result = await uploadFile(
    request.projectId,
    request.storage.bucket,
    {
      key: `${request.storage.pathPrefix || ''}${config.key}`,
      blob: thumbnailBlob,
    },
    env
  );

  return {
    key: result.key,
    code: config.code,
    format: config.compress?.format || format,
    size: result.size,
    originalSize,
    compressionRatio: config.compress ? Math.round((1 - result.size / originalSize) * 100) : undefined,
    url: result.url,
  };
}

async function executeExtractVideoMetadata(
  sourceUrl: string | undefined,
  env: Env
): Promise<any> {
  if (!sourceUrl) {
    throw new Error('Video metadata extraction requires sourceUrl (base64 not supported)');
  }

  if (!env.FFMPEG_CONTAINER) {
    throw new Error('FFmpeg Container not configured');
  }

  // Get a random container instance for load balancing
  const container = await getRandomContainer(env.FFMPEG_CONTAINER);

  // Get video metadata using FFmpeg container
  const metadata = await getVideoMetadata(container, sourceUrl);

  return {
    duration: metadata.duration,
    width: metadata.width,
    height: metadata.height,
    codec: metadata.codec,
    bitrate: metadata.bitrate,
    hasAudio: metadata.hasAudio,
    audioCodec: metadata.audioCodec,
    audioBitrate: metadata.audioBitrate,
    audioSampleRate: metadata.audioSampleRate,
    audioChannels: metadata.audioChannels,
  };
}

async function executeExtractAudioMetadata(
  sourceUrl: string | undefined,
  env: Env
): Promise<any> {
  if (!sourceUrl) {
    throw new Error('Audio metadata extraction requires sourceUrl (base64 not supported)');
  }

  if (!env.FFMPEG_CONTAINER) {
    throw new Error('FFmpeg Container not configured');
  }

  // Get a random container instance for load balancing
  const container = await getRandomContainer(env.FFMPEG_CONTAINER);

  // Get audio metadata using FFmpeg container
  const metadata = await getAudioMetadata(container, sourceUrl);

  return {
    duration: metadata.duration,
    codec: metadata.codec,
    bitrate: metadata.bitrate,
    sampleRate: metadata.sampleRate,
    channels: metadata.channels,
  };
}
