/**
 * FFmpeg REST API Server for Cloudflare Containers
 *
 * Endpoints:
 * - GET  /health           - Health check
 * - POST /probe            - Get media metadata (JSON body: { url })
 * - POST /thumbnail        - Extract thumbnail (JSON body: { url, time?, format? })
 * - POST /image-compress   - Compress image (JSON body: { url, format?, quality? })
 */

const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 8080;

// Ensure directories exist
const outputDir = '/app/outputs';
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

/**
 * Parse JSON body from request
 */
async function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Send JSON response
 */
function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

/**
 * Run ffprobe and return metadata
 */
function ffprobe(url) {
  return new Promise((resolve, reject) => {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      url
    ];

    const proc = spawn('ffprobe', args);
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', data => stdout += data);
    proc.stderr.on('data', data => stderr += data);

    proc.on('close', code => {
      if (code !== 0) {
        reject(new Error(stderr || `ffprobe exited with code ${code}`));
      } else {
        try {
          resolve(JSON.parse(stdout));
        } catch (e) {
          reject(new Error('Failed to parse ffprobe output'));
        }
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Compress image with auto-resize for large images
 * Version: 2.0 - Added auto-resize for AVIF > 2048px
 */
async function compressImage(url, format, quality) {
  return new Promise(async (resolve, reject) => {
    const outputFile = path.join(outputDir, `${Date.now()}.${format}`);

    const args = [
      '-i', url,
    ];

    // For AVIF, check image size and resize if > 2048px to avoid timeout
    if (format === 'avif') {
      try {
        const metadata = await ffprobe(url);
        const width = metadata.streams?.[0]?.width || 0;
        const height = metadata.streams?.[0]?.height || 0;
        const maxDim = Math.max(width, height);

        console.log(`[${new Date().toISOString()}] Image dimensions: ${width}x${height}`);

        // If image is larger than 2048px, resize it
        if (maxDim > 2048) {
          console.log(`[${new Date().toISOString()}] Resizing large image (${maxDim}px > 2048px)`);
          args.push(
            '-vf', `scale='min(2048,iw)':'min(2048,ih)':force_original_aspect_ratio=decrease`
          );
        }
      } catch (error) {
        console.log(`[${new Date().toISOString()}] Warning: Could not get image dimensions, proceeding without resize`);
      }

      args.push(
        '-c:v', 'libsvtav1',  // Use SVT-AV1 (5-10x faster than libaom)
        '-crf', String(quality || 30),
        '-preset', '8',       // 0-13, higher is faster (8 is good balance)
        '-svtav1-params', 'fast-decode=1:tune=0'  // Optimize for fast decode
      );
    } else if (format === 'webp') {
      args.push(
        '-c:v', 'libwebp',
        '-quality', String(quality || 80)
      );
    } else if (format === 'jpg' || format === 'jpeg') {
      args.push(
        '-q:v', String(Math.floor((100 - (quality || 85)) / 10))  // FFmpeg uses 2-31, lower is better
      );
    } else if (format === 'png') {
      args.push(
        '-compression_level', '9'
      );
    }

    args.push('-y', outputFile);  // Overwrite output file

    console.log(`[${new Date().toISOString()}] FFmpeg compress: ffmpeg ${args.join(' ')}`);

    const proc = spawn('ffmpeg', args);
    let stderr = '';

    proc.stderr.on('data', data => {
      stderr += data;
      // Log progress but don't accumulate everything
      const text = data.toString();
      if (text.includes('frame=') || text.includes('time=')) {
        process.stdout.write('.');  // Progress indicator
      }
    });

    proc.on('close', code => {
      console.log('');  // New line after progress dots
      if (code !== 0) {
        // Extract only the last error lines, not the entire stderr
        const errorLines = stderr.split('\n').filter(line =>
          line.includes('Error') || line.includes('error') ||
          line.includes('failed') || line.includes('Invalid')
        ).slice(-10).join('\n');
        const errorMsg = errorLines || `ffmpeg exited with code ${code}`;
        console.log(`[${new Date().toISOString()}] FFmpeg error:`, errorMsg);
        reject(new Error(errorMsg));
      } else if (!fs.existsSync(outputFile)) {
        reject(new Error('Output file not created'));
      } else {
        console.log(`[${new Date().toISOString()}] FFmpeg compress completed: ${outputFile}`);
        resolve(outputFile);
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Extract thumbnail from video
 */
function extractThumbnail(url, time, format) {
  return new Promise((resolve, reject) => {
    const outputFile = path.join(outputDir, `${Date.now()}.${format}`);

    const args = [
      '-ss', String(time),
      '-i', url,
      '-vframes', '1',
      '-f', 'image2',
    ];

    // Format-specific options
    if (format === 'avif') {
      args.push('-c:v', 'libsvtav1', '-crf', '30', '-preset', '8');
    } else if (format === 'webp') {
      args.push('-c:v', 'libwebp', '-quality', '80');
    } else if (format === 'jpg' || format === 'jpeg') {
      args.push('-q:v', '2');
    }

    args.push(outputFile);

    console.log(`[${new Date().toISOString()}] FFmpeg command: ffmpeg ${args.join(' ')}`);

    const proc = spawn('ffmpeg', args);
    let stderr = '';

    proc.stderr.on('data', data => stderr += data);

    proc.on('close', code => {
      if (code !== 0) {
        reject(new Error(stderr || `ffmpeg exited with code ${code}`));
      } else if (!fs.existsSync(outputFile)) {
        reject(new Error('Output file not created'));
      } else {
        resolve(outputFile);
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Main request handler
 */
async function handleRequest(req, res) {
  const timestamp = new Date().toISOString();
  const urlParts = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = urlParts.pathname;

  console.log(`[${timestamp}] ${req.method} ${pathname}`);

  try {
    // Health check
    if (req.method === 'GET' && pathname === '/health') {
      sendJson(res, 200, {
        status: 'OK',
        timestamp,
        service: 'FFmpeg Container',
        version: '1.0.0'
      });
      return;
    }

    // Root - API info
    if (req.method === 'GET' && pathname === '/') {
      sendJson(res, 200, {
        service: 'FFmpeg Container API',
        endpoints: {
          'GET /health': 'Health check',
          'POST /probe': 'Get media metadata { url }',
          'POST /thumbnail': 'Extract thumbnail { url, time?, format? }',
          'POST /image-compress': 'Compress image { url, format?, quality? }'
        }
      });
      return;
    }

    // Probe - Get metadata
    if (req.method === 'POST' && pathname === '/probe') {
      const body = await parseBody(req);

      if (!body.url) {
        sendJson(res, 400, { error: 'Missing url parameter' });
        return;
      }

      console.log(`[${timestamp}] Probing: ${body.url}`);
      const metadata = await ffprobe(body.url);

      sendJson(res, 200, metadata);
      return;
    }

    // Thumbnail - Extract frame
    if (req.method === 'POST' && pathname === '/thumbnail') {
      const body = await parseBody(req);

      if (!body.url) {
        sendJson(res, 400, { error: 'Missing url parameter' });
        return;
      }

      const format = body.format || 'jpg';
      const supportedFormats = ['jpg', 'jpeg', 'png', 'webp', 'avif'];

      if (!supportedFormats.includes(format.toLowerCase())) {
        sendJson(res, 400, {
          error: `Unsupported format: ${format}`,
          supported: supportedFormats
        });
        return;
      }

      // Get duration first if time not specified
      let time = body.time;
      if (time === undefined || time === null) {
        console.log(`[${timestamp}] Getting duration for: ${body.url}`);
        const metadata = await ffprobe(body.url);
        const duration = parseFloat(metadata.format?.duration || 0);
        time = duration > 2 ? 1 : duration / 2;
      }

      console.log(`[${timestamp}] Extracting thumbnail at ${time}s from: ${body.url}`);
      const outputFile = await extractThumbnail(body.url, time, format.toLowerCase());

      // Read file and send as response
      const fileBuffer = fs.readFileSync(outputFile);
      const stats = fs.statSync(outputFile);

      // Clean up
      fs.unlinkSync(outputFile);

      const contentType = {
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'png': 'image/png',
        'webp': 'image/webp',
        'avif': 'image/avif'
      }[format.toLowerCase()];

      console.log(`[${timestamp}] Thumbnail generated: ${stats.size} bytes`);

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': fileBuffer.length
      });
      res.end(fileBuffer);
      return;
    }

    // Compress - Compress image
    if (req.method === 'POST' && pathname === '/image-compress') {
      const body = await parseBody(req);

      if (!body.url) {
        sendJson(res, 400, { error: 'Missing url parameter' });
        return;
      }

      const format = body.format || 'avif';
      const quality = body.quality;
      const supportedFormats = ['jpg', 'jpeg', 'png', 'webp', 'avif'];

      if (!supportedFormats.includes(format.toLowerCase())) {
        sendJson(res, 400, {
          error: `Unsupported format: ${format}`,
          supported: supportedFormats
        });
        return;
      }

      console.log(`[${timestamp}] Compressing image: ${body.url} to ${format} (quality: ${quality || 'default'})`);
      const outputFile = await compressImage(body.url, format.toLowerCase(), quality);

      // Read file and send as response
      const fileBuffer = fs.readFileSync(outputFile);
      const stats = fs.statSync(outputFile);

      // Clean up
      fs.unlinkSync(outputFile);

      const contentType = {
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'png': 'image/png',
        'webp': 'image/webp',
        'avif': 'image/avif'
      }[format.toLowerCase()];

      console.log(`[${timestamp}] Image compressed: ${stats.size} bytes`);

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': fileBuffer.length
      });
      res.end(fileBuffer);
      return;
    }

    // 404 for unknown routes
    sendJson(res, 404, { error: 'Not found' });

  } catch (error) {
    console.error(`[${timestamp}] Error:`, error.message);
    sendJson(res, 500, { error: error.message });
  }
}

// Create and start server
const server = http.createServer(handleRequest);

server.listen(PORT, '0.0.0.0', () => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ==========================================`);
  console.log(`[${timestamp}] FFmpeg Container API Started`);
  console.log(`[${timestamp}] Port: ${PORT}`);
  console.log(`[${timestamp}] Host: 0.0.0.0`);
  console.log(`[${timestamp}] Node.js: ${process.version}`);
  console.log(`[${timestamp}] ==========================================`);
});
