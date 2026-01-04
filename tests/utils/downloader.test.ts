import { describe, it, expect } from 'vitest';
import { downloadFromBase64 } from '../../src/utils/downloader';

describe('downloader', () => {
  describe('downloadFromBase64', () => {
    it('should decode base64 string to blob', async () => {
      const base64 = 'SGVsbG8gV29ybGQ='; // "Hello World"
      const blob = await downloadFromBase64(base64, 'text/plain');

      expect(blob.type).toBe('text/plain');
      expect(blob.size).toBeGreaterThan(0);

      const text = await blob.text();
      expect(text).toBe('Hello World');
    });

    it('should handle image base64 data', async () => {
      // 1x1 transparent PNG
      const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const blob = await downloadFromBase64(base64, 'image/png');

      expect(blob.type).toBe('image/png');
      expect(blob.size).toBeGreaterThan(0);
    });

    it('should default to application/octet-stream if no mime type provided', async () => {
      const base64 = 'SGVsbG8=';
      const blob = await downloadFromBase64(base64);

      expect(blob.type).toBe('application/octet-stream');
    });
  });
});
