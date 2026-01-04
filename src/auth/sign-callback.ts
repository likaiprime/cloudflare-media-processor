/**
 * Callback Signing
 * Signs outgoing callbacks to clients using HMAC-SHA256
 */

import { Env, BatchProcessCallback } from '../types';

export async function sendCallback(
  payload: BatchProcessCallback,
  callbackUrl: string,
  callbackSecret: string,
  env: Env
): Promise<{ success: boolean; error?: string }> {
  try {
    // Generate signature
    const signature = await signCallback(payload, callbackSecret);

    // Send callback
    const response = await fetch(callbackUrl, {
      method: 'POST',
      headers: {
        'X-Callback-ID': payload.callbackId,
        'X-Timestamp': payload.timestamp.toString(),
        'X-Task-ID': payload.taskId,
        'X-Request-ID': payload.requestId,
        'X-Project-ID': payload.projectId,
        'X-Signature': signature,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[sendCallback] Callback failed:', {
        status: response.status,
        error: errorText,
      });
      return {
        success: false,
        error: `HTTP ${response.status}: ${errorText}`,
      };
    }

    console.log('[sendCallback] Callback sent successfully');
    return { success: true };

  } catch (error) {
    console.error('[sendCallback] Error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

async function signCallback(
  payload: BatchProcessCallback,
  secret: string
): Promise<string> {
  // 1. Calculate body hash
  const bodyJson = JSON.stringify(payload);
  const encoder = new TextEncoder();
  const bodyHashBuffer = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(bodyJson)
  );

  const bodyHash = Array.from(new Uint8Array(bodyHashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  // 2. Build signature message (using taskId as primary identifier)
  const message = [
    payload.callbackId,
    payload.timestamp.toString(),
    payload.taskId,
    payload.requestId,
    bodyHash,
  ].join('\n');

  // 3. Generate HMAC signature
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(message)
  );

  return Array.from(new Uint8Array(signatureBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
