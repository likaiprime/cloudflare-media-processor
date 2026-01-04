/**
 * Integration Tests for Media Processor
 *
 * Prerequisites:
 * 1. Deploy callback receiver: wrangler deploy -c wrangler-callback.toml
 * 2. Set environment variables:
 *    - WORKER_URL: Gateway worker URL
 *    - CALLBACK_URL: Callback receiver URL
 *    - PROJECT_ID: Test project ID
 *    - API_KEY: Test API key
 *    - CALLBACK_SECRET: Callback secret
 * 3. Run tests: npm run test:integration
 *
 * Cleanup:
 *    wrangler delete media-processor-callback
 */

import { describe, it, expect, beforeAll } from 'vitest';
import crypto from 'crypto';

// ============== Configuration ==============
const CONFIG = {
  workerUrl: process.env.WORKER_URL || 'https://media-processor-gateway.YOUR-SUBDOMAIN.workers.dev',
  callbackUrl: process.env.CALLBACK_URL || 'https://media-processor-callback.YOUR-SUBDOMAIN.workers.dev/callback',
  callbackLogsUrl: process.env.CALLBACK_URL?.replace('/callback', '/logs') || 'https://media-processor-callback.YOUR-SUBDOMAIN.workers.dev/logs',
  projectId: process.env.PROJECT_ID || 'YOUR_PROJECT_ID',
  apiKey: process.env.API_KEY || 'YOUR_API_KEY',
  callbackSecret: process.env.CALLBACK_SECRET || 'YOUR_CALLBACK_SECRET',
};

// ============== Signature Utilities ==============
function generateRequestSignature(body: any, bodyJson: string, secret: string): string {
  const bodyHash = crypto.createHash('sha256').update(bodyJson).digest('hex');

  const canonical = [
    body.projectId,
    body.apiKey,
    body.requestId,
    body.timestamp.toString(),
    bodyHash,
  ].join('\n');

  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(canonical);
  return hmac.digest('hex');
}

// ============== Helper Functions ==============
async function sendProcessRequest(params: {
  items: any[];
  metadata?: Record<string, any>;
}) {
  const timestamp = Math.floor(Date.now() / 1000);
  const requestId = crypto.randomUUID();

  const body = {
    projectId: CONFIG.projectId,
    apiKey: CONFIG.apiKey,
    requestId,
    timestamp,
    storage: {
      bucket: 'your-bucket-name',
      pathPrefix: 'test/',
    },
    callback: {
      url: `${CONFIG.callbackUrl}?secret=${CONFIG.callbackSecret}`,
      secret: CONFIG.callbackSecret,
    },
    items: params.items,
    metadata: params.metadata,
  };

  const bodyJson = JSON.stringify(body);
  const signature = generateRequestSignature(body, bodyJson, CONFIG.callbackSecret);

  const response = await fetch(`${CONFIG.workerUrl}/process`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Project-ID': CONFIG.projectId,
      'X-API-Key': CONFIG.apiKey,
      'X-Request-ID': requestId,
      'X-Timestamp': timestamp.toString(),
      'X-Signature': signature,
    },
    body: bodyJson,
  });

  const result = await response.json() as any;

  return {
    requestId,
    response,
    result,
    success: response.ok,
  };
}

async function waitForCallback(requestId: string, maxWaitMs: number = 60000): Promise<any> {
  const startTime = Date.now();
  const pollInterval = 2000; // 2 seconds

  while (Date.now() - startTime < maxWaitMs) {
    const response = await fetch(`${CONFIG.callbackLogsUrl}?requestId=${requestId}`);
    const data = await response.json() as any;

    if (data.found && data.callback) {
      return data.callback;
    }

    // Wait before next poll
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }

  throw new Error(`Callback timeout after ${maxWaitMs}ms for requestId: ${requestId}`);
}

async function cleanupCallback(requestId: string) {
  await fetch(`${CONFIG.callbackLogsUrl}?requestId=${requestId}`, {
    method: 'DELETE',
  });
}

