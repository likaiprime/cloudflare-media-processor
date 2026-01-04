# API Documentation

Complete API reference for the Cloudflare Media Processor service.

## Table of Contents

- [Authentication](#authentication)
- [Endpoints](#endpoints)
- [Media Operations](#media-operations)
- [Callbacks](#callbacks)
- [Error Handling](#error-handling)
- [Best Practices](#best-practices)

## Authentication

All API requests must be authenticated using HMAC-SHA256 signature verification. This ensures both request authenticity and prevents replay attacks.

### Required Headers

| Header | Type | Description |
|--------|------|-------------|
| `Content-Type` | string | Must be `application/json` |
| `X-Project-ID` | string | Your unique project identifier |
| `X-API-Key` | string | Your project API key |
| `X-Timestamp` | number | Current Unix timestamp in seconds |
| `X-Signature` | string | HMAC-SHA256 signature of the request |

### Signature Generation

The signature is computed using your project's `callback_secret` (also called API secret):

```javascript
const crypto = require('crypto');

function generateSignature(projectId, timestamp, requestBody, apiSecret) {
  // Construct the payload to sign
  const payload = `${projectId}:${timestamp}:${JSON.stringify(requestBody)}`;

  // Generate HMAC-SHA256 signature
  const signature = crypto
    .createHmac('sha256', apiSecret)
    .update(payload)
    .digest('hex');

  return signature;
}

// Example usage
const projectId = 'proj-abc123';
const timestamp = Math.floor(Date.now() / 1000);
const requestBody = {
  projectId: projectId,
  apiKey: 'api-key-xxx',
  requestId: 'unique-req-id',
  timestamp: timestamp,
  storage: { bucket: 'my-bucket' },
  items: [/* ... */]
};

const signature = generateSignature(
  projectId,
  timestamp,
  requestBody,
  'your-api-secret'
);

// Add headers to your HTTP request
headers['X-Project-ID'] = projectId;
headers['X-API-Key'] = 'api-key-xxx';
headers['X-Timestamp'] = timestamp.toString();
headers['X-Signature'] = signature;
```

### Timestamp Validation

- Timestamp must be within **±5 minutes** of server time
- Prevents replay attacks by ensuring requests are recent
- Use `Math.floor(Date.now() / 1000)` for current Unix timestamp

### Request Deduplication

- Each `requestId` is cached for 24 hours
- Duplicate requests with the same `requestId` return the cached response
- Ensures idempotent processing

## Endpoints

### POST /process

Process a batch of media files with custom operations.

#### Request Body Schema

```typescript
interface ProcessRequest {
  projectId: string;              // Your project ID
  apiKey: string;                 // Your API key
  requestId: string;              // Unique request identifier (for idempotency)
  timestamp: number;              // Unix timestamp in seconds

  storage: {
    bucket: string;               // R2/S3 bucket name
    pathPrefix?: string;          // Optional path prefix for all operations
  };

  callback?: {
    url?: string;                 // Override default callback URL
    secret?: string;              // Override default callback secret
  };

  items: MediaProcessItem[];      // Array of media items to process
  metadata?: Record<string, any>; // Optional metadata (returned in callback)
}

interface MediaProcessItem {
  id: string;                     // Unique item identifier
  sourceUrl?: string;             // HTTP(S) URL to download file
  base64?: string;                // Base64 encoded file (alternative to sourceUrl)
  mimeType?: string;              // MIME type (required with base64)
  type: 'image' | 'video' | 'audio';
  operations: MediaOperation[];   // Array of operations to perform
}
```

#### Example Request

```bash
curl -X POST https://your-worker.workers.dev/process \
  -H "Content-Type: application/json" \
  -H "X-Project-ID: proj-abc123" \
  -H "X-API-Key: api-key-xxx" \
  -H "X-Timestamp: 1704067200" \
  -H "X-Signature: abc123..." \
  -d '{
    "projectId": "proj-abc123",
    "apiKey": "api-key-xxx",
    "requestId": "req-20240101-001",
    "timestamp": 1704067200,
    "storage": {
      "bucket": "my-media-bucket",
      "pathPrefix": "uploads/2024/01/"
    },
    "items": [
      {
        "id": "img-1",
        "sourceUrl": "https://example.com/photo.jpg",
        "type": "image",
        "operations": [
          {
            "type": "save",
            "config": {
              "key": "original.jpg",
              "code": "original",
              "public": true
            }
          },
          {
            "type": "compress",
            "config": {
              "key": "compressed.avif",
              "code": "compressed",
              "format": "avif",
              "quality": 40,
              "public": true
            }
          }
        ]
      }
    ]
  }'
```

#### Success Response (202 Accepted)

```json
{
  "success": true,
  "requestId": "req-20240101-001",
  "message": "Task queued for processing",
  "items": 1,
  "queuedAt": 1704067200
}
```

#### Error Responses

**400 Bad Request** - Invalid request format
```json
{
  "error": "Bad Request",
  "message": "Missing required field: requestId"
}
```

**401 Unauthorized** - Authentication failed
```json
{
  "error": "Unauthorized",
  "message": "Invalid signature"
}
```

**403 Forbidden** - No permission to access bucket
```json
{
  "error": "Forbidden",
  "message": "Project does not have permission to access bucket 'my-bucket'"
}
```

**404 Not Found** - Project not found
```json
{
  "error": "Not Found",
  "message": "Project not found"
}
```

**413 Payload Too Large** - Request body too large
```json
{
  "error": "Payload Too Large",
  "message": "Request body exceeds maximum size"
}
```

**429 Too Many Requests** - Rate limit exceeded
```json
{
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. Please try again later."
}
```

**500 Internal Server Error** - Server error
```json
{
  "error": "Internal Server Error",
  "message": "Failed to queue task"
}
```

## Media Operations

### Image Operations

#### Save Operation

Save image file to R2/S3 storage without modification.

```typescript
{
  type: 'save',
  config: {
    key: string;                    // R2 object key (path in bucket)
    code: string;                   // Operation code (for callback reference)
    metadata?: Record<string, string>; // Custom R2 object metadata
    public?: boolean;               // Make object publicly accessible (default: false)
  }
}
```

**Example:**
```json
{
  "type": "save",
  "config": {
    "key": "users/123/profile.jpg",
    "code": "original",
    "public": true,
    "metadata": {
      "userId": "123",
      "uploadedBy": "user-app"
    }
  }
}
```

**Callback Result:**
```json
{
  "type": "save",
  "status": "success",
  "key": "users/123/profile.jpg",
  "code": "original",
  "size": 1024000,
  "url": "https://cdn.example.com/users/123/profile.jpg",
  "contentType": "image/jpeg"
}
```

#### Compress Operation

Compress image to modern formats (AVIF, WebP, JPEG, PNG) with quality control.

```typescript
{
  type: 'compress',
  config: {
    key: string;                    // Output file path
    code: string;                   // Operation code
    format: 'avif' | 'webp' | 'jpeg' | 'png';
    quality?: number;               // Quality 1-100 (default: 80)
    speed?: number;                 // AVIF encoding speed 0-9 (default: 6, higher = faster)
    effort?: number;                // WebP/PNG effort 0-9 (default: 4, higher = better)
    lossless?: boolean;             // Enable lossless compression (default: false)
    public?: boolean;               // Make publicly accessible
    metadata?: Record<string, string>;
  }
}
```

**Example:**
```json
{
  "type": "compress",
  "config": {
    "key": "compressed/photo.avif",
    "code": "avif-compressed",
    "format": "avif",
    "quality": 40,
    "speed": 6,
    "public": true
  }
}
```

**Callback Result:**
```json
{
  "type": "compress",
  "status": "success",
  "key": "compressed/photo.avif",
  "code": "avif-compressed",
  "size": 45000,
  "originalSize": 1024000,
  "compressionRatio": 95.6,
  "url": "https://cdn.example.com/compressed/photo.avif",
  "format": "avif",
  "width": 1920,
  "height": 1080
}
```

#### Resize Operation

Resize image to specific dimensions with various fitting strategies.

```typescript
{
  type: 'resize',
  config: {
    key: string;                    // Output file path
    code: string;                   // Operation code
    width?: number;                 // Target width in pixels
    height?: number;                // Target height in pixels
    fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside'; // Default: 'cover'
    format?: 'avif' | 'webp' | 'jpeg' | 'png'; // Output format
    quality?: number;               // Quality 1-100
    public?: boolean;
    metadata?: Record<string, string>;
  }
}
```

**Fit Strategies:**
- `cover`: Crop to fill dimensions (default)
- `contain`: Scale to fit within dimensions
- `fill`: Stretch to exact dimensions
- `inside`: Scale down if larger
- `outside`: Scale to cover and crop excess

**Example:**
```json
{
  "type": "resize",
  "config": {
    "key": "thumbnails/photo-800x600.webp",
    "code": "thumbnail",
    "width": 800,
    "height": 600,
    "fit": "cover",
    "format": "webp",
    "quality": 85,
    "public": true
  }
}
```

**Callback Result:**
```json
{
  "type": "resize",
  "status": "success",
  "key": "thumbnails/photo-800x600.webp",
  "code": "thumbnail",
  "size": 67000,
  "width": 800,
  "height": 600,
  "format": "webp",
  "url": "https://cdn.example.com/thumbnails/photo-800x600.webp"
}
```

#### Extract Image Metadata

Extract EXIF and image metadata.

```typescript
{
  type: 'extract_image_metadata',
  config: {
    code: string;                   // Operation code
  }
}
```

**Callback Result:**
```json
{
  "type": "extract_image_metadata",
  "status": "success",
  "code": "metadata",
  "width": 1920,
  "height": 1080,
  "format": "jpeg",
  "colorSpace": "srgb",
  "hasAlpha": false,
  "exif": {
    "make": "Canon",
    "model": "EOS R5",
    "dateTime": "2024:01:01 12:00:00"
  }
}
```

### Video Operations

#### Extract Video Thumbnail

Extract a single frame from video as an image.

```typescript
{
  type: 'extract_video_thumbnail',
  config: {
    key: string;                    // Output image path
    code: string;                   // Operation code
    timestamp?: number;             // Time in seconds (default: 1.0)
    width?: number;                 // Thumbnail width
    height?: number;                // Thumbnail height
    format?: 'jpg' | 'png' | 'webp' | 'avif'; // Default: 'jpg'
    quality?: number;               // Quality 1-100 (default: 85)
    public?: boolean;
  }
}
```

**Example:**
```json
{
  "type": "extract_video_thumbnail",
  "config": {
    "key": "thumbnails/video-thumb.jpg",
    "code": "thumb",
    "timestamp": 5.0,
    "width": 1280,
    "height": 720,
    "format": "jpg",
    "quality": 85,
    "public": true
  }
}
```

**Callback Result:**
```json
{
  "type": "extract_video_thumbnail",
  "status": "success",
  "key": "thumbnails/video-thumb.jpg",
  "code": "thumb",
  "size": 123000,
  "width": 1280,
  "height": 720,
  "url": "https://cdn.example.com/thumbnails/video-thumb.jpg",
  "extractedAt": 5.0
}
```

#### Extract Video Metadata

Extract video information and metadata using FFmpeg.

```typescript
{
  type: 'extract_video_metadata',
  config: {
    code: string;                   // Operation code
  }
}
```

**Callback Result:**
```json
{
  "type": "extract_video_metadata",
  "status": "success",
  "code": "metadata",
  "duration": 125.5,
  "width": 1920,
  "height": 1080,
  "codec": "h264",
  "bitrate": 5000000,
  "fps": 30,
  "audioCodec": "aac",
  "audioChannels": 2,
  "audioSampleRate": 48000
}
```

### Audio Operations

#### Extract Audio Metadata

Extract audio file information and metadata.

```typescript
{
  type: 'extract_audio_metadata',
  config: {
    code: string;                   // Operation code
  }
}
```

**Callback Result:**
```json
{
  "type": "extract_audio_metadata",
  "status": "success",
  "code": "metadata",
  "duration": 245.3,
  "codec": "mp3",
  "bitrate": 320000,
  "sampleRate": 48000,
  "channels": 2,
  "title": "Song Title",
  "artist": "Artist Name",
  "album": "Album Name",
  "year": "2024"
}
```

#### Extract Audio Cover Art

Extract embedded album artwork from audio files.

```typescript
{
  type: 'extract_audio_cover',
  config: {
    key: string;                    // Output image path
    code: string;                   // Operation code
    public?: boolean;
  }
}
```

**Example:**
```json
{
  "type": "extract_audio_cover",
  "config": {
    "key": "covers/album-art.jpg",
    "code": "cover",
    "public": true
  }
}
```

**Callback Result:**
```json
{
  "type": "extract_audio_cover",
  "status": "success",
  "key": "covers/album-art.jpg",
  "code": "cover",
  "size": 89000,
  "width": 600,
  "height": 600,
  "url": "https://cdn.example.com/covers/album-art.jpg"
}
```

## Callbacks

After processing completes, the system sends an HTTP POST callback to your configured callback URL.

### Callback Payload

```typescript
interface CallbackPayload {
  callbackId: string;               // Unique callback identifier
  timestamp: number;                // Unix timestamp
  requestId: string;                // Original request ID
  projectId: string;                // Your project ID
  status: 'completed' | 'partial' | 'failed';
  results: ItemProcessResult[];
  summary: {
    total: number;                  // Total items
    succeeded: number;              // Successfully processed
    failed: number;                 // Failed items
    duration: number;               // Processing time (milliseconds)
  };
  metadata?: Record<string, any>;   // Optional metadata from request
}

interface ItemProcessResult {
  itemId: string;                   // Item ID from request
  status: 'completed' | 'failed';
  operations?: OperationResult[];   // Array of operation results
  error?: string;                   // Error message if failed
}

interface OperationResult {
  type: string;                     // Operation type
  status: 'success' | 'failed';
  code?: string;                    // Operation code
  key?: string;                     // R2 object key
  size?: number;                    // File size in bytes
  url?: string;                     // Public URL (if public: true)
  error?: string;                   // Error message if failed

  // Operation-specific fields
  width?: number;                   // Image/video width
  height?: number;                  // Image/video height
  format?: string;                  // File format
  duration?: number;                // Audio/video duration
  originalSize?: number;            // Original file size (compression)
  compressionRatio?: number;        // Compression ratio %
  // ... other fields based on operation type
}
```

### Example Callback

```json
{
  "callbackId": "cb-20240101-001",
  "timestamp": 1704067300,
  "requestId": "req-20240101-001",
  "projectId": "proj-abc123",
  "status": "completed",
  "results": [
    {
      "itemId": "img-1",
      "status": "completed",
      "operations": [
        {
          "type": "save",
          "status": "success",
          "code": "original",
          "key": "uploads/2024/01/original.jpg",
          "size": 1024000,
          "url": "https://cdn.example.com/uploads/2024/01/original.jpg"
        },
        {
          "type": "compress",
          "status": "success",
          "code": "compressed",
          "key": "uploads/2024/01/compressed.avif",
          "size": 45000,
          "originalSize": 1024000,
          "compressionRatio": 95.6,
          "url": "https://cdn.example.com/uploads/2024/01/compressed.avif",
          "width": 1920,
          "height": 1080
        }
      ]
    }
  ],
  "summary": {
    "total": 1,
    "succeeded": 1,
    "failed": 0,
    "duration": 2340
  }
}
```

### Verifying Callback Signature

Callbacks are signed using the same HMAC-SHA256 mechanism. Always verify the signature to ensure authenticity.

```javascript
const crypto = require('crypto');

function verifyCallback(payload, signature, callbackSecret) {
  // Construct the data to verify
  const data = `${payload.callbackId}:${payload.timestamp}:${JSON.stringify(payload)}`;

  // Generate expected signature
  const expectedSignature = crypto
    .createHmac('sha256', callbackSecret)
    .update(data)
    .digest('hex');

  return signature === expectedSignature;
}

// Express.js example
app.post('/webhook/media-callback', (req, res) => {
  const signature = req.headers['x-signature'];
  const payload = req.body;

  // Verify signature
  if (!verifyCallback(payload, signature, YOUR_CALLBACK_SECRET)) {
    console.error('Invalid callback signature');
    return res.status(401).json({ error: 'Invalid signature' });
  }

  // Process callback
  console.log('Processing completed:', payload);

  // Handle results
  payload.results.forEach(result => {
    if (result.status === 'completed') {
      result.operations.forEach(op => {
        console.log(`✓ ${op.type}: ${op.url}`);
      });
    } else {
      console.error(`✗ Item ${result.itemId} failed: ${result.error}`);
    }
  });

  // Respond with success
  res.json({ success: true });
});
```

### Callback Retry Logic

- Initial attempt at task completion
- Retry on 4xx/5xx errors: up to 3 attempts
- Exponential backoff: 1s, 2s, 4s
- Timeout: 30 seconds per attempt
- Failed callbacks are logged to audit logs

## Error Handling

### Common Error Scenarios

**Download Failures:**
```json
{
  "itemId": "img-1",
  "status": "failed",
  "error": "Failed to download source file: 404 Not Found"
}
```

**Invalid File Type:**
```json
{
  "itemId": "img-1",
  "status": "failed",
  "error": "Invalid file type: expected image, received application/pdf"
}
```

**Processing Timeout:**
```json
{
  "itemId": "video-1",
  "status": "failed",
  "error": "Processing timeout exceeded (30s)"
}
```

**Storage Upload Failed:**
```json
{
  "type": "save",
  "status": "failed",
  "error": "Failed to upload to R2: Access Denied"
}
```

### Partial Success Handling

When some items succeed and others fail, the callback status will be `partial`:

```json
{
  "status": "partial",
  "summary": {
    "total": 3,
    "succeeded": 2,
    "failed": 1,
    "duration": 5400
  }
}
```

## Best Practices

### 1. Request Optimization

```javascript
// ✓ Good: Batch multiple files
{
  items: [
    { id: 'img-1', sourceUrl: 'url1', operations: [...] },
    { id: 'img-2', sourceUrl: 'url2', operations: [...] },
    { id: 'img-3', sourceUrl: 'url3', operations: [...] }
  ]
}

// ✗ Bad: Separate requests for each file
// Multiple API calls = slower + more overhead
```

### 2. Use Operation Codes

```javascript
// ✓ Good: Use meaningful codes
operations: [
  { type: 'save', config: { code: 'original', ... } },
  { type: 'compress', config: { code: 'thumbnail', ... } },
  { type: 'resize', config: { code: 'avatar-sm', ... } }
]

// Easy to reference in callback: result.operations.find(op => op.code === 'thumbnail')
```

### 3. Implement Idempotency

```javascript
// Use unique, deterministic requestIds
const requestId = `upload-${userId}-${fileHash}-${timestamp}`;

// Retrying same requestId returns cached response
// Prevents duplicate processing
```

### 4. Handle Callbacks Gracefully

```javascript
// ✓ Good: Implement retry handling
app.post('/webhook', async (req, res) => {
  try {
    // Verify signature
    if (!verifySignature(req)) {
      return res.status(401).json({ error: 'Invalid signature' });
    }

    // Process idempotently (check if already processed)
    const callbackId = req.body.callbackId;
    if (await isCallbackProcessed(callbackId)) {
      return res.json({ success: true, note: 'Already processed' });
    }

    // Process results
    await processResults(req.body);

    // Mark as processed
    await markCallbackProcessed(callbackId);

    // Respond quickly (< 5s)
    res.json({ success: true });
  } catch (error) {
    console.error('Callback error:', error);
    res.status(500).json({ error: 'Processing failed' });
  }
});
```

### 5. Optimize Image Settings

```javascript
// ✓ Good: Use AVIF for best compression
{
  type: 'compress',
  config: {
    format: 'avif',
    quality: 40,      // Low quality = tiny files, still good
    speed: 6,         // Balance speed vs size
    public: true
  }
}

// Typical results: 95%+ smaller than JPEG
// Use WebP as fallback for older browsers
```

### 6. Set Appropriate Timeouts

```javascript
// When downloading large files
const response = await fetch(apiUrl, {
  method: 'POST',
  headers: headers,
  body: JSON.stringify(request),
  signal: AbortSignal.timeout(60000) // 60 second timeout
});
```

### 7. Monitor Usage

```javascript
// Track operations in your database
await db.insert('media_operations', {
  requestId,
  userId,
  itemCount,
  totalSize,
  createdAt: new Date()
});

// Analyze usage patterns
// Set up alerts for unusual activity
```

### 8. Use Path Prefixes

```javascript
// ✓ Good: Organize with prefixes
{
  storage: {
    bucket: 'my-bucket',
    pathPrefix: 'users/123/uploads/2024-01/'
  }
}

// Results in: users/123/uploads/2024-01/original.jpg
// Easy to manage, delete, or list by prefix
```

### 9. Leverage Public URLs

```javascript
// ✓ Good: Use public URLs for CDN delivery
{
  type: 'compress',
  config: {
    key: 'public/images/photo.avif',
    public: true  // Generates public URL
  }
}

// Callback returns:
// "url": "https://cdn.example.com/public/images/photo.avif"
// Directly usable in <img> tags, no auth needed
```

### 10. Error Recovery

```javascript
// Implement retry logic for failed callbacks
async function processWithRetry(requestData, maxRetries = 3) {
  let lastError;

  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: generateHeaders(requestData),
        body: JSON.stringify(requestData)
      });

      if (response.ok) {
        return await response.json();
      }

      lastError = await response.text();
    } catch (error) {
      lastError = error;
      await sleep(Math.pow(2, i) * 1000); // Exponential backoff
    }
  }

  throw new Error(`Failed after ${maxRetries} retries: ${lastError}`);
}
```

## Rate Limits

Current limits (subject to change):

- **Requests**: No hard limit (fair use expected)
- **Concurrent Processing**: Limited by Worker concurrency (typically 100+)
- **File Size**: Maximum 100MB per file
- **Batch Size**: Maximum 100 items per request
- **Processing Time**: 30 seconds CPU time per task

Recommended limits:
- Maximum 100 requests per second per project
- Maximum 1000 operations per request

## Support

For issues, questions, or feature requests:
- GitHub Issues: [Repository Issues](https://github.com/your-repo/issues)
- Documentation: [Full Documentation](https://github.com/your-repo/docs)
