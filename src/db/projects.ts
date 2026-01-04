/**
 * Project Database Operations
 */

import { Env, Project } from '../types';

export async function getProject(
  projectId: string,
  db: D1Database
): Promise<Project | null> {
  try {
    const result = await db
      .prepare('SELECT * FROM projects WHERE id = ? AND status = ?')
      .bind(projectId, 'active')
      .first();

    if (!result) return null;

    return {
      id: result.id as string,
      name: result.name as string,
      apiKey: result.api_key as string,
      apiSecret: result.api_secret as string,
      callbackUrl: result.callback_url as string,
      callbackSecret: result.callback_secret as string,
      storageType: (result.storage_type as 'r2' | 's3' | 'custom'),
      storageConfig: JSON.parse(result.storage_config as string),
      processingConfig: JSON.parse(result.processing_config as string),
      maxFileSize: result.max_file_size as number,
      maxConcurrentTasks: result.max_concurrent_tasks as number,
      allowedFormats: JSON.parse(result.allowed_formats as string),
      status: result.status as 'active' | 'suspended' | 'deleted',
      createdAt: result.created_at as number,
      updatedAt: result.updated_at as number,
    };
  } catch (error) {
    console.error('[getProject] Error:', error);
    return null;
  }
}

export async function validateBucketAccess(
  projectId: string,
  bucketName: string,
  operation: 'read' | 'write',
  db: D1Database
): Promise<boolean> {
  try {
    const result = await db
      .prepare(`
        SELECT access_type
        FROM project_bucket_permissions
        WHERE project_id = ? AND bucket_name = ?
      `)
      .bind(projectId, bucketName)
      .first();

    if (!result) {
      throw new Error('Bucket access not permitted');
    }

    const accessType = result.access_type as string;

    if (operation === 'read' && !['read_only', 'read_write'].includes(accessType)) {
      return false;
    }

    if (operation === 'write' && !['write_only', 'read_write'].includes(accessType)) {
      return false;
    }

    return true;
  } catch (error) {
    console.error('[validateBucketAccess] Error:', error);
    return false;
  }
}

export async function logAudit(
  projectId: string,
  operation: string,
  resourceType: string,
  resourceKey: string,
  status: 'success' | 'failed',
  error: string | undefined,
  db: D1Database
): Promise<void> {
  try {
    await db
      .prepare(`
        INSERT INTO audit_logs
        (project_id, operation, resource_type, resource_key, status, error_message)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .bind(projectId, operation, resourceType, resourceKey, status, error || null)
      .run();
  } catch (error) {
    console.error('[logAudit] Error:', error);
  }
}
