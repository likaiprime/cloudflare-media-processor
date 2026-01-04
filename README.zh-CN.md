# Cloudflare 媒体处理器

基于 Cloudflare Workers 构建的通用媒体处理服务，支持灵活的存储集成。

提供 API 接口，用于把 AI 生成的文件从提供商给的URL或BASE64字符串上传到对象存储，同时进行图片分辨率缩小和图片格式压缩版本的生成和保存、视频的封面的提取。

合并处理且能够区分有相关关系的多个对象同时报告处理结果（如一个生成任务产生的多个音频、视频、多格式 3D文件，如 Meshy 返回的多个 3d格式， SUNO做多轨分离的、vidu 等生成视频附带封面的），获取图片、音频、视频的文件大小、时长、分辨率等基本信息，用于给 video 提供 poster 图片、在网页向用户提供图片的压缩版本（不通过 NextJs 的 Image 优化或 CF Image 服务）、向用户展示媒体信息。

## 功能特性

- ✅ **多租户架构** - 支持多个项目，每个项目拥有独立的存储和权限
- ✅ **多账户存储** - 每个项目可以使用自己的 R2/S3 存储桶（甚至来自不同的 Cloudflare 账户）
- ✅ **灵活的批量 API** - 单个请求可处理多个不同类型的媒体文件
- ✅ **自定义操作** - 每个文件支持链式多个操作（保存、压缩、调整大小、提取元数据）
- ✅ **安全认证** - 请求和回调使用双向 HMAC-SHA256 签名验证
- ✅ **异步处理** - 基于队列的架构高效处理长时间运行的任务
- ✅ **零流量费用** - 支持 Cloudflare R2 或任何 S3 兼容存储
- ✅ **容器化处理** - 使用 Cloudflare Container 运行 FFmpeg 进行高性能媒体处理

## 存储灵活性

每个项目可以配置自己的存储：

### 方案 1：本地 R2（同一 Cloudflare 账户）
使用 Wrangler 绑定 - 最快最简单。

### 方案 2：外部 R2（不同 Cloudflare 账户）
使用 S3 兼容 API 和访问凭证 - 适合多租户 SaaS 应用。

### 方案 3：S3 兼容存储
支持 AWS S3、MinIO 或任何 S3 兼容服务。

**示例**：您的 SaaS 可以让每个客户使用自己的 Cloudflare R2 账户，或者您可以提供集中式存储。

## 架构

```
┌─────────────┐
│   客户端    │
│   应用程序   │
└──────┬──────┘
       │ POST /process
       │ (签名请求)
       ▼
┌─────────────────┐
│  API 网关       │  ← 验证认证，任务入队
│     Worker      │
└────────┬────────┘
         │ 队列任务
         ▼
┌─────────────────┐        ┌──────────────┐
│ 队列消费者      │───────▶│ R2/S3 存储   │  ← 每个项目独立的存储桶
│     Worker      │        │ (多账户支持)  │
└────────┬────────┘        └──────────────┘
         │ FFmpeg 容器
         ▼
┌─────────────────┐
│    视频/音频    │
│      处理       │
└─────────────────┘
         │
         │ 回调（签名）
         ▼
┌─────────────┐
│   客户端    │
│   回调接口   │
└─────────────┘
```

## 快速开始

### 1. 前置要求

```bash
npm install -g wrangler
wrangler login
```

### 2. 克隆和安装

```bash
git clone <repository-url>
cd cloudflare-media-processor
npm install
```

### 3. 部署基础设施

```bash
# 创建 D1 数据库
npx wrangler d1 create media-processor-db

# 创建 KV 命名空间
npx wrangler kv namespace create TASK_STATUS
npx wrangler kv namespace create REQUEST_CACHE

# 创建队列
npx wrangler queues create media-processing
npx wrangler queues create media-processing-dlq

# 更新 wrangler.toml 和 wrangler-consumer.toml 中的 ID
# 然后应用数据库架构
npx wrangler d1 execute media-processor-db --remote --file=./scripts/schema.sql
```

