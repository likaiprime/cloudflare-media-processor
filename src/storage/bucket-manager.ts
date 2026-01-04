/**
 * Dynamic Bucket Manager
 * Supports multiple bucket types and configurations
 */

import { Env } from '../types';

// ==================== Bucket Configuration Types ====================

export type BucketType = 'r2_binding' | 'r2_s3api' | 's3' | 'custom';

export interface BaseBucketConfig {
  type: BucketType;
  bucketName: string;
  pathPrefix?: string;
  publicDomain?: string;
}

/**
 * R2 via Wrangler Binding (local account, pre-configured in wrangler.toml)
 */
export interface R2BindingConfig extends BaseBucketConfig {
  type: 'r2_binding';
  bindingName: string;  // The binding name in wrangler.toml
}

/**
 * R2 via S3 API (any account, uses credentials)
 */
export interface R2S3ApiConfig extends BaseBucketConfig {
  type: 'r2_s3api';
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * Standard S3 or S3-compatible storage
 */
export interface S3Config extends BaseBucketConfig {
  type: 's3';
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * Custom storage (for future extensions)
 */
export interface CustomConfig extends BaseBucketConfig {
  type: 'custom';
  endpoint: string;
  headers?: Record<string, string>;
}

export type BucketConfig = R2BindingConfig | R2S3ApiConfig | S3Config | CustomConfig;

// ==================== Bucket Client Interface ====================

export interface BucketClient {
  upload(key: string, blob: Blob, options?: {
    metadata?: Record<string, string>;
  }): Promise<{
    key: string;
    size: number;
    url?: string;
  }>;

  get(key: string): Promise<Blob | null>;

