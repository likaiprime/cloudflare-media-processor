/**
 * R2 Storage Client
 */

import { Env } from '../types';

export interface UploadOptions {
  key: string;
  blob: Blob;
  metadata?: Record<string, string>;
  public?: boolean;
}

export interface UploadResult {
  key: string;
  size: number;
  url?: string;
}

export async function uploadToR2(
  bucket: R2Bucket,
  options: UploadOptions,
  publicDomain?: string
): Promise<UploadResult> {
  try {
    const arrayBuffer = await options.blob.arrayBuffer();

    await bucket.put(options.key, arrayBuffer, {
      httpMetadata: {
        contentType: options.blob.type,
      },
      customMetadata: options.metadata,
    });

    const url = options.public && publicDomain
      ? `https://${publicDomain}/${options.key}`
      : undefined;

    return {
      key: options.key,
      size: options.blob.size,
      url,
    };
  } catch (error) {
    console.error('[uploadToR2] Error:', error);
    throw error;
  }
}

export async function getFromR2(
  bucket: R2Bucket,
  key: string
): Promise<R2ObjectBody | null> {
  try {
    return await bucket.get(key);
  } catch (error) {
    console.error('[getFromR2] Error:', error);
    return null;
  }
}

export async function deleteFromR2(
  bucket: R2Bucket,
  key: string
): Promise<void> {
  try {
    await bucket.delete(key);
  } catch (error) {
    console.error('[deleteFromR2] Error:', error);
    throw error;
  }
}
