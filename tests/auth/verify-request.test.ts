import { describe, it, expect, beforeEach } from 'vitest';
import { verifyIncomingRequest } from '../../src/auth/verify-request';

describe('verifyIncomingRequest', () => {
  let mockEnv: any;

  beforeEach(() => {
    mockEnv = {
      DB: {
        prepare: (query: string) => ({
          bind: (...args: any[]) => ({
            first: async () => ({
              id: 'test-project',
              name: 'Test Project',
              api_key: 'test-api-key',
              callback_secret: 'test-secret',
              storage_config: JSON.stringify({
                defaultBucket: 'test-bucket',
                allowedBuckets: ['test-bucket'],
              }),
            }),
          }),
        }),
      },
      REQUEST_CACHE: {
        get: async () => null,
        put: async () => {},
      },
    };
  });

  it('should reject request without required headers', async () => {
    const request = new Request('https://example.com/process', {
      method: 'POST',
      headers: {},
    });

    const result = await verifyIncomingRequest(request, mockEnv);

    expect(result.valid).toBe(false);
    expect(result.error).toContain('Missing required header');
  });

  it('should reject request with expired timestamp', async () => {
    const oldTimestamp = Math.floor(Date.now() / 1000) - 600; // 10 minutes ago

    const request = new Request('https://example.com/process', {
      method: 'POST',
      headers: {
        'X-Project-ID': 'test-project',
        'X-API-Key': 'test-api-key',
        'X-Timestamp': oldTimestamp.toString(),
        'X-Signature': 'dummy-signature',
      },
    });

    const result = await verifyIncomingRequest(request, mockEnv);

    expect(result.valid).toBe(false);
    expect(result.error).toContain('Timestamp expired');
  });

  it('should reject request with invalid API key', async () => {
    const timestamp = Math.floor(Date.now() / 1000);

    const request = new Request('https://example.com/process', {
      method: 'POST',
      headers: {
        'X-Project-ID': 'test-project',
        'X-API-Key': 'wrong-api-key',
        'X-Timestamp': timestamp.toString(),
        'X-Signature': 'dummy-signature',
      },
    });

    const result = await verifyIncomingRequest(request, mockEnv);

    expect(result.valid).toBe(false);
    expect(result.error).toContain('Invalid API key');
  });

  // Note: Full signature verification test would require implementing the actual signing logic
});