  delete(key: string): Promise<void>;
}

// ==================== Bucket Manager ====================

/**
 * Bucket client cache (singleton per bucket per request)
 * Key format: `${projectId}:${bucketName}`
 */
const bucketClientCache = new Map<string, BucketClient>();

/**
 * Get cached bucket client or create new one
 */
export async function getBucketClient(
  projectId: string,
  bucketName: string,
  env: Env
): Promise<BucketClient | null> {
  const cacheKey = `${projectId}:${bucketName}`;

  // Check cache first
  if (bucketClientCache.has(cacheKey)) {
    return bucketClientCache.get(cacheKey)!;
  }

  // Load configuration
  const config = await getBucketConfig(projectId, bucketName, env);

  if (!config) {
    return null;
  }

  // Create and cache client
  const client = createBucketClient(config, env);
  bucketClientCache.set(cacheKey, client);

  return client;
}

/**
 * Clear bucket client cache (useful for testing or config updates)
 */
export function clearBucketCache(projectId?: string, bucketName?: string): void {
  if (projectId && bucketName) {
    bucketClientCache.delete(`${projectId}:${bucketName}`);
  } else if (projectId) {
    // Clear all buckets for a project
    for (const key of bucketClientCache.keys()) {
      if (key.startsWith(`${projectId}:`)) {
        bucketClientCache.delete(key);
      }
    }
  } else {
    // Clear all
    bucketClientCache.clear();
  }
}

/**
 * Get bucket configuration for a project and bucket name
 */
export async function getBucketConfig(
  projectId: string,
  bucketName: string,
  env: Env
): Promise<BucketConfig | null> {
  try {
    // 1. Check if bucket is in project's storage_config (default bucket)
    const project = await env.DB.prepare(
      'SELECT storage_type, storage_config FROM projects WHERE id = ? AND status = ?'
    )
      .bind(projectId, 'active')
      .first();

    if (!project) {
      return null;
    }

    const storageConfig = JSON.parse(project.storage_config as string);

    // If this is the default bucket
    if (storageConfig.bucketName === bucketName) {
      return parseStorageConfig(storageConfig, project.storage_type as string);
    }

    // 2. Check project_bucket_permissions for additional buckets
    const permission = await env.DB.prepare(
      'SELECT * FROM project_bucket_permissions WHERE project_id = ? AND bucket_name = ?'
    )
      .bind(projectId, bucketName)
      .first();

    if (!permission) {
      return null;  // Project doesn't have access to this bucket
    }

    // 3. Load bucket configuration from a central bucket registry
    // For now, we'll support buckets via environment configuration
    // You can extend this to load from database or KV
    const bucketConfig = await loadBucketConfigFromEnv(bucketName, env);

    return bucketConfig;

  } catch (error) {
    console.error('[getBucketConfig] Error:', error);
    return null;
  }
}

/**
 * Parse storage_config JSON to BucketConfig
 */
function parseStorageConfig(config: any, storageType: string): BucketConfig {
  if (storageType === 'r2' || !storageType) {
    // Check if it has credentials (S3 API mode) or not (binding mode)
    if (config.accessKeyId && config.secretAccessKey) {
      return {
        type: 'r2_s3api',
        bucketName: config.bucketName,
        pathPrefix: config.pathPrefix,
        publicDomain: config.publicDomain,
        accountId: config.accountId,
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      };
    } else {
      return {
        type: 'r2_binding',
        bucketName: config.bucketName,
        pathPrefix: config.pathPrefix,
        publicDomain: config.publicDomain,
        bindingName: config.bindingName || 'MEDIA_STORAGE',
      };
    }
  } else if (storageType === 's3') {
    return {
      type: 's3',
      bucketName: config.bucketName,
      pathPrefix: config.pathPrefix,
      endpoint: config.endpoint,
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    };
  }

  throw new Error(`Unsupported storage type: ${storageType}`);
}

/**
 * Load bucket configuration from environment variables
 * Format: BUCKET_CONFIG_<bucketname> = JSON config
 */
async function loadBucketConfigFromEnv(
  bucketName: string,
  env: Env
): Promise<BucketConfig | null> {
  // For security, bucket configs should be stored in KV or Secrets, not env vars
  // This is a placeholder - in production, load from KV or database

  // Example: env['BUCKET_CONFIG_GENMUSIC'] = '{"type":"r2_binding","bindingName":"GENMUSIC_BUCKET"}'
  const envKey = `BUCKET_CONFIG_${bucketName.toUpperCase()}`;
  const configStr = (env as any)[envKey];

  if (!configStr) {
    return null;
  }

  try {
    return JSON.parse(configStr) as BucketConfig;
  } catch {
    return null;
  }
}

/**
 * Verify if project has permission to access a bucket
 */
export async function verifyBucketPermission(
  projectId: string,
  bucketName: string,
  requiredAccess: 'read' | 'write' | 'read_write',
  env: Env
): Promise<boolean> {
  try {
    // 1. Check if it's the project's default bucket
    const project = await env.DB.prepare(
      'SELECT storage_config FROM projects WHERE id = ? AND status = ?'
    )
      .bind(projectId, 'active')
      .first();

    if (!project) {
      return false;
    }

    const storageConfig = JSON.parse(project.storage_config as string);
    if (storageConfig.bucketName === bucketName) {
      return true;  // Default bucket always has full access
    }

    // 2. Check project_bucket_permissions
    const permission = await env.DB.prepare(
      'SELECT access_type FROM project_bucket_permissions WHERE project_id = ? AND bucket_name = ?'
    )
      .bind(projectId, bucketName)
      .first();

    if (!permission) {
      return false;
    }

    const accessType = permission.access_type as string;

    // Verify required access level
    if (requiredAccess === 'read' && (accessType === 'read_only' || accessType === 'read_write')) {
      return true;
    }
    if (requiredAccess === 'write' && (accessType === 'write_only' || accessType === 'read_write')) {
      return true;
    }
    if (requiredAccess === 'read_write' && accessType === 'read_write') {
      return true;
    }

    return false;

  } catch (error) {
    console.error('[verifyBucketPermission] Error:', error);
    return false;
  }
}

/**
 * Create a bucket client based on configuration (internal use only)
 */
function createBucketClient(config: BucketConfig, env: Env): BucketClient {
  switch (config.type) {
    case 'r2_binding':
      return new R2BindingClient(config, env);

    case 'r2_s3api':
      return new R2S3ApiClient(config);

    case 's3':
      return new S3Client(config);

    case 'custom':
      throw new Error('Custom storage not yet implemented');

    default:
      throw new Error(`Unknown bucket type: ${(config as any).type}`);
  }
}

// ==================== Client Implementations ====================

/**
 * R2 Binding Client (uses Wrangler binding)
 */
class R2BindingClient implements BucketClient {
  private bucket: R2Bucket;
  private config: R2BindingConfig;

