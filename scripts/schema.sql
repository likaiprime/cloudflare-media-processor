-- ============================================================================
-- Cloudflare Media Processor Database Schema
-- D1 SQLite Database
-- ============================================================================

-- ============================================================================
-- Projects Table
-- ============================================================================
-- Stores project configurations and credentials
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,                    -- UUID
  name TEXT NOT NULL,

  -- API Credentials
  api_key TEXT NOT NULL UNIQUE,
  api_secret TEXT NOT NULL,

  -- Callback Configuration
  callback_url TEXT NOT NULL,
  callback_secret TEXT NOT NULL,

  -- Storage Configuration (JSON)
  -- Format depends on storage_type:
  --
  -- For R2 (local account - uses wrangler binding):
  -- {
  --   "bucketName": "my-bucket",
  --   "pathPrefix": "uploads/",
  --   "publicDomain": "cdn.example.com"
  -- }
  --
  -- For R2 (external account - uses S3 API):
  -- {
  --   "bucketName": "my-bucket",
  --   "pathPrefix": "uploads/",
  --   "accountId": "account-id",
  --   "accessKeyId": "key-id",
  --   "secretAccessKey": "secret",
  --   "publicDomain": "cdn.example.com"
  -- }
  --
  -- For S3 (or S3-compatible):
  -- {
  --   "bucketName": "my-bucket",
  --   "pathPrefix": "uploads/",
  --   "endpoint": "s3.amazonaws.com",
  --   "region": "us-west-1",
  --   "accessKeyId": "key-id",
  --   "secretAccessKey": "secret"
  -- }
  storage_type TEXT NOT NULL DEFAULT 'r2',  -- r2 | s3
  storage_config TEXT NOT NULL,              -- JSON

  -- Processing Configuration (JSON)
  -- {
  --   "imageQuality": 80,
  --   "thumbnailSize": { "width": 1280, "height": 720 },
  --   "enableWatermark": false,
  --   "watermarkText": "example.com"
  -- }
  processing_config TEXT NOT NULL DEFAULT '{}',

  -- Limits
  max_file_size INTEGER NOT NULL DEFAULT 104857600,      -- 100MB in bytes
  max_concurrent_tasks INTEGER NOT NULL DEFAULT 10,
  allowed_formats TEXT NOT NULL DEFAULT '["image/jpeg","image/png","image/webp","image/avif","video/mp4","video/webm","audio/mpeg","audio/mp4"]',  -- JSON array

  -- Status
  status TEXT NOT NULL DEFAULT 'active',  -- active | suspended | deleted
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

-- ============================================================================
-- Project Bucket Permissions Table
-- ============================================================================
-- Fine-grained access control for multiple buckets per project
-- Only used when storage_type = 'r2' and using local account binding
CREATE TABLE IF NOT EXISTS project_bucket_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  bucket_name TEXT NOT NULL,
  access_type TEXT NOT NULL,  -- read_only | write_only | read_write
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  UNIQUE(project_id, bucket_name)
);

-- ============================================================================
-- Audit Logs Table
-- ============================================================================
-- Tracks all operations for debugging and compliance
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  operation TEXT NOT NULL,      -- upload | process | callback | api_request
  resource_type TEXT,            -- batch | image | video | audio
  resource_key TEXT,             -- R2 object key or task ID
  status TEXT NOT NULL,          -- success | failed
  error_message TEXT,
  metadata TEXT,                 -- JSON with additional details
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- ============================================================================
-- Usage Statistics Table
-- ============================================================================
-- Daily aggregated usage stats per project
CREATE TABLE IF NOT EXISTS usage_stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  date TEXT NOT NULL,                         -- YYYY-MM-DD
  total_requests INTEGER NOT NULL DEFAULT 0,
  total_items_processed INTEGER NOT NULL DEFAULT 0,
  total_bytes_downloaded INTEGER NOT NULL DEFAULT 0,
  total_bytes_uploaded INTEGER NOT NULL DEFAULT 0,
  total_processing_time_ms INTEGER NOT NULL DEFAULT 0,

  -- Detailed breakdowns (JSON)
  items_by_type TEXT DEFAULT '{}',           -- {"image": 100, "video": 50, "audio": 10}
  operations_count TEXT DEFAULT '{}',        -- {"save": 50, "compress": 80, "thumbnail": 30}

  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  UNIQUE(project_id, date)
);

-- ============================================================================
-- Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_projects_api_key ON projects(api_key);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
CREATE INDEX IF NOT EXISTS idx_project_bucket_permissions_project ON project_bucket_permissions(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_project ON audit_logs(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_usage_stats_project_date ON usage_stats(project_id, date);

-- ============================================================================
-- Triggers
-- ============================================================================
-- Auto-update updated_at on projects
CREATE TRIGGER IF NOT EXISTS update_projects_timestamp
AFTER UPDATE ON projects
FOR EACH ROW
BEGIN
  UPDATE projects SET updated_at = strftime('%s', 'now') WHERE id = NEW.id;
END;

-- Auto-update updated_at on usage_stats
CREATE TRIGGER IF NOT EXISTS update_usage_stats_timestamp
AFTER UPDATE ON usage_stats
FOR EACH ROW
BEGIN
  UPDATE usage_stats SET updated_at = strftime('%s', 'now') WHERE id = NEW.id;
END;
