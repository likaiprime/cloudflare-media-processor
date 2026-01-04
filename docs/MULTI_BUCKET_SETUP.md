# Multi-Bucket Configuration Guide

Complete guide to configuring and using multiple storage buckets with the Cloudflare Media Processor.

## Table of Contents

- [Overview](#overview)
- [Storage Types](#storage-types)
- [Configuration](#configuration)
- [API Usage](#api-usage)
- [Permissions](#permissions)
- [Use Cases](#use-cases)
- [Advanced Topics](#advanced-topics)
- [Troubleshooting](#troubleshooting)

## Overview

The Cloudflare Media Processor supports flexible multi-bucket configurations, allowing you to:

- **Use buckets from different Cloudflare accounts** - Each project can access buckets from any R2 account
- **Mix storage providers** - Combine R2, AWS S3, and S3-compatible services
- **Control access granularly** - Set read-only, write-only, or read-write permissions per bucket
- **Organize content logically** - Separate public/private data, development/production, or by purpose

### Key Benefits

1. **Multi-Tenancy** - Each customer can use their own R2 bucket
2. **Cost Allocation** - Storage costs billed directly to respective accounts
3. **Security** - Isolate sensitive data in separate buckets
4. **Performance** - Geo-distribute buckets closer to users
5. **Flexibility** - Switch or add storage providers without code changes

## Storage Types

### 1. R2 via Wrangler Binding (Same Account)

**Best for:** Default bucket in your Cloudflare account

**Pros:**
- Fastest access (no network requests for credentials)
- Simplest configuration
- No additional authentication needed

**Cons:**
- Limited to same Cloudflare account
- Requires wrangler.toml configuration

**Configuration:**

Add binding to [wrangler-consumer.toml](../wrangler-consumer.toml):

```toml
[[r2_buckets]]
binding = "MY_BUCKET"
bucket_name = "my-bucket-name"
```

**Project Configuration:**

```json
{
  "bucketName": "my-bucket-name",
  "pathPrefix": "uploads/",
  "publicDomain": "https://cdn.example.com"
}
```

**Usage:**
- No credentials needed in storage_config
- System automatically uses R2 binding
- Public domain optional (for serving files via CDN)

### 2. R2 via S3 API (Any Account)

**Best for:** Cross-account R2 buckets, multi-tenant applications

**Pros:**
- Access buckets from any Cloudflare account
- Dynamic bucket configuration (no deployment needed)
- Perfect for SaaS applications

**Cons:**
- Requires R2 API credentials
- Slightly slower than bindings (negligible)

**Create R2 API Token:**

1. Go to Cloudflare Dashboard → R2
2. Click **Manage R2 API Tokens**
3. Click **Create API Token**
4. Select permissions:
   - Object Read & Write
   - Bucket List (optional)
5. Copy Access Key ID and Secret Access Key

**Project Configuration:**

```json
{
  "bucketName": "external-bucket",
  "accountId": "1234567890abcdef1234567890abcdef",
  "accessKeyId": "abc123...",
  "secretAccessKey": "xyz789...",
  "pathPrefix": "customer-uploads/",
  "publicDomain": "https://pub-abc123.r2.dev"
}
```

**R2 Endpoint Format:**
```
https://{accountId}.r2.cloudflarestorage.com/{bucketName}
```

### 3. AWS S3 or S3-Compatible Storage

**Best for:** Existing AWS infrastructure, MinIO, DigitalOcean Spaces

**Pros:**
- Works with any S3-compatible service
- Leverage existing AWS/cloud infrastructure
- Multi-cloud strategy

**Cons:**
- Egress fees (except R2)
- Requires IAM credentials
- Regional configuration

**Project Configuration:**

**AWS S3:**
```json
{
  "bucketName": "my-s3-bucket",
  "endpoint": "s3.us-west-2.amazonaws.com",
  "region": "us-west-2",
  "accessKeyId": "AKIAIOSFODNN7EXAMPLE",
  "secretAccessKey": "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  "pathPrefix": "media/"
}
```

**MinIO:**
```json
{
  "bucketName": "minio-bucket",
  "endpoint": "minio.example.com:9000",
  "region": "us-east-1",
  "accessKeyId": "minioadmin",
  "secretAccessKey": "minioadmin",
  "pathPrefix": "uploads/",
  "forcePathStyle": true
}
```

**DigitalOcean Spaces:**
```json
{
  "bucketName": "my-space",
  "endpoint": "nyc3.digitaloceanspaces.com",
  "region": "nyc3",
  "accessKeyId": "DO00ABC123...",
  "secretAccessKey": "xyz789...",
  "pathPrefix": "files/"
}
```

## Configuration

### Project-Level Storage

Each project has a default storage bucket configured in the `projects` table.

#### Create Project with Storage

```sql
INSERT INTO projects (
  id,
  name,
  api_key,
  callback_secret,
  callback_url,
  storage_config,
  processing_config,
  created_at
) VALUES (
  'proj-abc123',
  'My Application',
  'api-key-xxxxxxxxxx',
  'secret-yyyyyyyy',
  'https://myapp.com/webhooks/media',
  json('{
    "bucketName": "my-bucket",
    "pathPrefix": "uploads/",
    "publicDomain": "https://cdn.example.com"
  }'),
  json('{}'),
  datetime('now')
);
```

#### Update Storage Configuration

```sql
UPDATE projects
SET storage_config = json('{
  "bucketName": "new-bucket",
  "accountId": "account-id-here",
  "accessKeyId": "r2-access-key",
  "secretAccessKey": "r2-secret-key",
  "pathPrefix": "media/",
  "publicDomain": "https://pub-xyz.r2.dev"
}'),
updated_at = datetime('now')
WHERE id = 'proj-abc123';
```

### Additional Bucket Permissions

Grant projects access to multiple buckets using `project_bucket_permissions` table.

#### Grant Bucket Access

```sql
-- Read-write access to primary bucket
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES ('proj-abc123', 'my-bucket', 'read_write');

-- Read-only access to shared assets
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES ('proj-abc123', 'shared-assets', 'read_only');

-- Write-only access to logs
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES ('proj-abc123', 'audit-logs', 'write_only');
```

#### Permission Types

| Permission | Read | Write | Use Cases |
|------------|------|-------|-----------|
| `read_only` | ✓ | ✗ | Download files, read shared assets |
| `write_only` | ✗ | ✓ | Upload logs, write-only archives |
| `read_write` | ✓ | ✓ | Full access, primary storage |

#### Check Project Permissions

```sql
SELECT
  p.name AS project_name,
  pb.bucket_name,
  pb.permission,
  pb.created_at
FROM project_bucket_permissions pb
JOIN projects p ON pb.project_id = p.id
WHERE p.id = 'proj-abc123';
```

### Bucket Client Caching

The system caches bucket clients for performance:

```typescript
// First access: Creates and caches client
const client1 = await getBucketClient('proj-abc123', 'my-bucket', env);

// Subsequent access: Returns cached client (instant)
const client2 = await getBucketClient('proj-abc123', 'my-bucket', env);

// Different bucket: Creates new cached client
const client3 = await getBucketClient('proj-abc123', 'other-bucket', env);
```

**Cache Key:** `{projectId}:{bucketName}`

**Lifetime:** Duration of Worker execution (reset on new invocation)

#### Clear Cache (Advanced)

```typescript
import { clearBucketCache } from './storage/bucket-manager';

// Clear specific project:bucket
clearBucketCache('proj-abc123', 'my-bucket');

// Clear all buckets for a project
clearBucketCache('proj-abc123');

// Clear entire cache
clearBucketCache();
```

## API Usage

### Specifying Bucket in Requests

Each API request can specify which bucket to use via the `storage` parameter.

#### Basic Request

```json
{
  "projectId": "proj-abc123",
  "apiKey": "api-key-xxx",
  "requestId": "req-001",
  "timestamp": 1704067200,
  "storage": {
    "bucket": "my-bucket",
    "pathPrefix": "user123/"
  },
  "items": [...]
}
```

#### Path Prefix Behavior

The final object key combines `storage.pathPrefix` + `operation.config.key`:

```json
{
  "storage": {
    "bucket": "my-bucket",
    "pathPrefix": "users/456/"
  },
  "items": [{
    "operations": [{
      "type": "save",
      "config": {
        "key": "profile.jpg"
      }
    }]
  }]
}
```

**Result:** File stored at `users/456/profile.jpg` in `my-bucket`

### Using Different Buckets

#### Same Request, Different Buckets

To use different buckets in a single workflow, submit separate requests:

```javascript
// Step 1: Upload original to private bucket
await fetch(apiUrl, {
  method: 'POST',
  body: JSON.stringify({
    storage: { bucket: 'private-storage' },
    items: [{
      operations: [{
        type: 'save',
        config: { key: 'originals/photo.jpg' }
      }]
    }]
  })
});

// Step 2: Process and save to public CDN bucket
await fetch(apiUrl, {
  method: 'POST',
  body: JSON.stringify({
    storage: { bucket: 'cdn-public' },
    items: [{
      sourceUrl: 'https://private-storage.r2.dev/originals/photo.jpg',
      operations: [{
        type: 'compress',
        config: {
          key: 'images/photo.avif',
          public: true
        }
      }]
    }]
  })
});
```

#### Multiple Buckets for Different Content

```javascript
const requests = [
  // User uploads → private bucket
  {
    storage: { bucket: 'user-private', pathPrefix: 'user-123/' },
    items: [{ type: 'image', operations: [{ type: 'save', ... }] }]
  },

  // Processed images → public CDN
  {
    storage: { bucket: 'cdn-public', pathPrefix: 'optimized/' },
    items: [{ type: 'image', operations: [{ type: 'compress', ... }] }]
  },

  // Thumbnails → thumbnail bucket
  {
    storage: { bucket: 'thumbnails', pathPrefix: 'thumbs/' },
    items: [{ type: 'video', operations: [{ type: 'extract_video_thumbnail', ... }] }]
  }
];

// Send requests in parallel
await Promise.all(requests.map(req =>
  fetch(apiUrl, { method: 'POST', body: JSON.stringify(req) })
));
```

## Permissions

### Permission Validation Flow

When processing a request:

1. **Extract bucket name** from `request.storage.bucket`
2. **Check default bucket**: Is it the project's `storage_config.bucketName`?
3. **Check permissions table**: Query `project_bucket_permissions`
4. **Validate operation type**:
   - Write operations require `write_only` or `read_write`
   - Read operations require `read_only` or `read_write`
5. **Load bucket configuration** from project settings
6. **Create bucket client** (or retrieve from cache)
7. **Execute operation**

### Example Permission Scenarios

#### Scenario 1: Default Bucket (Implicit Permission)

```sql
-- Project configuration
projects.storage_config = '{"bucketName": "my-bucket"}'

-- No entry needed in project_bucket_permissions
-- Project automatically has full access to "my-bucket"
```

#### Scenario 2: Additional Read-Only Bucket

```sql
-- Grant read access to shared bucket
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES ('proj-abc123', 'shared-assets', 'read_only');
```

**Allowed:**
- Download files from `shared-assets`
- Reference files as sourceUrl

**Blocked:**
- Upload/save operations to `shared-assets`
- Delete operations

#### Scenario 3: Write-Only Logs Bucket

```sql
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES ('proj-abc123', 'audit-logs', 'write_only');
```

**Allowed:**
- Upload/save files to `audit-logs`

**Blocked:**
- Download files from `audit-logs`
- List objects

#### Scenario 4: Full Access to Multiple Buckets

```sql
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES
  ('proj-abc123', 'bucket-1', 'read_write'),
  ('proj-abc123', 'bucket-2', 'read_write'),
  ('proj-abc123', 'bucket-3', 'read_write');
```

### Security Best Practices

#### 1. Principle of Least Privilege

```sql
-- ✗ Bad: Granting read_write to everything
INSERT INTO project_bucket_permissions VALUES ('proj-123', 'logs', 'read_write');

-- ✓ Good: Write-only for logs
INSERT INTO project_bucket_permissions VALUES ('proj-123', 'logs', 'write_only');
```

#### 2. Separate Buckets by Purpose

```
my-app-private/        ← User uploads (private)
my-app-public/         ← Processed images (public CDN)
my-app-backups/        ← Backups (read-only for most)
my-app-temp/           ← Temporary processing (TTL policy)
```

#### 3. Use Path Prefixes for Isolation

```json
{
  "storage": {
    "bucket": "multi-tenant-bucket",
    "pathPrefix": "customer-456/"
  }
}
```

**Result:** Files stored in isolated customer directory.

#### 4. Store Credentials Securely

```bash
# Use Wrangler secrets for sensitive credentials
wrangler secret put S3_ACCESS_KEY
wrangler secret put S3_SECRET_KEY

# Reference in code
const s3Config = {
  accessKeyId: env.S3_ACCESS_KEY,
  secretAccessKey: env.S3_SECRET_KEY
};
```

**Never:**
- Commit credentials to git
- Hardcode in source files
- Expose in client-side code

## Use Cases

### Use Case 1: Multi-Tenant SaaS

Allow each customer to use their own R2 bucket.

**Project Configuration (Customer A):**
```json
{
  "bucketName": "customer-a-media",
  "accountId": "customer-a-account-id",
  "accessKeyId": "customer-a-key",
  "secretAccessKey": "customer-a-secret"
}
```

**Project Configuration (Customer B):**
```json
{
  "bucketName": "customer-b-media",
  "accountId": "customer-b-account-id",
  "accessKeyId": "customer-b-key",
  "secretAccessKey": "customer-b-secret"
}
```

**Benefits:**
- Each customer owns their data
- Storage costs billed to customers directly
- Complete data isolation
- Easy customer offboarding (just remove project)

### Use Case 2: Public/Private Content Separation

Separate publicly accessible CDN content from private user uploads.

**Setup:**

```sql
-- Project with default private bucket
UPDATE projects
SET storage_config = json('{
  "bucketName": "private-uploads"
}')
WHERE id = 'proj-abc123';

-- Grant access to public CDN bucket
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES ('proj-abc123', 'cdn-public', 'read_write');
```

**Workflow:**

```javascript
// 1. Upload original to private bucket
POST /process
{
  "storage": { "bucket": "private-uploads" },
  "items": [{
    "operations": [{
      "type": "save",
      "config": { "key": "originals/photo.jpg", "public": false }
    }]
  }]
}

// 2. Process and save optimized version to public CDN
POST /process
{
  "storage": { "bucket": "cdn-public" },
  "items": [{
    "sourceUrl": "https://private-uploads.r2.dev/originals/photo.jpg",
    "operations": [{
      "type": "compress",
      "config": {
        "key": "images/photo-optimized.avif",
        "public": true,
        "quality": 40
      }
    }]
  }]
}
```

### Use Case 3: Development/Staging/Production

Use different buckets for different environments.

**Configuration:**

```javascript
const STORAGE_CONFIGS = {
  development: {
    bucket: "media-dev",
    pathPrefix: "dev/"
  },
  staging: {
    bucket: "media-staging",
    pathPrefix: "staging/"
  },
  production: {
    bucket: "media-prod",
    pathPrefix: "prod/"
  }
};

// Select based on environment
const storage = STORAGE_CONFIGS[process.env.NODE_ENV];
```

### Use Case 4: Backup and Archive

Automatically backup processed files to archive bucket.

```javascript
// Process and save to primary bucket
{
  "storage": { "bucket": "primary-storage" },
  "items": [{
    "operations": [
      {
        "type": "compress",
        "config": { "key": "images/photo.avif" }
      }
    ]
  }]
}

// After callback, send backup request
{
  "storage": { "bucket": "backups" },
  "items": [{
    "sourceUrl": "https://primary-storage.r2.dev/images/photo.avif",
    "operations": [{
      "type": "save",
      "config": { "key": "2024/01/photo.avif" }
    }]
  }]
}
```

### Use Case 5: Geo-Distributed Storage

Store media closer to users by region.

```javascript
const REGIONAL_BUCKETS = {
  'us': 'media-us-west',
  'eu': 'media-eu-central',
  'asia': 'media-asia-pacific'
};

function getBucketForUser(userRegion) {
  return REGIONAL_BUCKETS[userRegion] || 'media-us-west';
}

// API request
{
  "storage": {
    "bucket": getBucketForUser(user.region),
    "pathPrefix": `users/${user.id}/`
  }
}
```

## Advanced Topics

### Dynamic Bucket Configuration

Store bucket configurations in KV for dynamic updates:

```typescript
// Store bucket config in KV
await env.BUCKET_CONFIGS.put(
  `bucket:${bucketName}`,
  JSON.stringify({
    accountId: "xxx",
    accessKeyId: "yyy",
    secretAccessKey: "zzz"
  })
);

// Retrieve in storage manager
const configJson = await env.BUCKET_CONFIGS.get(`bucket:${bucketName}`);
const config = JSON.parse(configJson);
```

### Bucket Health Monitoring

Check bucket availability:

```typescript
async function checkBucketHealth(bucketClient, bucketName) {
  try {
    // Try to list objects (with limit 1)
    await bucketClient.listObjects({ prefix: '', maxKeys: 1 });
    return { healthy: true, bucket: bucketName };
  } catch (error) {
    return { healthy: false, bucket: bucketName, error: error.message };
  }
}
```

### Cross-Bucket Copy Operations

Copy files between buckets:

```javascript
// Download from source bucket
{
  "storage": { "bucket": "source-bucket" },
  "items": [{
    "sourceUrl": "https://source.com/file.jpg",
    "operations": [{
      "type": "save",
      "config": { "key": "temp/file.jpg" }
    }]
  }]
}

// After callback, copy to destination
{
  "storage": { "bucket": "destination-bucket" },
  "items": [{
    "sourceUrl": "https://source-bucket.r2.dev/temp/file.jpg",
    "operations": [{
      "type": "save",
      "config": { "key": "final/file.jpg" }
    }]
  }]
}
```

### Bucket Migration

Migrate from old bucket to new bucket:

```sql
-- Step 1: Grant access to new bucket
INSERT INTO project_bucket_permissions (project_id, bucket_name, permission)
VALUES ('proj-abc123', 'new-bucket', 'read_write');

-- Step 2: Update default storage (gradually)
UPDATE projects
SET storage_config = json('{
  "bucketName": "new-bucket",
  "pathPrefix": "uploads/"
}')
WHERE id = 'proj-abc123';

-- Step 3: After migration complete, revoke old bucket
DELETE FROM project_bucket_permissions
WHERE project_id = 'proj-abc123' AND bucket_name = 'old-bucket';
```

## Troubleshooting

### Error: "Bucket not found or not configured"

**Cause:** Bucket doesn't exist or no configuration available.

**Solutions:**

1. **Verify bucket exists:**
   ```bash
   wrangler r2 bucket list
   # or for AWS
   aws s3 ls
   ```

2. **Check project permissions:**
   ```sql
   SELECT * FROM project_bucket_permissions
   WHERE project_id = 'proj-abc123' AND bucket_name = 'my-bucket';
   ```

3. **Verify storage_config:**
   ```sql
   SELECT storage_config FROM projects WHERE id = 'proj-abc123';
   ```

### Error: "Project does not have write permission"

**Cause:** Operation requires write access but project only has read-only.

**Solution:**

```sql
-- Check current permission
SELECT permission FROM project_bucket_permissions
WHERE project_id = 'proj-abc123' AND bucket_name = 'my-bucket';

-- Update to read_write
UPDATE project_bucket_permissions
SET permission = 'read_write'
WHERE project_id = 'proj-abc123' AND bucket_name = 'my-bucket';
```

### Error: "R2 binding 'BUCKET_NAME' not found"

**Cause:** Binding not configured in wrangler-consumer.toml.

**Solution:**

1. Add binding to [wrangler-consumer.toml](../wrangler-consumer.toml):
   ```toml
   [[r2_buckets]]
   binding = "BUCKET_NAME"
   bucket_name = "actual-bucket-name"
   ```

2. Redeploy consumer:
   ```bash
   npm run deploy:consumer
   ```

### Error: "Access Denied" (S3/R2 API)

**Causes:**
- Invalid credentials
- Insufficient IAM permissions
- Incorrect endpoint/region

**Solutions:**

1. **Verify credentials:**
   ```bash
   # Test R2 credentials
   curl https://{accountId}.r2.cloudflarestorage.com/{bucket} \
     -H "Authorization: AWS4-HMAC-SHA256 ..."

   # Test AWS credentials
   aws s3 ls s3://bucket-name --profile your-profile
   ```

2. **Check IAM policy:**
   ```json
   {
     "Effect": "Allow",
     "Action": [
       "s3:GetObject",
       "s3:PutObject",
       "s3:DeleteObject",
       "s3:ListBucket"
     ],
     "Resource": [
       "arn:aws:s3:::bucket-name",
       "arn:aws:s3:::bucket-name/*"
     ]
   }
   ```

3. **Verify endpoint and region:**
   ```javascript
   // R2
   endpoint: `https://${accountId}.r2.cloudflarestorage.com`

   // AWS S3
   endpoint: `s3.${region}.amazonaws.com`
   ```

### Performance Issues

**Symptoms:** Slow uploads/downloads

**Solutions:**

1. **Use R2 bindings when possible** (fastest for same account)

2. **Enable bucket client caching** (already enabled by default)

3. **Check network latency:**
   ```bash
   # Test R2 endpoint
   curl -w "@curl-format.txt" https://{accountId}.r2.cloudflarestorage.com
   ```

4. **Use regional buckets** for geo-distributed users

5. **Optimize file sizes** before upload

### Debugging Multi-Bucket Issues

Enable detailed logging:

```typescript
console.log('Storage request:', {
  projectId: request.projectId,
  bucket: request.storage.bucket,
  operation: operation.type
});

const client = await getBucketClient(
  request.projectId,
  request.storage.bucket,
  env
);

console.log('Bucket client created:', {
  type: client.type,  // 'r2_binding' | 'r2_s3api' | 's3'
  bucket: request.storage.bucket
});
```

View logs:
```bash
wrangler tail --config wrangler-consumer.toml
```

## Summary

Multi-bucket support enables:
- **Flexible architecture** - Mix storage providers and accounts
- **Security** - Fine-grained access control
- **Scalability** - Distribute load across buckets
- **Cost optimization** - Let customers use their own storage

Key configuration points:
1. **Project storage_config** - Default bucket with credentials
2. **project_bucket_permissions** - Additional bucket access
3. **API requests** - Specify bucket per request

For more information:
- [API Documentation](API.md)
- [Deployment Guide](DEPLOYMENT.md)
- [Storage Manager Source](../src/storage/storage-manager.ts)