### 4. 部署 Workers

```bash
# 部署网关 Worker
npx wrangler deploy

# 部署消费者 Worker
npx wrangler deploy --config wrangler-consumer.toml
```

### 5. 创建您的第一个项目

使用 D1 控制台或创建项目管理脚本：

```sql
INSERT INTO projects (
  id, name, api_key, api_secret,
  callback_url, callback_secret,
  storage_type, storage_config
) VALUES (
  'proj-123',
  'My App',
  'api-key-xxx',
  'api-secret-xxx',
  'https://myapp.com/webhook',
  'callback-secret-xxx',
  'r2',
  '{"bucketName":"my-bucket","pathPrefix":"uploads/","publicDomain":"cdn.example.com"}'
);
```

## 项目存储配置

### 本地 R2 配置（同一账户）

```json
{
  "bucketName": "my-bucket",
  "pathPrefix": "uploads/",
  "publicDomain": "cdn.example.com"
}
```

### 外部 R2 配置（不同账户）

```json
{
  "bucketName": "customer-bucket",
  "pathPrefix": "media/",
  "accountId": "customer-account-id",
  "accessKeyId": "customer-access-key",
  "secretAccessKey": "customer-secret-key",
  "publicDomain": "cdn.customer.com"
}
```

### S3 兼容存储

```json
{
  "bucketName": "my-s3-bucket",
  "pathPrefix": "uploads/",
  "endpoint": "s3.amazonaws.com",
  "region": "us-west-1",
  "accessKeyId": "aws-access-key",
  "secretAccessKey": "aws-secret-key"
}
```

## API 使用

### 请求格式

```typescript
POST https://media-processor-gateway.workers.dev/process

Headers:
  Content-Type: application/json
  X-Project-ID: <project-id>
  X-API-Key: <api-key>
  X-Timestamp: <unix-timestamp>
  X-Signature: <hmac-sha256-signature>

Body:
{
  "projectId": "proj-123",
  "apiKey": "api-key-xxx",
  "requestId": "unique-request-id",
  "timestamp": 1234567890,
  "storage": {
    "bucket": "my-bucket",
    "pathPrefix": "uploads/"
  },
  "items": [
    {
      "id": "item-1",
      "sourceUrl": "https://example.com/image.jpg",
      "type": "image",
      "operations": [
        {
          "type": "save",
          "config": {
            "key": "original.jpg",
            "code": "original",
            "public": true
          }
        },
        {
          "type": "compress",
          "config": {
            "key": "compressed.avif",
            "code": "compressed",
            "format": "avif",
            "quality": 40,
            "public": true
          }
        }
      ]
    }
  ]
}
```

## 响应格式

### 1. 即时 API 响应

当您提交处理请求时，API 立即返回：

```typescript
// 成功（202 Accepted）
{
  "success": true,
  "taskId": "550e8400-e29b-41d4-a716-446655440000",
  "requestId": "client-request-123",
  "message": "Task queued successfully",
  "queuedAt": 1704067200
}

// 错误（400/401/500）
{
  "error": "Invalid signature",
  "details": "..."
}
```

### 2. 异步回调

处理完成后，服务会向您配置的 webhook URL 发送回调：

```typescript
POST https://your-app.com/webhook
Headers:
  Content-Type: application/json
  X-Signature: <hmac-sha256-signature>

Body:
{
  "callbackId": "cb-550e8400-e29b-41d4-a716-446655440000",
  "timestamp": 1704067250,
  "taskId": "550e8400-e29b-41d4-a716-446655440000",
  "requestId": "client-request-123",
  "projectId": "proj-123",
  "status": "completed",  // completed | partial | failed
  "results": [
    {
      "itemId": "item-1",
      "status": "completed",
      "operations": [
        {
          "type": "save",
          "status": "success",
          "key": "uploads/original.jpg",
          "code": "original",
          "size": 245680,
          "url": "https://cdn.example.com/uploads/original.jpg"
        },
        {
          "type": "compress",
          "status": "success",
          "key": "uploads/compressed.avif",
          "code": "compressed",
          "format": "avif",
          "size": 45680,
          "originalSize": 245680,
          "compressionRatio": 81,
          "url": "https://cdn.example.com/uploads/compressed.avif"
        }
      ]
    }
  ],
  "summary": {
    "total": 1,
    "succeeded": 1,
    "failed": 0,
    "duration": 1250  // 毫秒
  }
}
```

