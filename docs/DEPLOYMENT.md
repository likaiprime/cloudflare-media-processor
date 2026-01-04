# Deployment Guide

Complete guide to deploying the Cloudflare Media Processor to production.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Initial Setup](#initial-setup)
- [Infrastructure Deployment](#infrastructure-deployment)
- [Application Deployment](#application-deployment)
- [Post-Deployment](#post-deployment)
- [Troubleshooting](#troubleshooting)
- [Maintenance](#maintenance)

## Prerequisites

### Required Accounts and Subscriptions

1. **Cloudflare Account**
   - Sign up at https://dash.cloudflare.com/sign-up
   - Verify email address

2. **Workers Paid Plan**
   - Cost: $5/month
   - Required for:
     - Queues
     - Durable Objects
     - Increased CPU time (30s vs 10ms)
     - Higher request limits
   - Subscribe at: Cloudflare Dashboard → Workers & Pages → Plans

3. **Node.js and Package Manager**
   - Node.js 18+ installed
   - npm or pnpm package manager

### Install Wrangler CLI

Wrangler is Cloudflare's CLI tool for managing Workers.

```bash
# Install globally
npm install -g wrangler

# Or use with npx (no global install needed)
npx wrangler --version
```

Verify installation:

```bash
wrangler --version
# Should output: wrangler 3.x.x or higher
```

## Initial Setup

### 1. Clone and Install Dependencies

```bash
# Clone the repository
git clone https://github.com/your-repo/cloudflare-media-processor.git
cd cloudflare-media-processor

# Install dependencies
npm install
```

### 2. Authenticate with Cloudflare

```bash
wrangler login
```

This will:
- Open your browser
- Ask you to authorize Wrangler
- Save credentials to `~/.wrangler/config/`

Verify authentication:

```bash
wrangler whoami
```

## Infrastructure Deployment

### Step 1: Create D1 Database

D1 is Cloudflare's distributed SQL database.

```bash
# Create database
wrangler d1 create media-processor-db
```

**Expected Output:**
```
✅ Successfully created DB 'media-processor-db'

[[d1_databases]]
binding = "DB"
database_name = "media-processor-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

**Action Required:** Copy the `database_id` value.

Update in **three** wrangler config files:
- [wrangler.toml](../wrangler.toml)
- [wrangler-consumer.toml](../wrangler-consumer.toml)

Replace this section:
```toml
[[d1_databases]]
binding = "DB"
database_name = "media-processor-db"
database_id = "YOUR_DATABASE_ID_HERE"  # ← Replace this
```

### Step 2: Create KV Namespaces

KV (Key-Value) stores are used for caching and task status.

```bash
# Create production KV namespaces
wrangler kv namespace create TASK_STATUS
wrangler kv namespace create REQUEST_CACHE

# Create preview KV namespaces (for local development)
wrangler kv namespace create TASK_STATUS --preview
wrangler kv namespace create REQUEST_CACHE --preview
```

**Expected Output (for each command):**
```
✅ Created namespace with ID "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"

Add the following to your configuration file:
[[kv_namespaces]]
binding = "TASK_STATUS"
id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

**Action Required:** Update wrangler config files with the namespace IDs.

In [wrangler.toml](../wrangler.toml) and [wrangler-consumer.toml](../wrangler-consumer.toml):

```toml
[[kv_namespaces]]
binding = "TASK_STATUS"
id = "PRODUCTION_TASK_STATUS_ID"      # ← Replace
preview_id = "PREVIEW_TASK_STATUS_ID"  # ← Replace

[[kv_namespaces]]
binding = "REQUEST_CACHE"
id = "PRODUCTION_REQUEST_CACHE_ID"      # ← Replace
preview_id = "PREVIEW_REQUEST_CACHE_ID" # ← Replace
```

### Step 3: Create Queues

Queues handle asynchronous media processing tasks.

```bash
# Create main processing queue
wrangler queues create media-processing

# Create dead letter queue (for failed tasks)
wrangler queues create media-processing-dlq
```

**Note:** Queue names are already configured in wrangler.toml files. No changes needed unless you use different names.

### Step 4: Create R2 Bucket

R2 is Cloudflare's S3-compatible object storage.

```bash
# Create your primary storage bucket
wrangler r2 bucket create media-storage
```

**Expected Output:**
```
✅ Created bucket 'media-storage' with default storage class set to Standard.
```

#### Optional: Enable Public Access

To serve files directly via CDN:

1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com) → R2
2. Click on `media-storage` bucket
3. Navigate to Settings → Public Access
4. Click **Allow Access**
5. Copy the public URL (e.g., `https://pub-xxxxxxxxxxxxx.r2.dev`)

**Action Required:** If using public access, update the public domain in wrangler configs:

```toml
[vars]
R2_PUBLIC_DOMAIN = "https://pub-xxxxxxxxxxxxx.r2.dev"
```

### Step 5: Apply Database Schema

Initialize the D1 database with required tables.

```bash
# Apply schema to remote (production) database
wrangler d1 execute media-processor-db --remote --file=./scripts/schema.sql

# Also apply to local database (for development)
wrangler d1 execute media-processor-db --local --file=./scripts/schema.sql
```

**Expected Output:**
```
🌀 Executing on remote database media-processor-db:
🌀 To execute on your local development database, pass the --local flag.
🚣 Executed 12 commands in 0.543ms
```

Verify tables were created:

```bash
wrangler d1 execute media-processor-db --remote --command "SELECT name FROM sqlite_master WHERE type='table';"
```

**Expected Output:**
```
┌─────────────────────────────┐
│ name                        │
├─────────────────────────────┤
│ projects                    │
│ project_bucket_permissions  │
│ audit_logs                  │
│ usage_stats                 │
└─────────────────────────────┘
```

## Application Deployment

### Step 6: Build and Deploy Workers

The system consists of two main Workers:

1. **Gateway Worker** - API endpoint, request validation, task queuing
2. **Consumer Worker** - Queue processor, media operations

#### Deploy All Workers

```bash
# Build TypeScript
npm run build

# Deploy all workers
npm run deploy:all
```

This runs:
- `wrangler deploy` (Gateway Worker)
- `wrangler deploy -c wrangler-consumer.toml` (Consumer Worker)

**Expected Output:**
```
Uploaded cloudflare-media-processor (x.xx sec)
Published cloudflare-media-processor (x.xx sec)
  https://media-processor-gateway.<YOUR-SUBDOMAIN>.workers.dev
Current Deployment ID: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx

Uploaded media-queue-consumer (x.xx sec)
Published media-queue-consumer (x.xx sec)
  https://media-queue-consumer.<YOUR-SUBDOMAIN>.workers.dev
Current Deployment ID: yyyyyyyy-yyyy-yyyy-yyyy-yyyyyyyyyyyy
```

**Important:** Save the Gateway Worker URL. This is your API endpoint.

#### Deploy Individual Workers

```bash
# Deploy only Gateway Worker
npm run deploy

# Deploy only Consumer Worker
npm run deploy:consumer
```

### Step 7: Create Your First Project

Projects are the primary way to manage API access and storage configuration.

#### Option A: Using the CLI Tool

```bash
npm run cli create-project "My Application" media-storage
```

**Example Output:**
```
=================================================================
🎉 New Project Created Successfully!
=================================================================

Project Details:
  Project ID:       proj_a1b2c3d4e5f6
  Name:             My Application
  Storage Bucket:   media-storage

API Credentials:
  API Key:          api_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
  Callback Secret:  secret_yyyyyyyyyyyyyyyyyyyyyyyyyyyy

⚠️  IMPORTANT: Save these credentials securely!
   They cannot be retrieved later.
=================================================================

Next Steps:
1. Copy the SQL commands below
2. Run them to insert the project into your D1 database:

   wrangler d1 execute media-processor-db --remote --command "
   INSERT INTO projects (id, name, api_key, callback_secret, storage_config, processing_config)
   VALUES (
     'proj_a1b2c3d4e5f6',
     'My Application',
     'api_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
     'secret_yyyyyyyyyyyyyyyyyyyyyyyyyyyy',
     '{\"bucketName\":\"media-storage\",\"pathPrefix\":\"\"}',
     '{}'
   );

   INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
   VALUES ('proj_a1b2c3d4e5f6', 'media-storage', 'read_write');
   "

3. Test your setup with the integration tests
=================================================================
```

#### Option B: Manual SQL Insertion

```bash
# Run this command directly
wrangler d1 execute media-processor-db --remote --command "
INSERT INTO projects (
  id,
  name,
  api_key,
  callback_secret,
  callback_url,
  storage_config,
  processing_config
) VALUES (
  'proj-abc123',
  'My Application',
  'api-key-xxxxxxxxxx',
  'callback-secret-yyyyyyyy',
  'https://myapp.com/webhooks/media',
  '{\"bucketName\":\"media-storage\",\"pathPrefix\":\"uploads/\"}',
  '{}'
);
"
```

**Storage Configuration Options:**

**Local R2 (same account):**
```json
{
  "bucketName": "media-storage",
  "pathPrefix": "uploads/",
  "publicDomain": "https://pub-xxxxx.r2.dev"
}
```

**External R2 (different account):**
```json
{
  "bucketName": "external-bucket",
  "accountId": "account-id-here",
  "accessKeyId": "r2-access-key",
  "secretAccessKey": "r2-secret-key",
  "pathPrefix": "uploads/"
}
```

**S3-Compatible Storage:**
```json
{
  "bucketName": "s3-bucket-name",
  "endpoint": "s3.us-west-2.amazonaws.com",
  "region": "us-west-2",
  "accessKeyId": "aws-access-key",
  "secretAccessKey": "aws-secret-key",
  "pathPrefix": "media/"
}
```

### Step 8: Configure Bucket Permissions

Grant project access to additional buckets if needed:

```bash
wrangler d1 execute media-processor-db --remote --command "
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES
  ('proj-abc123', 'media-storage', 'read_write'),
  ('proj-abc123', 'backup-bucket', 'write_only');
"
```

**Permission Types:**
- `read_write` - Full access
- `read_only` - Download only
- `write_only` - Upload only

## Post-Deployment

### Step 9: Test the Deployment

#### Run Integration Tests

```bash
# Set environment variables
export WORKER_URL="https://media-processor-gateway.<YOUR-SUBDOMAIN>.workers.dev"
export TEST_PROJECT_ID="proj-abc123"
export TEST_API_KEY="api-key-xxxxxxxxxx"
export TEST_CALLBACK_SECRET="callback-secret-yyyyyyyy"

# Run tests
npm run test:integration
```

**Expected Output:**
```
✓ Authentication - Valid request (245ms)
✓ Image - Save operation (1340ms)
✓ Image - Compress to AVIF (2156ms)
✓ Image - Resize operation (1876ms)
✓ Video - Extract thumbnail (3421ms)
✓ Audio - Extract metadata (891ms)

Test Files:
  6 passed
Tests:
  6 passed
```

#### Manual API Test

```bash
# Create a test request
curl -X POST https://media-processor-gateway.<YOUR-SUBDOMAIN>.workers.dev/process \
  -H "Content-Type: application/json" \
  -H "X-Project-ID: proj-abc123" \
  -H "X-API-Key: api-key-xxxxxxxxxx" \
  -H "X-Timestamp: $(date +%s)" \
  -H "X-Signature: <computed-signature>" \
  -d '{
    "projectId": "proj-abc123",
    "apiKey": "api-key-xxxxxxxxxx",
    "requestId": "test-request-1",
    "timestamp": '$(date +%s)',
    "storage": {
      "bucket": "media-storage",
      "pathPrefix": "test/"
    },
    "items": [
      {
        "id": "test-img-1",
        "sourceUrl": "https://picsum.photos/800/600",
        "type": "image",
        "operations": [
          {
            "type": "save",
            "config": {
              "key": "test.jpg",
              "code": "original",
              "public": true
            }
          }
        ]
      }
    ]
  }'
```

### Step 10: Monitor Worker Logs

View real-time logs during development:

```bash
# Gateway Worker logs
wrangler tail

# Consumer Worker logs (in another terminal)
wrangler tail --config wrangler-consumer.toml
```

**Filter logs:**

```bash
# Show only errors
wrangler tail --status error

# Search for specific text
wrangler tail --search "Failed to process"
```

### Step 11: Set Up Monitoring

#### Cloudflare Dashboard

1. Go to Cloudflare Dashboard → Workers & Pages
2. Select your worker
3. Navigate to **Metrics** tab
4. View:
   - Requests per second
   - Error rate
   - CPU time
   - Duration

#### Set Up Alerts (Optional)

1. Dashboard → Notifications
2. Create notification for:
   - Worker error rate > 5%
   - Queue depth > 1000 messages
   - D1 query errors

#### Usage Analytics

Query usage statistics:

```bash
wrangler d1 execute media-processor-db --remote --command "
SELECT
  date,
  project_id,
  SUM(request_count) as total_requests,
  SUM(items_processed) as total_items
FROM usage_stats
WHERE date >= DATE('now', '-7 days')
GROUP BY date, project_id
ORDER BY date DESC;
"
```

### Step 12: Configure Custom Domain (Optional)

Make your API accessible via a custom domain:

1. Dashboard → Workers & Pages → Your Worker
2. Click **Triggers** tab
3. Click **Add Custom Domain**
4. Enter domain: `api.yourdomain.com`
5. Cloudflare will automatically:
   - Create DNS records
   - Provision SSL certificate
   - Route traffic to your worker

Your API will be available at: `https://api.yourdomain.com/process`

## Troubleshooting

### Issue: "Queue not found"

**Cause:** Queue doesn't exist or wrong name in config.

**Solution:**

```bash
# List existing queues
wrangler queues list

# Create missing queue
wrangler queues create media-processing
wrangler queues create media-processing-dlq

# Verify queue names in wrangler configs match
```

### Issue: "Database not found"

**Cause:** Database ID mismatch or database doesn't exist.

**Solution:**

```bash
# List databases
wrangler d1 list

# Check database_id in wrangler.toml matches
# If wrong, update database_id in config files

# Verify database exists
wrangler d1 execute media-processor-db --remote --command "SELECT 1;"
```

### Issue: "KV Namespace not found"

**Cause:** Namespace ID mismatch.

**Solution:**

```bash
# List KV namespaces
wrangler kv namespace list

# Compare IDs with wrangler.toml
# Update config if different
```

### Issue: "R2 bucket not found"

**Cause:** Bucket doesn't exist or wrong binding.

**Solution:**

```bash
# List R2 buckets
wrangler r2 bucket list

# Create bucket if missing
wrangler r2 bucket create media-storage

# Check [[r2_buckets]] in wrangler-consumer.toml
# Ensure bucket_name matches actual bucket
```

### Issue: "Worker deployment fails"

**Cause:** Syntax errors or configuration issues.

**Solution:**

```bash
# Build locally first
npm run build

# Check for TypeScript errors
npx tsc --noEmit

# Deploy with verbose output
wrangler deploy --verbose

# Check wrangler.toml syntax
wrangler deploy --dry-run
```

### Issue: "Authentication errors in production"

**Cause:** Signature mismatch or incorrect credentials.

**Solution:**

```bash
# Verify project exists
wrangler d1 execute media-processor-db --remote --command "
SELECT id, name, api_key FROM projects WHERE id = 'proj-abc123';
"

# Check timestamp is current
date +%s

# Verify signature generation matches server logic
# See docs/API.md for signature algorithm
```

### Issue: "Processing timeouts"

**Cause:** Large files or complex operations.

**Solution:**

1. Check Worker metrics for CPU time usage
2. Optimize operations:
   - Reduce image quality for faster processing
   - Use smaller video thumbnail timestamps
   - Batch fewer items per request

3. Increase queue consumer timeout (if needed):
   ```toml
   # wrangler-consumer.toml
   [[queues.consumers]]
   max_batch_timeout = 60  # Increase from 30
   ```

### Issue: "Callback not received"

**Cause:** Callback URL unreachable or signature verification fails.

**Solution:**

1. Check callback URL is publicly accessible:
   ```bash
   curl -X POST https://your-callback-url.com/webhook \
     -H "Content-Type: application/json" \
     -d '{"test": true}'
   ```

2. Verify callback signature verification logic

3. Check audit logs:
   ```bash
   wrangler d1 execute media-processor-db --remote --command "
   SELECT * FROM audit_logs
   WHERE action LIKE '%callback%'
   ORDER BY timestamp DESC
   LIMIT 10;
   "
   ```

## Maintenance

### Updating Workers

```bash
# Pull latest changes
git pull origin main

# Install dependencies
npm install

# Build
npm run build

# Deploy updates
npm run deploy:all
```

### Database Migrations

When schema changes:

```bash
# Create new migration file
# scripts/migrations/002_add_new_column.sql

# Apply migration
wrangler d1 execute media-processor-db --remote --file=./scripts/migrations/002_add_new_column.sql
```

### Backup Database

```bash
# Export all data
wrangler d1 export media-processor-db --remote --output=backup-$(date +%Y%m%d).sql
```

### Clean Up Old Data

```bash
# Remove old audit logs (> 90 days)
wrangler d1 execute media-processor-db --remote --command "
DELETE FROM audit_logs
WHERE timestamp < datetime('now', '-90 days');
"

# Remove old usage stats (> 1 year)
wrangler d1 execute media-processor-db --remote --command "
DELETE FROM usage_stats
WHERE date < DATE('now', '-1 year');
"
```

### Monitor Costs

View billing:
1. Cloudflare Dashboard → Billing
2. Check costs for:
   - Workers requests
   - D1 storage and operations
   - R2 storage
   - Queue messages

**Typical Monthly Costs:**
- Workers Paid Plan: $5
- D1: Free tier (up to 5GB + 5M reads/day)
- R2: $0.015/GB storage + $0 egress
- **Total: ~$5-10/month** for moderate usage

### Rotate API Keys

```bash
# Generate new API key
NEW_API_KEY=$(openssl rand -hex 32)

# Update in database
wrangler d1 execute media-processor-db --remote --command "
UPDATE projects
SET api_key = '$NEW_API_KEY',
    updated_at = CURRENT_TIMESTAMP
WHERE id = 'proj-abc123';
"

# Notify your users to update their API keys
```

### Scale Considerations

As your usage grows:

1. **Increase Queue Batch Size:**
   ```toml
   [[queues.consumers]]
   max_batch_size = 50  # Process more items per batch
   ```

2. **Use Multiple Buckets:**
   - Separate public/private content
   - Geo-distribute buckets
   - See [MULTI_BUCKET_SETUP.md](MULTI_BUCKET_SETUP.md)

3. **Enable Caching:**
   - Cache processed images in CDN
   - Use Cache API for frequent requests

4. **Monitor Performance:**
   - Set up alerts for high error rates
   - Track p95/p99 latencies
   - Monitor queue depth

## Next Steps

- **Read the API Documentation**: [API.md](API.md)
- **Configure Multiple Buckets**: [MULTI_BUCKET_SETUP.md](MULTI_BUCKET_SETUP.md)
- **Set up monitoring and alerts**
- **Implement your callback handler**
- **Test with production media files**
- **Configure CI/CD for automated deployments**

## Resources

- [Cloudflare Workers Documentation](https://developers.cloudflare.com/workers/)
- [Wrangler CLI Documentation](https://developers.cloudflare.com/workers/wrangler/)
- [D1 Database Guide](https://developers.cloudflare.com/d1/)
- [R2 Storage Documentation](https://developers.cloudflare.com/r2/)
- [Queues Documentation](https://developers.cloudflare.com/queues/)
- [Container Documentation](https://developers.cloudflare.com/workers/runtime-apis/containers/)
