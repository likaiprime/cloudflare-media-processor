# Integration Testing Guide

This guide explains how to run integration tests for the Cloudflare Media Processor using a temporary callback receiver worker.

## Overview

Instead of running a local HTTP server to receive callbacks, we deploy a temporary Cloudflare Worker that:
- Receives and validates callbacks from the media processor
- Stores callback data in KV for test verification
- Provides an API to poll for callback results

This approach eliminates the need for:
- Local port forwarding
- External tunneling services (like ngrok)
- Complex network configuration

## Setup

### 1. Deploy Callback Receiver Worker

Run the setup script to create KV namespaces and deploy the worker:

```bash
npm run test:setup
```

This will:
- Create KV namespaces for callback logs (production and preview)
- Update `wrangler-callback.toml` with the KV namespace IDs
- Deploy the `media-processor-callback` worker

### 2. Configure Environment Variables

Copy the example environment file:

```bash
cp .env.test.example .env.test
```

Update the URLs in `.env.test` with your actual worker URLs:

```bash
WORKER_URL=https://media-processor-gateway.YOUR-SUBDOMAIN.workers.dev
CALLBACK_URL=https://media-processor-callback.YOUR-SUBDOMAIN.workers.dev/callback
```

### 3. Run Integration Tests

```bash
npm run test:integration
```

The tests will:
1. Send processing requests to your media processor worker
2. Poll the callback receiver for results
3. Verify the callback payload and signature
4. Clean up callback logs after each test

## How It Works

### Callback Receiver Endpoints

**POST /callback**
- Receives callbacks from the media processor
- Validates signatures
- Stores callback data in KV with `requestId` as key
- Returns success response

**GET /logs?requestId=xxx**
- Retrieves stored callback data for a specific request
- Used by tests to poll for callback results

**DELETE /logs?requestId=xxx**
- Cleans up callback data after test verification

**GET /**
- Health check endpoint
- Returns `{status: "ok"}` when worker is ready

### Test Flow

```
┌──────────┐       ┌─────────────────┐       ┌──────────────────┐
│  Vitest  │──1───>│ Media Processor │──2───>│ Callback Worker  │
│   Test   │       │     Worker      │       │   (Temporary)    │
└──────────┘       └─────────────────┘       └──────────────────┘
     │                                               │
     │                                               ▼
     └──────────────3. Poll for results────>  KV: callback:xxx
```

1. Test sends processing request with callback URL
2. Media processor sends callback when done
3. Test polls callback worker for results

## Test Structure

### Integration Test File

[tests/integration/media-processor.test.ts](tests/integration/media-processor.test.ts)

Key test scenarios:
- **Audio Processing**: Single stem with metadata extraction
- **Parallel Processing**: Multiple audio stems processed concurrently
- **Error Handling**: Invalid URLs and error propagation

Each test:
1. Generates a unique `requestId`
2. Sends processing request
3. Waits for callback (with timeout)
4. Verifies callback payload and signature
5. Cleans up callback logs

### Helper Functions

**sendProcessRequest()**
- Constructs and signs the processing request
- Returns `requestId` for tracking

**waitForCallback(requestId, maxWaitMs)**
- Polls callback worker for results
- Returns callback data when available
- Throws timeout error if callback not received

**cleanupCallback(requestId)**
- Deletes callback logs from KV

## Cleanup

After running tests, delete the temporary callback receiver worker:

```bash
npm run test:cleanup
```

This removes the worker but preserves KV namespaces for safety.

To manually delete KV namespaces:

```bash
# Get namespace IDs from wrangler-callback.toml
wrangler kv namespace delete --namespace-id=<ID>
```

## Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `WORKER_URL` | Media processor gateway URL | `https://media-processor-gateway.YOUR.workers.dev` |
| `CALLBACK_URL` | Callback receiver endpoint | `https://media-processor-callback.YOUR.workers.dev/callback` |
| `PROJECT_ID` | Test project ID | `YOUR_PROJECT_ID` |
| `API_KEY` | Test API key | `YOUR_API_KEY` |
| `CALLBACK_SECRET` | Callback signature secret | `YOUR_CALLBACK_SECRET` |

## Development Workflow

### Running a Single Test

```bash
npm run test:integration -- -t "should process audio stems"
```

### Watch Mode (for development)

```bash
npx vitest --config vitest.integration.config.ts
```

### Debugging

View callback receiver logs:

```bash
npx wrangler tail media-processor-callback
```

Check callback logs manually:

```bash
curl "https://media-processor-callback.YOUR.workers.dev/logs?requestId=<REQUEST_ID>"
```

## Troubleshooting

### Callback Not Received

1. Check worker logs: `npx wrangler tail media-processor-callback`
2. Verify callback URL is accessible: `curl https://...`
3. Check signature secret matches in both workers
4. Increase timeout in `waitForCallback()`

### KV Namespace Errors

If you see "binding not found" errors:

1. Verify KV namespaces exist: `wrangler kv namespace list`
2. Check IDs in `wrangler-callback.toml` match
3. Re-run setup: `npm run test:setup`

### Signature Validation Fails

1. Ensure `CALLBACK_SECRET` matches in both workers
2. Check timestamp is within acceptable range
3. Verify request body is not modified before signing

## CI/CD Integration

For automated testing in CI/CD:

```yaml
# .github/workflows/integration-test.yml
- name: Setup callback worker
  run: npm run test:setup

- name: Run integration tests
  run: npm run test:integration
  env:
    WORKER_URL: ${{ secrets.WORKER_URL }}
    CALLBACK_URL: ${{ secrets.CALLBACK_URL }}
    PROJECT_ID: ${{ secrets.PROJECT_ID }}
    API_KEY: ${{ secrets.API_KEY }}
    CALLBACK_SECRET: ${{ secrets.CALLBACK_SECRET }}

- name: Cleanup
  if: always()
  run: npm run test:cleanup
```