### 3. 操作特定的返回字段

每种操作类型在回调的 `operations` 数组中返回不同的字段：

#### `save` - 保存到存储

```typescript
{
  "type": "save",
  "status": "success",
  "key": "uploads/file.jpg",
  "code": "original",
  "size": 245680,
  "url": "https://cdn.example.com/uploads/file.jpg"
}
```

#### `compress` - 图片压缩

```typescript
{
  "type": "compress",
  "status": "success",
  "key": "compressed/file.avif",
  "code": "compressed",
  "format": "avif",
  "size": 45680,
  "originalSize": 245680,
  "compressionRatio": 81,  // 百分比
  "url": "https://cdn.example.com/compressed/file.avif"
}
```

#### `resize` - 图片调整大小

```typescript
{
  "type": "resize",
  "status": "success",
  "key": "thumbnails/thumb.webp",
  "code": "thumbnail",
  "width": 800,
  "height": 600,
  "format": "webp",
  "size": 34560,
  "url": "https://cdn.example.com/thumbnails/thumb.webp"
}
```

#### `extract_video_thumbnail` - 视频缩略图

```typescript
{
  "type": "extract_video_thumbnail",
  "status": "success",
  "key": "thumbnails/video-thumb.jpg",
  "code": "thumbnail",
  "format": "jpg",
  "size": 89120,
  "url": "https://cdn.example.com/thumbnails/video-thumb.jpg"
}
```

#### `extract_video_metadata` - 视频元数据

```typescript
{
  "type": "extract_video_metadata",
  "status": "success",
  "code": "metadata",
  "duration": 120.5,       // 秒
  "width": 1920,
  "height": 1080,
  "codec": "h264",
  "bitrate": 5000000,      // 比特/秒
  "hasAudio": true,
  "audioCodec": "aac",
  "audioBitrate": 128000,  // 比特/秒
  "audioSampleRate": 44100,  // Hz
  "audioChannels": 2
}
```

注意：如果视频没有音轨，`hasAudio` 将为 `false`，音频相关字段将为 `undefined`。

#### `extract_audio_metadata` - 音频元数据

```typescript
{
  "type": "extract_audio_metadata",
  "status": "success",
  "code": "metadata",
  "duration": 180.3,     // 秒
  "codec": "aac",
  "bitrate": 128000,     // 比特/秒
  "sampleRate": 44100,   // Hz
  "channels": 2
}
```

### 4. 回调签名验证

验证回调签名以确保它来自媒体处理器：

```typescript
// 签名在 X-Signature 头中
const signature = request.headers.get('x-signature');
const callbackSecret = 'your-callback-secret';

// 1. 哈希回调 body
const bodyJson = JSON.stringify(payload);
const bodyHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bodyJson));
const bodyHashHex = Array.from(new Uint8Array(bodyHash))
  .map(b => b.toString(16).padStart(2, '0'))
  .join('');

// 2. 构建规范消息
const message = [
  payload.callbackId,
  payload.timestamp.toString(),
  payload.taskId,
  payload.requestId,
  bodyHashHex
].join('\n');

// 3. 生成 HMAC 签名
const key = await crypto.subtle.importKey(
  'raw',
  new TextEncoder().encode(callbackSecret),
  { name: 'HMAC', hash: 'SHA-256' },
  false,
  ['sign']
);

const signatureBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
const expectedSignature = Array.from(new Uint8Array(signatureBuffer))
  .map(b => b.toString(16).padStart(2, '0'))
  .join('');

const isValid = signature === expectedSignature;
```

