#!/usr/bin/env tsx
/**
 * Test script for video thumbnail extraction and save
 */

const WORKER_URL = process.env.WORKER_URL || 'https://media-processor-gateway.YOUR-SUBDOMAIN.workers.dev';
const PROJECT_ID = process.env.PROJECT_ID || 'YOUR_PROJECT_ID';
const API_KEY = process.env.API_KEY || 'YOUR_API_KEY';
const API_SECRET = process.env.API_SECRET || 'YOUR_API_SECRET';
const VIDEO_URL = process.env.VIDEO_URL || 'https://example.com/sample-video.mp4';

interface ProcessResponse {
  success?: boolean;
  taskId?: string;
  requestId?: string;
  message?: string;
  error?: string;
}

async function generateSignature(
  bodyRaw: string,
  projectId: string,
  apiKey: string,
  requestId: string,
  timestamp: number,
  apiSecret: string
): Promise<string> {
  const encoder = new TextEncoder();

  // 1. Hash the entire request body
  const bodyHashBuffer = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(bodyRaw)
  );
  const bodyHash = Array.from(new Uint8Array(bodyHashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  // 2. Build canonical string
  const canonical = [
    projectId,
    apiKey,
    requestId,
    timestamp.toString(),
    bodyHash,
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

  const signature = Array.from(new Uint8Array(signatureBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  return signature;
}

async function testVideoThumbnail(): Promise<void> {
  console.log('\n🎬 Testing Video Thumbnail Extraction and Save');
  console.log('================================================');
  console.log(`Video URL: ${VIDEO_URL}`);

  const requestId = `test-thumbnail-${Date.now()}`;
  const timestamp = Math.floor(Date.now() / 1000);

  const requestBody = {
    projectId: PROJECT_ID,
    apiKey: API_KEY,
    requestId: requestId,
    timestamp: timestamp,
    storage: {
      bucket: process.env.BUCKET_NAME || 'your-bucket-name',
      pathPrefix: 'test/',
    },
    items: [
      {
        id: `item-${Date.now()}`,
        sourceUrl: VIDEO_URL,
        type: 'video',
        operations: [
          {
            type: 'extract_video_thumbnail',
            config: {
              key: 'thumbnails/video-cover.jpg',
              code: 'thumbnail',
              timestamp: 0.0,  // Extract frame at 0 seconds
              format: 'jpg',
              quality: 85,
              public: true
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
    ],
  };

  const bodyRaw = JSON.stringify(requestBody);
  const signature = await generateSignature(
    bodyRaw,
    PROJECT_ID,
    API_KEY,
    requestId,
    timestamp,
    API_SECRET
  );

  try {
    console.log('\n📤 Sending request...');
    const response = await fetch(WORKER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Project-ID': PROJECT_ID,
        'X-API-Key': API_KEY,
        'X-Request-ID': requestId,
        'X-Timestamp': timestamp.toString(),
        'X-Signature': signature,
      },
      body: bodyRaw,
    });

    const result: ProcessResponse = await response.json();

    if (response.ok && result.taskId) {
      console.log(`✅ Request accepted!`);
      console.log(`   Task ID: ${result.taskId}`);
      console.log(`   Request ID: ${result.requestId}`);

      // Wait for processing
      console.log('\n⏳ Waiting for processing (20 seconds)...');
      await new Promise(resolve => setTimeout(resolve, 20000));

      // Check callback
      console.log('\n📥 Checking callback...');
      const callbackResponse = await fetch(
        `${process.env.CALLBACK_URL?.replace('/callback', '/logs') || 'https://media-processor-callback.YOUR-SUBDOMAIN.workers.dev/logs'}?requestId=${requestId}`
      );
      const callbackData = await callbackResponse.json();

      if (callbackData.found && callbackData.callback) {
        console.log('\n✅ Callback received!');
        console.log('\n📊 Processing Results:');
        console.log(JSON.stringify(callbackData.callback.payload, null, 2));

        // Display results in a readable format
        const operations = callbackData.callback.payload.results?.[0]?.operations;
        if (operations && operations.length > 0) {
          console.log('\n📸 Thumbnail Operation:');
          const thumbnailOp = operations.find((op: any) => op.type === 'extract_video_thumbnail');
          if (thumbnailOp) {
            console.log(`   Status: ${thumbnailOp.status}`);
            console.log(`   Key: ${thumbnailOp.key}`);
            console.log(`   Format: ${thumbnailOp.format}`);
            console.log(`   Size: ${thumbnailOp.size} bytes`);
            console.log(`   URL: ${thumbnailOp.url}`);
          }

          console.log('\n📹 Video Metadata:');
          const metadataOp = operations.find((op: any) => op.type === 'extract_video_metadata');
          if (metadataOp) {
            console.log(`   Duration: ${metadataOp.duration} seconds`);
            console.log(`   Resolution: ${metadataOp.width}x${metadataOp.height}`);
            console.log(`   Video Codec: ${metadataOp.codec}`);
            console.log(`   Bitrate: ${metadataOp.bitrate} bps`);
            console.log(`   Has Audio: ${metadataOp.hasAudio}`);
            if (metadataOp.hasAudio) {
              console.log(`   Audio Codec: ${metadataOp.audioCodec}`);
              console.log(`   Audio Bitrate: ${metadataOp.audioBitrate} bps`);
              console.log(`   Sample Rate: ${metadataOp.audioSampleRate} Hz`);
              console.log(`   Channels: ${metadataOp.audioChannels}`);
            }
          }
        }

        console.log(`\n🔐 Signature Valid: ${callbackData.callback.signatureValid}`);
      } else {
        console.log('⚠️  No callback received yet');
        console.log('Response:', JSON.stringify(callbackData, null, 2));
      }
    } else {
      console.log(`❌ Request failed:`, result.error || result.message);
      console.log(`Response:`, JSON.stringify(result, null, 2));
    }
  } catch (error) {
    console.log(`❌ Request failed:`, error);
  }
}

async function main() {
  await testVideoThumbnail();
  console.log('\n✨ Test completed!\n');
}

main().catch(console.error);
