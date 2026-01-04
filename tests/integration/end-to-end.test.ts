import { describe, it, expect } from 'vitest';
import { createHmac, createHash } from 'crypto';

/**
 * End-to-End Integration Tests
 *
 * These tests require the workers to be running:
 *   npx wrangler dev -c wrangler.toml -c wrangler-consumer.toml --persist-to .wrangler/state
 *
 * Run with: npm run test:integration
 */

// ============== Configuration ==============
const CONFIG = {
  workerUrl: process.env.WORKER_URL || 'http://localhost:8787',
  callbackPort: parseInt(process.env.CALLBACK_PORT || '3457'),
  projectId: process.env.TEST_PROJECT_ID || '5e4b6f715f5ba757a27fffc9575db053',
  apiKey: process.env.TEST_API_KEY || 'hKrzX1P2dxuteZfHV7tMwo1okrl4wTUITfqlxOE-uLY',
  callbackSecret: process.env.TEST_CALLBACK_SECRET || '57c8f3954e5551a15433d3a539e0e7748b99d77e2c78ae3bbcebd97b930b4de1',
};

// ============== Signature Utilities ==============
// Note: requestId is now server-generated, not included in signature
function generateRequestSignature(body: any, secret: string): string {
  const canonical = [
    body.projectId,
    body.apiKey,
    body.timestamp.toString(),
    body.items[0]?.type || '',
    body.items[0]?.sourceUrl || '',
  ].join('\n');

  const hmac = createHmac('sha256', secret);
  hmac.update(canonical);
  return hmac.digest('hex');
}

function verifyCallbackSignature(payload: any, signature: string, secret: string): boolean {
  const bodyJson = JSON.stringify(payload);
  const bodyHash = createHash('sha256').update(bodyJson).digest('hex');

  const message = [
    payload.callbackId,
    payload.timestamp.toString(),
    payload.requestId,
    bodyHash,
  ].join('\n');

  const expectedSignature = createHmac('sha256', secret)
    .update(message)
    .digest('hex');

  return signature === expectedSignature;
}

// ============== Helper to send request ==============
// requestId is now server-generated
async function sendProcessRequest(items: any[], options: { callbackUrl?: string } = {}) {
  const timestamp = Math.floor(Date.now() / 1000);

  const body = {
    projectId: CONFIG.projectId,
    apiKey: CONFIG.apiKey,
    timestamp,
    storage: {
      bucket: 'media-storage',
      pathPrefix: 'test/',
    },
    ...(options.callbackUrl && {
      callback: {
        url: options.callbackUrl,
        secret: CONFIG.callbackSecret,
      },
    }),
    items,
  };

  const signature = generateRequestSignature(body, CONFIG.callbackSecret);

  const response = await fetch(`${CONFIG.workerUrl}/process`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Project-ID': CONFIG.projectId,
      'X-API-Key': CONFIG.apiKey,
      'X-Timestamp': timestamp.toString(),
      'X-Signature': signature,
    },
    body: JSON.stringify(body),
  });

  // Get the server-generated requestId from response
  const result = await response.clone().json() as any;
  const requestId = result.requestId;

  return { response, requestId, body };
}

