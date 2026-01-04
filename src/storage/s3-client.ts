/**
 * S3-Compatible Storage Client
 * Used for external R2 (different Cloudflare account) or AWS S3
 */

import { AwsClient } from 'aws4fetch';

export interface S3Config {
  accountId?: string;      // For R2
  endpoint?: string;        // For S3 or custom endpoints
  region?: string;          // For S3
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export interface S3UploadOptions {
  key: string;
  blob: Blob;
  metadata?: Record<string, string>;
  contentType?: string;
}

export interface S3UploadResult {
  key: string;
  size: number;
  etag?: string;
}

/**
 * Get S3 endpoint URL
 */
function getEndpoint(config: S3Config): string {
  if (config.endpoint) {
    return config.endpoint;
  }

  if (config.accountId) {
    // Cloudflare R2
    return `https://${config.accountId}.r2.cloudflarestorage.com`;
  }

  // AWS S3
  const region = config.region || 'us-east-1';
  return `https://s3.${region}.amazonaws.com`;
}

/**
 * Upload file to S3-compatible storage
 */
export async function uploadToS3(
  config: S3Config,
  options: S3UploadOptions
): Promise<S3UploadResult> {
  const endpoint = getEndpoint(config);
  const region = config.region || 'auto'; // R2 uses 'auto'

  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region,
  });

  const url = `${endpoint}/${config.bucketName}/${options.key}`;
  const body = await options.blob.arrayBuffer();

  const headers: Record<string, string> = {
    'Content-Type': options.contentType || options.blob.type || 'application/octet-stream',
  };

  // Add custom metadata as x-amz-meta- headers
  if (options.metadata) {
    for (const [key, value] of Object.entries(options.metadata)) {
      headers[`x-amz-meta-${key}`] = value;
    }
  }

  const response = await client.fetch(url, {
    method: 'PUT',
    body,
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`S3 upload failed: ${response.status} ${errorText}`);
  }

  return {
    key: options.key,
    size: options.blob.size,
    etag: response.headers.get('etag') || undefined,
  };
}

/**
 * Get file from S3-compatible storage
 */
export async function getFromS3(
  config: S3Config,
  key: string
): Promise<Blob | null> {
  const endpoint = getEndpoint(config);
  const region = config.region || 'auto';

  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region,
  });

  const url = `${endpoint}/${config.bucketName}/${key}`;

  const response = await client.fetch(url, {
    method: 'GET',
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`S3 get failed: ${response.status} ${errorText}`);
  }

  return await response.blob();
}

/**
 * Delete file from S3-compatible storage
 */
export async function deleteFromS3(
  config: S3Config,
  key: string
): Promise<void> {
  const endpoint = getEndpoint(config);
  const region = config.region || 'auto';

  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region,
  });

  const url = `${endpoint}/${config.bucketName}/${key}`;

  const response = await client.fetch(url, {
    method: 'DELETE',
  });

  if (!response.ok && response.status !== 404) {
    const errorText = await response.text();
    throw new Error(`S3 delete failed: ${response.status} ${errorText}`);
  }
}
