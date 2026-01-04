# Testing Guide

## Quick Start

### Unit Tests

Run unit tests using Vitest:

```bash
npm test
```

Watch mode for development:

```bash
npm test -- --watch
```

### Integration Tests

Integration tests use a temporary Cloudflare Worker to receive callbacks instead of a local server.

**Setup (first time only):**

```bash
npm run test:setup
```

This deploys a temporary callback receiver worker to your Cloudflare account.

**Configure environment:**

```bash
cp .env.test.example .env.test
# Edit .env.test with your worker URLs
```

**Run tests:**

```bash
npm run test:integration
```

**Cleanup:**

```bash
npm run test:cleanup
```

## Architecture Comparison

### Old Approach (local-test.ts)

```
┌──────────┐     ┌─────────────┐     ┌──────────────┐     ┌──────────────┐
│  Script  │────>│   Worker    │────>│  Tunnel      │────>│ Local Server │
│ (manual) │     │ (deployed)  │     │ (ngrok/etc)  │     │ (localhost)  │
└──────────┘     └─────────────┘     └──────────────┘     └──────────────┘
```

**Issues:**
- Requires port forwarding/tunneling
- Manual script execution
- No test assertions
- Hard to automate in CI/CD

### New Approach (Vitest + Callback Worker)

```
┌──────────┐     ┌─────────────┐     ┌──────────────────┐
│  Vitest  │────>│   Worker    │────>│ Callback Worker  │
│  Tests   │<────│ (deployed)  │     │  (temporary)     │
└──────────┘     └─────────────┘     └──────────────────┘
     │                                        │
     └────── Poll for results ───────────────┘
```

**Benefits:**
- No local server or tunneling needed
- Proper test framework with assertions
- Easy to run in CI/CD
- Callback worker auto-stores results in KV
- Tests poll for results with timeout

## Test Files

### Unit Tests

Located in `tests/` directory:

- [tests/utils/downloader.test.ts](tests/utils/downloader.test.ts) - Downloader utility tests
- Add more unit tests as needed

### Integration Tests

Located in `tests/integration/` directory:

- [tests/integration/media-processor.test.ts](tests/integration/media-processor.test.ts) - End-to-end tests

## Writing New Tests

### Unit Test Example

```typescript
import { describe, it, expect } from 'vitest';

describe('MyFunction', () => {
  it('should do something', () => {
    const result = myFunction(input);
    expect(result).toBe(expected);
  });
});
```

### Integration Test Example

```typescript
import { describe, it, expect } from 'vitest';
import { sendProcessRequest, waitForCallback } from './helpers';

describe('My Integration Test', () => {
  it('should process media item', async () => {
    // Send request
    const { requestId } = await sendProcessRequest({
      items: [/* ... */],
      metadata: { testType: 'my-test' },
    });

    // Wait for callback
    const callback = await waitForCallback(requestId, 90000);

    // Assert results
    expect(callback.payload.status).toBe('completed');
  }, 120000); // Test timeout
});
```

## CI/CD Integration

Example GitHub Actions workflow:

```yaml
name: Integration Tests

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - uses: actions/setup-node@v3
        with:
          node-version: '20'

      - run: npm install

      - name: Setup callback worker
        run: npm run test:setup
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}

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
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

## Migrating from local-test.ts

The old `scripts/local-test.ts` has been replaced with:

| Old | New | Notes |
|-----|-----|-------|
| Manual script execution | `npm run test:integration` | Automated test runner |
| Local HTTP server | Callback worker | Deployed to Cloudflare |
| `npx tsx scripts/local-test.ts` | `npm run test:integration` | Uses Vitest framework |
| Console logs | Test assertions | Proper test validation |
| Port 47890 | Worker URL | No port forwarding needed |

## Troubleshooting

### "Callback timeout" errors

Increase timeout in test:

```typescript
await waitForCallback(requestId, 120000); // 2 minutes
```

Or check worker logs:

```bash
npx wrangler tail media-processor-callback
```

### KV namespace not found

Re-run setup:

```bash
npm run test:cleanup
npm run test:setup
```

### Signature validation fails

Verify secret matches in `.env.test` and callback worker config.

## Best Practices

1. **Always cleanup after tests**
   ```typescript
   await cleanupCallback(requestId);
   ```

2. **Use unique metadata for each test**
   ```typescript
   metadata: { testType: 'unique-test-name' }
   ```

3. **Set appropriate timeouts**
   - Small files: 60s
   - Large files or multiple items: 120s+

4. **Run cleanup after testing**
   ```bash
   npm run test:cleanup
   ```

## See Also

- [README.integration-tests.md](README.integration-tests.md) - Detailed integration testing guide
- [Vitest Documentation](https://vitest.dev/)
- [Cloudflare Workers KV](https://developers.cloudflare.com/workers/runtime-apis/kv/)
