/**
 * Temporary Callback Receiver Worker
 *
 * A simple worker to receive and log callbacks during testing.
 * Deploy temporarily for integration tests, then delete.
 *
 * Usage:
 *   wrangler deploy -c wrangler-callback.toml
 *   # Run tests
 *   wrangler delete media-processor-callback
 */

export interface Env {
  CALLBACK_LOGS: KVNamespace;
}

async function verifyCallbackSignature(payload: any, signature: string, secret: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const bodyJson = JSON.stringify(payload);

  // Hash the body
  const bodyHashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(bodyJson));
  const bodyHash = Array.from(new Uint8Array(bodyHashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  const message = [
    payload.callbackId,
    payload.timestamp.toString(),
    payload.taskId,
    payload.requestId,
    bodyHash,
  ].join('\n');

  // Generate HMAC signature
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  const expectedSignature = Array.from(new Uint8Array(signatureBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  return signature === expectedSignature;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check
    if (request.method === 'GET' && url.pathname === '/') {
      return Response.json({
        status: 'ok',
        message: 'Callback receiver ready',
        timestamp: Date.now(),
      });
    }

    // Get received callbacks
    if (request.method === 'GET' && url.pathname === '/logs') {
      const requestId = url.searchParams.get('requestId');
      if (!requestId) {
        return Response.json({ error: 'requestId required' }, { status: 400 });
      }

      const logs = await env.CALLBACK_LOGS.get(`callback:${requestId}`, 'json');
      return Response.json({
        requestId,
        callback: logs,
        found: !!logs,
      });
    }

    // Clear logs
    if (request.method === 'DELETE' && url.pathname === '/logs') {
      const requestId = url.searchParams.get('requestId');
      if (!requestId) {
        return Response.json({ error: 'requestId required' }, { status: 400 });
      }

      await env.CALLBACK_LOGS.delete(`callback:${requestId}`);
      return Response.json({ success: true, requestId });
    }

    // Receive callback
    if (request.method === 'POST' && url.pathname === '/callback') {
      try {
        const payload = await request.json() as any;
        const signature = request.headers.get('x-signature') || '';

        // Get secret from query param for testing
        const secret = url.searchParams.get('secret') || '';

        // Verify signature
        const isValid = await verifyCallbackSignature(payload, signature, secret);

        // Store callback with metadata
        const headers: Record<string, string> = {};
        request.headers.forEach((value, key) => {
          headers[key] = value;
        });

        const callbackData = {
          payload,
          headers,
          signatureValid: isValid,
          receivedAt: Date.now(),
        };

        // Store in KV with requestId as key
        await env.CALLBACK_LOGS.put(
          `callback:${payload.requestId}`,
          JSON.stringify(callbackData),
          { expirationTtl: 3600 } // 1 hour expiry
        );

        console.log('Callback received:', {
          requestId: payload.requestId,
          taskId: payload.taskId,
          status: payload.status,
          signatureValid: isValid,
        });

        return Response.json({
          success: true,
          requestId: payload.requestId,
          signatureValid: isValid,
        });
      } catch (error) {
        console.error('Error processing callback:', error);
        return Response.json(
          { error: 'Invalid request', details: (error as Error).message },
          { status: 400 }
        );
      }
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  },
};