  constructor(config: R2BindingConfig, env: Env) {
    this.config = config;

    // Get the binding dynamically
    const binding = (env as any)[config.bindingName];
    if (!binding) {
      throw new Error(`R2 binding '${config.bindingName}' not found`);
    }

    this.bucket = binding;
  }

  async upload(key: string, blob: Blob, options?: {
    metadata?: Record<string, string>;
  }): Promise<{ key: string; size: number; url?: string }> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;
    const arrayBuffer = await blob.arrayBuffer();

    await this.bucket.put(fullKey, arrayBuffer, {
      httpMetadata: {
        contentType: blob.type,
      },
      customMetadata: options?.metadata,
    });

    // URL is determined by bucket's publicDomain configuration
    const url = this.config.publicDomain
      ? `https://${this.config.publicDomain}/${fullKey}`
      : undefined;

    return {
      key: fullKey,
      size: blob.size,
      url,
    };
  }

  async get(key: string): Promise<Blob | null> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;
    const object = await this.bucket.get(fullKey);
    return object ? await object.blob() : null;
  }

  async delete(key: string): Promise<void> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;
    await this.bucket.delete(fullKey);
  }
}

/**
 * R2 S3 API Client
 */
class R2S3ApiClient implements BucketClient {
  private config: R2S3ApiConfig;

  constructor(config: R2S3ApiConfig) {
    this.config = config;
  }

  async upload(key: string, blob: Blob, options?: {
    metadata?: Record<string, string>;
  }): Promise<{ key: string; size: number; url?: string }> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;

    // Use S3-compatible API
    const { uploadToS3 } = await import('./s3-client');
    const result = await uploadToS3({
      accountId: this.config.accountId,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      bucketName: this.config.bucketName,
    }, {
      key: fullKey,
      blob,
      metadata: options?.metadata,
    });

    // URL is determined by bucket's publicDomain configuration
    const url = this.config.publicDomain
      ? `https://${this.config.publicDomain}/${fullKey}`
      : undefined;

    return {
      ...result,
      url,
    };
  }

  async get(key: string): Promise<Blob | null> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;
    const { getFromS3 } = await import('./s3-client');
    return await getFromS3({
      accountId: this.config.accountId,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      bucketName: this.config.bucketName,
    }, fullKey);
  }

  async delete(key: string): Promise<void> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;
    const { deleteFromS3 } = await import('./s3-client');
    await deleteFromS3({
      accountId: this.config.accountId,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      bucketName: this.config.bucketName,
    }, fullKey);
  }
}

/**
 * S3 Client
 */
class S3Client implements BucketClient {
  private config: S3Config;

  constructor(config: S3Config) {
    this.config = config;
  }

  async upload(key: string, blob: Blob, options?: {
    metadata?: Record<string, string>;
  }): Promise<{ key: string; size: number; url?: string }> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;

    const { uploadToS3 } = await import('./s3-client');
    const result = await uploadToS3({
      endpoint: this.config.endpoint,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      bucketName: this.config.bucketName,
    }, {
      key: fullKey,
      blob,
      metadata: options?.metadata,
    });

    // For S3, public URL would depend on bucket policy
    // Return result as-is (no publicDomain for standard S3)
    return result;
  }

  async get(key: string): Promise<Blob | null> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;
    const { getFromS3 } = await import('./s3-client');
    return await getFromS3({
      endpoint: this.config.endpoint,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      bucketName: this.config.bucketName,
    }, fullKey);
  }

  async delete(key: string): Promise<void> {
    const fullKey = `${this.config.pathPrefix || ''}${key}`;
    const { deleteFromS3 } = await import('./s3-client');
    await deleteFromS3({
      endpoint: this.config.endpoint,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      bucketName: this.config.bucketName,
    }, fullKey);
  }
}
