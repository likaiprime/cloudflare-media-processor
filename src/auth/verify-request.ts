/**
 * Request Verification
 * Verifies incoming requests from clients using HMAC-SHA256
 */

import { Env, BatchMediaProcessRequest } from '../types';

export async function verifyIncomingRequest(
  request: Request,
  env: Env
): Promise<{ valid: boolean; error?: string }> {
  try {
    // 1. Extract required headers
    const projectId = request.headers.get('X-Project-ID');
    const apiKey = request.headers.get('X-API-Key');
    const requestId = request.headers.get('X-Request-ID');
    const timestamp = request.headers.get('X-Timestamp');
    const signature = request.headers.get('X-Signature');

    if (!projectId || !apiKey || !requestId || !timestamp || !signature) {
      return { valid: false, error: 'Missing required headers' };
    }

    // 2. Verify timestamp (±5 minutes)
    const now = Math.floor(Date.now() / 1000);
    const requestTime = parseInt(timestamp);

    if (isNaN(requestTime)) {
      return { valid: false, error: 'Invalid timestamp format' };
    }

    if (Math.abs(now - requestTime) > 300) {
      return { valid: false, error: 'Request expired' };
    }

    // 3. Load project configuration
    const project = await loadProjectConfig(projectId, env);
    if (!project) {
      return { valid: false, error: 'Project not found' };
    }

    if (project.status !== 'active') {
      return { valid: false, error: 'Project suspended' };
    }

    // 4. Verify API key
    if (project.apiKey !== apiKey) {
      return { valid: false, error: 'Invalid API key' };
    }

    // 5. Verify signature (using full body hash)
    const bodyRaw = await request.clone().text();
    const bodyData = JSON.parse(bodyRaw) as BatchMediaProcessRequest;

    const isValid = await verifySignature(
      bodyData,
      bodyRaw,
      signature,
      project.apiSecret
    );

    if (!isValid) {
      return { valid: false, error: 'Invalid signature' };
    }

    return { valid: true };

  } catch (error) {
    console.error('[verifyIncomingRequest] Error:', error);
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Verification failed'
    };
  }
}

async function loadProjectConfig(
  projectId: string,
  env: Env
): Promise<any | null> {
  try {
    const result = await env.DB.prepare(
      'SELECT * FROM projects WHERE id = ? AND status = ?'
    )
      .bind(projectId, 'active')
      .first();

    if (!result) {
      return null;
    }

    return {
      id: result.id,
      name: result.name,
      apiKey: result.api_key,
      apiSecret: result.api_secret,
      callbackUrl: result.callback_url,
      callbackSecret: result.callback_secret,
      storageConfig: JSON.parse(result.storage_config as string),
      processingConfig: result.processing_config ? JSON.parse(result.processing_config as string) : {},
      maxFileSize: result.max_file_size,
      maxConcurrentTasks: result.max_concurrent_tasks,
      allowedFormats: result.allowed_formats ? JSON.parse(result.allowed_formats as string) : [],
      status: result.status,
    };
  } catch (error) {
    console.error('[loadProjectConfig] Error:', error);
    return null;
  }
}

async function verifySignature(
  body: BatchMediaProcessRequest,
  bodyRaw: string,
  signature: string,
  apiSecret: string
): Promise<boolean> {
  try {
    const encoder = new TextEncoder();

    // 1. Hash the entire request body for integrity
    const bodyHashBuffer = await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(bodyRaw)
    );
    const bodyHash = Array.from(new Uint8Array(bodyHashBuffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');

    // 2. Build canonical string: headers + body hash
    // This ensures the entire request body is covered by the signature
    const canonical = [
      body.projectId,
      body.apiKey,
      body.requestId,
      body.timestamp.toString(),
      bodyHash,  // Hash of entire body instead of just first item
    ].join('\n');

    // 3. Generate HMAC signature
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(apiSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );

    const signatureBuffer = await crypto.subtle.sign(
      'HMAC',
      key,
      encoder.encode(canonical)
    );

    const expectedSignature = Array.from(new Uint8Array(signatureBuffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');

    return signature === expectedSignature;

  } catch (error) {
    console.error('[verifySignature] Error:', error);
    return false;
  }
}

export { loadProjectConfig };
