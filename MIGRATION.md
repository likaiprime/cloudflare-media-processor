# Migration from local-test.ts to Vitest Integration Tests

## Summary of Changes

The manual testing script `scripts/local-test.ts` has been replaced with a proper Vitest-based integration testing framework.

## What Changed

### Before (Old Approach)

```bash
# Terminal 1: Start local callback server
npx tsx scripts/local-test.ts

# Terminal 2: Setup port forwarding
# Use ngrok, cloudflared, or other tunnel service
```

**Issues:**
- Required local HTTP server on port 47890
- Needed external tunnel/proxy (ngrok, etc.)
- Manual script with console logs only
- No test assertions or validation
- Hard to automate in CI/CD
- Complex network setup

### After (New Approach)

```bash
# One-time setup
npm run test:setup

# Run tests anytime
npm run test:integration

# Cleanup when done
npm run test:cleanup
```

**Benefits:**
- ✅ No local server needed
- ✅ No port forwarding/tunneling required
- ✅ Proper test framework with assertions
- ✅ Easy to run in CI/CD
- ✅ Automatic result polling and validation
- ✅ Callback worker handles everything

## New Files

| File | Purpose |
|------|---------|
| [src/callback-receiver.ts](src/callback-receiver.ts) | Temporary worker to receive callbacks |
| [wrangler-callback.toml](wrangler-callback.toml) | Config for callback worker |
| [tests/integration/media-processor.test.ts](tests/integration/media-processor.test.ts) | Integration tests using Vitest |
| [scripts/setup-callback-worker.sh](scripts/setup-callback-worker.sh) | Setup script for callback worker |
| [scripts/cleanup-callback-worker.sh](scripts/cleanup-callback-worker.sh) | Cleanup script |
| [.env.test.example](.env.test.example) | Environment variables template |
| [TESTING.md](TESTING.md) | Testing guide |
| [README.integration-tests.md](README.integration-tests.md) | Detailed integration testing docs |

## How to Migrate

### 1. Setup (First Time)

```bash
# Deploy callback receiver worker
npm run test:setup

# Copy environment template
cp .env.test.example .env.test

# Edit .env.test with your worker URLs
nano .env.test
```

### 2. Run Tests

```bash
npm run test:integration
```

### 3. Cleanup

```bash
npm run test:cleanup
```

## Architecture Comparison

### Old: Local Server + Tunnel

```
┌──────────────┐     ┌──────────┐     ┌────────┐     ┌──────────┐
│ local-test.ts│────▶│  Worker  │────▶│ Tunnel │────▶│localhost │
│   (manual)   │     │          │     │ (ngrok)│     │  :47890  │
└──────────────┘     └──────────┘     └────────┘     └──────────┘
    Console logs          HTTP           Port fwd       HTTP server
```

### New: Callback Worker + Polling

```
┌───────────┐     ┌──────────┐     ┌──────────────────┐
│  Vitest   │────▶│  Worker  │────▶│ Callback Worker  │
│   Tests   │◀────│          │     │   (temporary)    │
└───────────┘     └──────────┘     └──────────────────┘
  Assertions         HTTP                KV Storage
     │                                        │
     └──── Poll for results ─────────────────┘
```

## Test Examples

### Old Way (local-test.ts)

```typescript
// Manual script with console logs
async function sendTestRequest(testCase: {
  name: string;
  items: any[];
}) {
  const response = await fetch(CONFIG.workerUrl, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  console.log('Response:', await response.json());
  // No assertions, just logs
}
```

### New Way (Vitest)

```typescript
// Proper test with assertions
it('should process audio with metadata', async () => {
  const { requestId } = await sendProcessRequest({
    items: [/* ... */],
  });

  const callback = await waitForCallback(requestId);

  // Assert results
  expect(callback.payload.status).toBe('completed');
  expect(callback.signatureValid).toBe(true);
  expect(callback.payload.results[0].operations).toHaveLength(2);
});
```

## Environment Variables

### Old (local-test.ts)

```typescript
// Hardcoded in script
const CONFIG = {
  workerUrl: 'https://...',
  callbackPort: 47890,
  callbackHost: 'https://your-callback-host.example.com',
  projectId: '...',
  // ...
};
```

### New (.env.test)

```bash
# Configurable via environment
WORKER_URL=https://media-processor-gateway.YOUR.workers.dev
CALLBACK_URL=https://media-processor-callback.YOUR.workers.dev/callback
PROJECT_ID=YOUR_PROJECT_ID
API_KEY=YOUR_API_KEY
CALLBACK_SECRET=YOUR_CALLBACK_SECRET
```

## npm Scripts

### Old

```json
{
  "scripts": {
    // No test scripts, manual execution
  }
}
```

Run with: `npx tsx scripts/local-test.ts`

### New

```json
{
  "scripts": {
    "test": "vitest",
    "test:integration": "vitest run --config vitest.integration.config.ts",
    "test:setup": "bash scripts/setup-callback-worker.sh",
    "test:cleanup": "bash scripts/cleanup-callback-worker.sh"
  }
}
```

Run with: `npm run test:integration`

## CI/CD Support

### Before

Not practical - requires local server and tunneling.

### After

Easy to integrate:

```yaml
- name: Setup callback worker
  run: npm run test:setup

- name: Run integration tests
  run: npm run test:integration
  env:
    WORKER_URL: ${{ secrets.WORKER_URL }}
    # ... other env vars

- name: Cleanup
  if: always()
  run: npm run test:cleanup
```

## Callback Flow

### Old Flow

1. Start local HTTP server (localhost:47890)
2. Setup tunnel to expose local server
3. Run test script manually
4. Wait and watch console logs
5. Stop server when done

### New Flow

1. Deploy callback worker (one-time: `npm run test:setup`)
2. Run tests: `npm run test:integration`
3. Tests automatically:
   - Send requests
   - Poll callback worker for results
   - Assert and validate responses
   - Clean up after each test
4. Delete callback worker when finished: `npm run test:cleanup`

## Troubleshooting

### "Can't connect to localhost:47890"

This is the old approach. Use the new testing framework:

```bash
npm run test:integration
```

### "Need to setup ngrok/tunnel"

Not needed anymore! Callback worker handles everything:

```bash
npm run test:setup
```

### "How do I see callback data?"

Tests automatically verify callbacks. Check test output:

```bash
npm run test:integration -- --reporter=verbose
```

Or view callback worker logs:

```bash
npx wrangler tail media-processor-callback
```

## Benefits Summary

| Feature | Old Approach | New Approach |
|---------|-------------|--------------|
| Server | Local (port 47890) | Cloudflare Worker |
| Tunneling | Required (ngrok/etc) | Not needed |
| Test Framework | Manual script | Vitest |
| Assertions | Console logs only | Proper test assertions |
| Automation | Manual | Fully automated |
| CI/CD | Difficult | Easy |
| Cleanup | Manual | Automatic |
| Results | Watch logs | Test reports |

## Questions?

See detailed documentation:
- [TESTING.md](TESTING.md) - Complete testing guide
- [README.integration-tests.md](README.integration-tests.md) - Integration testing details