// ============== Test Suites ==============
describe('Media Processor Integration Tests', () => {
  beforeAll(async () => {
    // Verify callback receiver is ready
    const response = await fetch(CONFIG.callbackUrl.replace('/callback', ''));
    expect(response.ok).toBe(true);

    const data = await response.json() as any;
    expect(data.status).toBe('ok');
  });

  describe('Audio Processing', () => {
    it('should process audio stems with metadata extraction', async () => {
      const { requestId, result, success } = await sendProcessRequest({
        items: [
          {
            id: 'audio-stem-vocals',
            sourceUrl: 'https://example.com/sample-audio.mp3',
            type: 'audio',
            operations: [
              {
                type: 'save',
                config: {
                  key: 'audio/stems/vocals.mp3',
                  code: 'original',
                  public: true,
                },
              },
              {
                type: 'extract_audio_metadata',
                config: {
                  code: 'metadata',
                },
              },
            ],
          },
        ],
        metadata: {
          userId: 'test-user',
          source: 'vitest-integration',
          testType: 'audio-metadata',
        },
      });

      // Check request was accepted
      expect(success).toBe(true);
      expect(result.taskId).toBeDefined();
      expect(result.requestId).toBe(requestId);

      // Wait for callback
      const callback = await waitForCallback(requestId, 90000);

      // Verify callback structure
      expect(callback.payload).toBeDefined();
      expect(callback.payload.status).toBe('completed');
      expect(callback.payload.requestId).toBe(requestId);
      expect(callback.signatureValid).toBe(true);

      // Verify results
      const itemResult = callback.payload.results[0];
      expect(itemResult.itemId).toBe('audio-stem-vocals');
      expect(itemResult.status).toBe('completed');
      expect(itemResult.operations).toHaveLength(2);

      // Verify save operation
      const saveOp = itemResult.operations.find((op: any) => op.type === 'save');
      expect(saveOp).toBeDefined();
      expect(saveOp.status).toBe('completed');
      expect(saveOp.url).toBeDefined();

      // Verify metadata extraction
      const metadataOp = itemResult.operations.find((op: any) => op.type === 'extract_audio_metadata');
      expect(metadataOp).toBeDefined();
      expect(metadataOp.status).toBe('completed');
      expect(metadataOp.metadata).toBeDefined();
      expect(metadataOp.metadata.duration).toBeGreaterThan(0);

      // Verify metadata passthrough
      expect(callback.payload.metadata).toEqual({
        userId: 'test-user',
        source: 'vitest-integration',
        testType: 'audio-metadata',
      });

      // Cleanup
      await cleanupCallback(requestId);
    }, 120000); // 2 minute timeout

    it('should process multiple audio stems in parallel', async () => {
      const stemUrls = {
        vocals: 'https://example.com/sample-vocals.mp3',
        bass: 'https://example.com/sample-bass.mp3',
        drums: 'https://example.com/sample-drums.mp3',
      };

      const items = Object.entries(stemUrls).map(([stemType, url]) => ({
        id: `audio-stem-${stemType}`,
        sourceUrl: url,
        type: 'audio' as const,
        operations: [
          {
            type: 'save' as const,
            config: {
              key: `audio/stems/${stemType}.mp3`,
              code: 'original',
              public: true,
            },
          },
          {
            type: 'extract_audio_metadata' as const,
            config: {
              code: 'metadata',
            },
          },
        ],
      }));

      const { requestId, success, result } = await sendProcessRequest({
        items,
        metadata: {
          testType: 'parallel-audio-stems',
          stemCount: items.length,
        },
      });

      expect(success).toBe(true);
      expect(result.taskId).toBeDefined();

      // Wait for callback
      const callback = await waitForCallback(requestId, 120000);

      // Verify all items completed
      expect(callback.payload.status).toBe('completed');
      expect(callback.payload.results).toHaveLength(3);

      for (const itemResult of callback.payload.results) {
        expect(itemResult.status).toBe('completed');
        expect(itemResult.operations).toHaveLength(2);

        const metadataOp = itemResult.operations.find((op: any) => op.type === 'extract_audio_metadata');
        expect(metadataOp.metadata.duration).toBeGreaterThan(0);
      }

      // Cleanup
      await cleanupCallback(requestId);
    }, 180000); // 3 minute timeout
  });

  describe('Error Handling', () => {
    it('should handle invalid source URL gracefully', async () => {
      const { requestId, success } = await sendProcessRequest({
        items: [
          {
            id: 'invalid-url-test',
            sourceUrl: 'https://invalid-domain-that-does-not-exist.com/file.mp3',
            type: 'audio',
            operations: [
              {
                type: 'save',
                config: {
                  key: 'test/invalid.mp3',
                  code: 'original',
                  public: true,
                },
              },
            ],
          },
        ],
        metadata: {
          testType: 'error-handling-invalid-url',
        },
      });

      expect(success).toBe(true);

      // Wait for callback
      const callback = await waitForCallback(requestId, 90000);

      // Should receive callback with error
      expect(callback.payload.status).toBe('partial');
      expect(callback.payload.results[0].status).toBe('failed');
      expect(callback.payload.results[0].error).toBeDefined();

      // Cleanup
      await cleanupCallback(requestId);
    }, 120000);
  });
});
