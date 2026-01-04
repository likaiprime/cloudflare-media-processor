/**
 * Core Type Definitions for Cloudflare Media Processor
 */

// ==================== Environment Bindings ====================
export interface Env {
  // D1 Database
  DB: D1Database;

  // KV Namespaces
  TASK_STATUS: KVNamespace;
  REQUEST_CACHE: KVNamespace;

  // R2 Bucket (Consumer only)
  MEDIA_STORAGE?: R2Bucket;

  // Queue (Gateway only)
  MEDIA_QUEUE?: Queue<BatchMediaProcessRequest>;

  // FFmpeg Container (Consumer only)
  FFMPEG_CONTAINER?: DurableObjectNamespace;

  // Environment Variables
  ENVIRONMENT: string;
  API_VERSION: string;
  R2_PUBLIC_DOMAIN?: string;

  // Secrets
  SHARED_SECRET?: string;
}

// ==================== Project Configuration ====================
export interface Project {
  id: string;
  name: string;
  apiKey: string;
  apiSecret: string;

  callbackUrl: string;
  callbackSecret: string;

  storageType: 'r2' | 's3' | 'custom';
  storageConfig: StorageConfig;
  processingConfig: ProcessingConfig;

  maxFileSize: number;
  maxConcurrentTasks: number;
  allowedFormats: string[];

  status: 'active' | 'suspended' | 'deleted';
  createdAt: number;
  updatedAt: number;
}

export interface StorageConfig {
  type: 'r2' | 's3';
  bucketName: string;
  pathPrefix?: string;

  // R2 specific
  r2?: {
    accountId?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    publicDomain?: string;
  };

  // S3 specific
  s3?: {
    endpoint: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
  };
}

export interface ProcessingConfig {
  imageQuality?: number;
  thumbnailSize?: { width: number; height: number };
  enableWatermark?: boolean;
  watermarkText?: string;
}

// ==================== Request/Response Types ====================
export interface BatchMediaProcessRequest {
  projectId: string;
  apiKey: string;
  requestId: string;   // Client-generated, used for idempotency/deduplication
  taskId?: string;     // Server-generated UUID, used for tracking and callbacks
  timestamp: number;

  storage: {
    bucket: string;
    pathPrefix?: string;
  };

  callback?: {
    url?: string;
    secret?: string;
  };

  items: MediaProcessItem[];
  metadata?: Record<string, any>;
}

export interface MediaProcessItem {
  id: string;
  sourceUrl?: string;
  base64?: string;
  type: 'image' | 'video' | 'audio';
  filename?: string;
  mimeType?: string;
  operations: MediaOperation[];
  metadata?: Record<string, any>;
}

export type MediaOperation =
  | SaveOperation
  | CompressImageOperation
  | ResizeOperation
  | ExtractVideoThumbnailOperation
  | ExtractVideoMetadataOperation
  | ExtractAudioMetadataOperation
  | ExtractAudioWaveformOperation
  | ConvertFormatOperation;

export interface SaveOperation {
  type: 'save';
  config: {
    key: string;
    code?: string;
    public?: boolean;
    metadata?: Record<string, string>;
  };
}

export interface CompressImageOperation {
  type: 'compress';
  config: {
    key: string;
    code?: string;
    format?: 'avif' | 'webp' | 'jpeg' | 'png';
    quality?: number;
    speed?: number;
    effort?: number;
    lossless?: boolean;
    public?: boolean;
  };
}

export interface ResizeOperation {
  type: 'resize';
  config: {
    key: string;
    code?: string;
    width?: number;
    height?: number;
    fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside';
    format?: 'avif' | 'webp' | 'jpeg' | 'png';
    quality?: number;
    public?: boolean;
  };
}

export interface ExtractVideoThumbnailOperation {
  type: 'extract_video_thumbnail';
  config: {
    key: string;
    code?: string;
    timestamp?: number;
    width?: number;
    height?: number;
    format?: 'avif' | 'webp' | 'jpeg' | 'jpg' | 'png';
    quality?: number;
    public?: boolean;
  };
}

export interface ExtractVideoMetadataOperation {
  type: 'extract_video_metadata';
  config: {
    code?: string;
  };
}

export interface ExtractAudioMetadataOperation {
  type: 'extract_audio_metadata';
  config: {
    code?: string;
  };
}

export interface ExtractAudioWaveformOperation {
  type: 'extract_audio_waveform';
  config: {
    key: string;
    code?: string;
    width?: number;
    height?: number;
    backgroundColor?: string;
    waveColor?: string;
    public?: boolean;
  };
}

export interface ConvertFormatOperation {
  type: 'convert_format';
  config: {
    key: string;
    code?: string;
    format: string;
    public?: boolean;
  };
}

// ==================== Callback Types ====================
export interface BatchProcessCallback {
  callbackId: string;
  timestamp: number;
  taskId: string;      // Server-generated task ID
  requestId: string;   // Client-provided request ID (for correlation)
  projectId: string;
  status: 'completed' | 'partial' | 'failed';
  results: ItemProcessResult[];
  summary: {
    total: number;
    succeeded: number;
    failed: number;
    duration: number;
  };
  metadata?: Record<string, any>;
}

export interface ItemProcessResult {
  itemId: string;
  status: 'completed' | 'failed';
  operations?: OperationResult[];
  error?: string;
}

export interface OperationResult {
  type: string;
  status: 'success' | 'failed';
  key?: string;
  code?: string;
  size?: number;
  url?: string;
  width?: number;
  height?: number;
  format?: string;
  compressionRatio?: number;
  error?: string;
}

// ==================== Internal Types ====================
export interface TaskPayload extends BatchMediaProcessRequest {
  project: {
    id: string;
    name: string;
    storage: StorageConfig;
    processing: ProcessingConfig;
    callbackUrl: string;
    callbackSecret: string;
  };
  queuedAt?: number;
}
