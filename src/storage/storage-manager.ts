/**
 * Unified Storage Manager
 * Handles dynamic bucket access with multiple bucket types
 */

import { Env } from '../types';
import { getBucketClient, verifyBucketPermission } from './bucket-manager';

export interface UploadOptions {
  key: string;
  blob: Blob;
  metadata?: Record<string, string>;
}

export interface UploadResult {
  key: string;
  size: number;
  url?: string;
}

/**
 * Upload file to bucket
 * @param projectId - Project ID for permission check
 * @param bucketName - Target bucket name
 * @param options - Upload options
 * @param env - Environment bindings
 */
export async function uploadFile(
  projectId: string,
  bucketName: string,
  options: UploadOptions,
  env: Env
): Promise<UploadResult> {
  // Verify write permission
  const hasPermission = await verifyBucketPermission(projectId, bucketName, 'write', env);
  if (!hasPermission) {
    throw new Error(`Project ${projectId} does not have write permission for bucket ${bucketName}`);
  }

  // Get bucket client
  const client = await getBucketClient(projectId, bucketName, env);
  if (!client) {
    throw new Error(`Bucket ${bucketName} not found or not configured`);
  }

  // Upload file (URL returned based on bucket's publicDomain config)
  return await client.upload(options.key, options.blob, {
    metadata: options.metadata,
  });
}

/**
 * Get file from bucket
 */
export async function getFile(
  projectId: string,
  bucketName: string,
  key: string,
  env: Env
): Promise<Blob | null> {
  // Verify read permission
  const hasPermission = await verifyBucketPermission(projectId, bucketName, 'read', env);
  if (!hasPermission) {
    throw new Error(`Project ${projectId} does not have read permission for bucket ${bucketName}`);
  }

  // Get bucket client
  const client = await getBucketClient(projectId, bucketName, env);
  if (!client) {
    throw new Error(`Bucket ${bucketName} not found or not configured`);
  }

  // Get file
  return await client.get(key);
}

/**
 * Delete file from bucket
 */
export async function deleteFile(
  projectId: string,
  bucketName: string,
  key: string,
  env: Env
): Promise<void> {
  // Verify write permission
  const hasPermission = await verifyBucketPermission(projectId, bucketName, 'write', env);
  if (!hasPermission) {
    throw new Error(`Project ${projectId} does not have write permission for bucket ${bucketName}`);
  }

  // Get bucket client
  const client = await getBucketClient(projectId, bucketName, env);
  if (!client) {
    throw new Error(`Bucket ${bucketName} not found or not configured`);
  }

  // Delete file
  await client.delete(key);
}