// ============== Tests ==============
describe('End-to-End Integration', () => {

  describe('Request Validation', () => {
    it('should reject request without signature', async () => {
      const timestamp = Math.floor(Date.now() / 1000);
      const body = {
        projectId: CONFIG.projectId,
        apiKey: CONFIG.apiKey,
        timestamp,
        storage: { bucket: 'test-bucket' },
        items: [],
      };

      const response = await fetch(`${CONFIG.workerUrl}/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Project-ID': CONFIG.projectId,
          'X-API-Key': CONFIG.apiKey,
          'X-Timestamp': timestamp.toString(),
          // Missing X-Signature
        },
        body: JSON.stringify(body),
      });

      expect(response.status).toBe(401);
      const result = await response.json() as any;
      expect(result.error).toBe('Unauthorized');
    });

    it('should reject request with invalid signature', async () => {
      const timestamp = Math.floor(Date.now() / 1000);
      const body = {
        projectId: CONFIG.projectId,
        apiKey: CONFIG.apiKey,
        timestamp,
        storage: { bucket: 'test-bucket' },
        items: [],
      };

      const response = await fetch(`${CONFIG.workerUrl}/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Project-ID': CONFIG.projectId,
          'X-API-Key': CONFIG.apiKey,
          'X-Timestamp': timestamp.toString(),
          'X-Signature': 'invalid-signature-here',
        },
        body: JSON.stringify(body),
      });

      expect(response.status).toBe(401);
    });

    it('should reject request with expired timestamp', async () => {
      const expiredTimestamp = Math.floor(Date.now() / 1000) - 600; // 10 minutes ago
      const body = {
        projectId: CONFIG.projectId,
        apiKey: CONFIG.apiKey,
        timestamp: expiredTimestamp,
        storage: { bucket: 'test-bucket' },
        items: [],
      };

      const signature = generateRequestSignature(body, CONFIG.callbackSecret);

      const response = await fetch(`${CONFIG.workerUrl}/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Project-ID': CONFIG.projectId,
          'X-API-Key': CONFIG.apiKey,
          'X-Timestamp': expiredTimestamp.toString(),
          'X-Signature': signature,
        },
        body: JSON.stringify(body),
      });

      expect(response.status).toBe(401);
      const result = await response.json() as any;
      expect(result.message).toContain('expired');
    });
  });

  describe('Image Processing - Base64', () => {
    // 1x1 red PNG
    const base64Image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

    it('should accept base64 image save request', async () => {
      const { response, requestId } = await sendProcessRequest([
        {
          id: 'base64-save-1',
          base64: base64Image,
          mimeType: 'image/png',
          type: 'image',
          operations: [
            {
              type: 'save',
              config: {
                key: `test-base64-${Date.now()}.png`,
                code: 'original',
                public: true,
              },
            },
          ],
        },
      ]);

      expect(response.status).toBe(202);
      const result = await response.json() as any;
      expect(result.success).toBe(true);
      expect(result.requestId).toBe(requestId);
      expect(result.items).toBe(1);
    });

    it('should accept base64 image with compress operation', async () => {
      const { response } = await sendProcessRequest([
        {
          id: 'base64-compress-1',
          base64: base64Image,
          mimeType: 'image/png',
          type: 'image',
          operations: [
            {
              type: 'save',
              config: { key: `original-${Date.now()}.png`, code: 'original', public: true },
            },
            {
              type: 'compress_to_avif',
              config: { key: `compressed-${Date.now()}.avif`, code: 'compressed', quality: 40, public: true },
            },
          ],
        },
      ]);

      expect(response.status).toBe(202);
    });
  });

  describe('Image Processing - URL', () => {
    it('should accept image URL save request', async () => {
      const { response, requestId } = await sendProcessRequest([
        {
          id: 'url-save-1',
          sourceUrl: 'https://example.com/sample-image.png',
          type: 'image',
          operations: [
            {
              type: 'save',
              config: {
                key: `url-image-${Date.now()}.png`,
                code: 'original',
                public: true,
              },
            },
          ],
        },
      ]);

      expect(response.status).toBe(202);
      const result = await response.json() as any;
      expect(result.success).toBe(true);
      expect(result.requestId).toBe(requestId);
    });

    it('should accept image URL with compress operation', async () => {
      const { response } = await sendProcessRequest([
        {
          id: 'url-compress-1',
          sourceUrl: 'https://example.com/sample-image.png',
          type: 'image',
          operations: [
            {
              type: 'save',
              config: { key: `url-original-${Date.now()}.png`, code: 'original', public: true },
            },
            {
              type: 'compress_to_avif',
              config: { key: `url-compressed-${Date.now()}.avif`, code: 'compressed', quality: 40, public: true },
            },
          ],
        },
      ]);

      expect(response.status).toBe(202);
    });
  });

  describe('Batch Processing', () => {
    const base64Image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    it('should accept multiple items in single request', async () => {
      const { response } = await sendProcessRequest([
        {
          id: 'batch-item-1',
          base64: base64Image,
          mimeType: 'image/png',
          type: 'image',
          operations: [
            { type: 'save', config: { key: `batch-1-${Date.now()}.png`, code: 'original', public: true } },
          ],
        },
        {
          id: 'batch-item-2',
          base64: base64Image,
          mimeType: 'image/png',
          type: 'image',
          operations: [
            { type: 'save', config: { key: `batch-2-${Date.now()}.png`, code: 'original', public: true } },
          ],
        },
        {
          id: 'batch-item-3',
          base64: base64Image,
          mimeType: 'image/png',
          type: 'image',
          operations: [
            { type: 'save', config: { key: `batch-3-${Date.now()}.png`, code: 'original', public: true } },
          ],
        },
      ]);

      expect(response.status).toBe(202);
      const result = await response.json() as any;
      expect(result.items).toBe(3);
    });

    it('should handle mixed base64 and URL items', async () => {
      const { response } = await sendProcessRequest([
        {
          id: 'mixed-base64',
          base64: base64Image,
          mimeType: 'image/png',
          type: 'image',
          operations: [
            { type: 'save', config: { key: `mixed-base64-${Date.now()}.png`, code: 'original', public: true } },
          ],
        },
        {
          id: 'mixed-url',
          sourceUrl: 'https://example.com/sample-image.png',
          type: 'image',
          operations: [
            { type: 'save', config: { key: `mixed-url-${Date.now()}.png`, code: 'original', public: true } },
          ],
        },
      ]);

      expect(response.status).toBe(202);
      const result = await response.json() as any;
      expect(result.items).toBe(2);
    });
  });

  // Note: Idempotency test removed because requestId is now server-generated
  // Each request gets a unique UUID, so client-side idempotency control is no longer supported
});

describe('Video Processing', () => {
  const testVideoUrl = 'https://example.com/sample-video.mp4';

  it('should accept video thumbnail extraction request', async () => {
    const { response, requestId } = await sendProcessRequest([
      {
        id: 'video-thumbnail-1',
        sourceUrl: testVideoUrl,
        type: 'video',
        operations: [
          {
            type: 'extract_video_thumbnail',
            config: {
              key: `thumbnails/video-thumb-${Date.now()}.jpg`,
              code: 'thumbnail',
              timestamp: 1,
              format: 'jpg',
              public: true,
            },
          },
        ],
      },
    ]);

    expect(response.status).toBe(202);
    const result = await response.json() as any;
    expect(result.success).toBe(true);
    expect(result.requestId).toBe(requestId);
    expect(result.items).toBe(1);
  });

  it('should accept video metadata extraction request', async () => {
    const { response, requestId } = await sendProcessRequest([
      {
        id: 'video-metadata-1',
        sourceUrl: testVideoUrl,
        type: 'video',
        operations: [
          {
            type: 'extract_video_metadata',
            config: {
              code: 'metadata',
            },
          },
        ],
      },
    ]);

    expect(response.status).toBe(202);
    const result = await response.json() as any;
    expect(result.success).toBe(true);
    expect(result.requestId).toBe(requestId);
  });

  it('should accept video with both thumbnail and metadata operations', async () => {
    const { response } = await sendProcessRequest([
      {
        id: 'video-full-1',
        sourceUrl: testVideoUrl,
        type: 'video',
        operations: [
          {
            type: 'save',
            config: {
              key: `videos/original-${Date.now()}.mp4`,
              code: 'original',
              public: true,
            },
          },
          {
            type: 'extract_video_thumbnail',
            config: {
              key: `thumbnails/full-thumb-${Date.now()}.jpg`,
              code: 'thumbnail',
              timestamp: 2,
              format: 'jpg',
              public: true,
            },
          },
          {
            type: 'extract_video_metadata',
            config: {
              code: 'metadata',
            },
          },
        ],
      },
    ]);

    expect(response.status).toBe(202);
    const result = await response.json() as any;
    expect(result.success).toBe(true);
  });
});

describe('Callback Verification', () => {
  it('should verify callback signature correctly', () => {
    const payload = {
      callbackId: 'test-callback-id',
      timestamp: 1234567890,
      requestId: 'test-request-id',
      projectId: CONFIG.projectId,
      status: 'completed',
      results: [],
      summary: { total: 1, succeeded: 1, failed: 0, duration: 100 },
    };

    // Generate a valid signature
    const bodyJson = JSON.stringify(payload);
    const bodyHash = createHash('sha256').update(bodyJson).digest('hex');
    const message = [
      payload.callbackId,
      payload.timestamp.toString(),
      payload.requestId,
      bodyHash,
    ].join('\n');
    const validSignature = createHmac('sha256', CONFIG.callbackSecret)
      .update(message)
      .digest('hex');

    expect(verifyCallbackSignature(payload, validSignature, CONFIG.callbackSecret)).toBe(true);
    expect(verifyCallbackSignature(payload, 'invalid-signature', CONFIG.callbackSecret)).toBe(false);
  });
});
