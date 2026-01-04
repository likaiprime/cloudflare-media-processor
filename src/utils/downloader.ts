/**
 * File Downloader with Retry Logic
 */

export interface DownloadOptions {
  maxRetries?: number;
  timeout?: number;
  onProgress?: (progress: { loaded: number; total: number; percent: number }) => void;
}

export async function downloadFile(
  url: string,
  options: DownloadOptions = {}
): Promise<Blob> {
  const {
    maxRetries = 5,
    timeout = 60000,
  } = options;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      const response = await fetch(url, {
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.blob();

    } catch (error) {
      lastError = error as Error;
      console.warn(`[downloadFile] Attempt ${attempt + 1} failed:`, error);

      if (attempt < maxRetries - 1) {
        const delay = Math.min(1000 * Math.pow(2, attempt), 10000);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError || new Error('Download failed after all retries');
}

export async function downloadFromBase64(
  base64: string,
  mimeType?: string
): Promise<Blob> {
  try {
    // Remove data URL prefix if present
    const base64Data = base64.replace(/^data:[^;]+;base64,/, '');

    // Decode base64
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);

    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    return new Blob([bytes], { type: mimeType });
  } catch (error) {
    console.error('[downloadFromBase64] Error:', error);
    throw new Error('Failed to decode base64 data');
  }
}