## 支持的操作

### 图片操作

#### `save` - 保存图片到存储

```typescript
{
  "type": "save",
  "config": {
    "key": "path/to/image.jpg",
    "code": "original",  // 可选：用于引用的自定义代码
    "public": true,
    "metadata": { "user": "123" }
  }
}
```

#### `compress` - 压缩图片到现代格式

```typescript
{
  "type": "compress",
  "config": {
    "key": "compressed.avif",
    "code": "compressed",
    "format": "avif",  // avif | webp | jpeg | png
    "quality": 80,     // 1-100
    "speed": 6,        // AVIF：0-9（越高越快）
    "effort": 4,       // 0-9（越高压缩越好）
    "lossless": false,
    "public": true
  }
}
```

#### `resize` - 调整图片大小

```typescript
{
  "type": "resize",
  "config": {
    "key": "thumbnail.webp",
    "width": 800,
    "height": 600,
    "fit": "cover",  // cover | contain | fill | inside | outside
    "format": "webp",
    "quality": 85,
    "public": true
  }
}
```

**适配策略：**
- `cover`：裁剪以填充尺寸（默认）
- `contain`：缩放以适应尺寸
- `fill`：拉伸到精确尺寸
- `inside`：如果更大则缩小
- `outside`：缩放以覆盖并裁剪多余部分

### 视频操作

#### `extract_video_thumbnail` - 提取视频帧

```typescript
{
  "type": "extract_video_thumbnail",
  "config": {
    "key": "thumb.jpg",
    "timestamp": 5.0,  // 秒
    "width": 1280,
    "height": 720,
    "format": "jpg",  // jpg | png | webp | avif
    "quality": 85,
    "public": true
  }
}
```

#### `extract_video_metadata` - 获取视频信息

```typescript
{
  "type": "extract_video_metadata",
  "config": {
    "code": "metadata"
  }
}
```

### 音频操作

#### `extract_audio_metadata` - 获取音频信息

```typescript
{
  "type": "extract_audio_metadata",
  "config": {
    "code": "metadata"
  }
}
```

## 数据库架构

完整架构参见 [scripts/schema.sql](scripts/schema.sql)。

### 主要表

- **projects**：项目配置和存储凭证
- **project_bucket_permissions**：细粒度存储桶访问控制
- **audit_logs**：操作审计日志
- **usage_stats**：每日使用统计

## 开发

```bash
# 本地运行网关 Worker
npm run dev

# 本地运行消费者 Worker
npm run dev:consumer

# 运行单元测试
npm test

# 运行集成测试（需要设置）
npm run test:setup      # 部署回调 Worker（首次）
npm run test:integration
npm run test:cleanup    # 删除回调 Worker

# TypeScript 类型检查
npx tsc --noEmit
```

## 成本估算

基于 Cloudflare 的定价：

- **Workers**：$5/月（标准计划，包含 1000 万次请求）
- **D1**：免费层（5GB 存储，每天 500 万次读取）
- **R2**：$0.015/GB/月存储 + $0 出站流量
- **队列**：包含在 Workers 订阅中
- **容器**：FFmpeg 处理会有额外成本

**示例**：每月处理 10 万张图片，总存储 1GB = 约 $5-10/月

## 安全性

- **请求认证**：使用时间戳验证的 HMAC-SHA256 签名
- **回调验证**：客户端验证的签名回调
- **重放攻击防护**：使用 KV 缓存进行请求去重
- **存储隔离**：每个项目独立的存储凭证
- **存储桶权限**：基于白名单的存储桶访问控制（本地 R2）

## 限制

- 最大文件大小：受 Worker 内存限制（128MB）
- 处理超时：每个 Worker 调用 30 秒 CPU 时间
- 队列处理：自动重试，指数退避（最多 3 次重试）

## 许可证

MIT

## 支持

如有问题和功能请求，请在 GitHub 上提交 issue。
