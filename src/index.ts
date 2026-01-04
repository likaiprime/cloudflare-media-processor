/**
 * Cloudflare Media Processor - API Gateway Worker
 */

import { Env, BatchMediaProcessRequest, TaskPayload } from './types';
import { verifyIncomingRequest, loadProjectConfig } from './auth/verify-request';
import { Logger } from './utils/logger';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const logger = new Logger('Gateway');

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        },
      });
    }

    // Only accept POST requests
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    try {
      // 1. Verify request
      const verification = await verifyIncomingRequest(request, env);

      if (!verification.valid) {
        logger.error('Authentication failed', { error: verification.error });
        return new Response(JSON.stringify({
          error: 'Unauthorized',
          message: verification.error,
        }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 2. Parse request body
      const body = await request.json() as BatchMediaProcessRequest;

      // 3. Validate client-provided requestId
      if (!body.requestId) {
        return new Response(JSON.stringify({
          error: 'Bad Request',
          message: 'requestId is required',
        }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 4. Server generates taskId (unique task identifier)
      const taskId = crypto.randomUUID();
      body.taskId = taskId;

      logger.info('Request received', {
        projectId: body.projectId,
        requestId: body.requestId,
        taskId: taskId,
        items: body.items.length,
      });

      // 5. Load project configuration
      const project = await loadProjectConfig(body.projectId, env);

      if (!project) {
        return new Response(JSON.stringify({
          error: 'Project not found',
        }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 6. Validate file sizes
      for (const item of body.items) {
        if (item.sourceUrl) {
          // TODO: Optionally fetch HEAD to check size
        }
      }

      // 7. Check for duplicate request (idempotency using client requestId)
      const dedupKey = `dedup:${body.projectId}:${body.requestId}`;
      const existing = await env.TASK_STATUS.get(dedupKey);

      if (existing) {
        const existingTask = JSON.parse(existing);
        return new Response(JSON.stringify({
          message: 'Request already processed',
          taskId: existingTask.taskId,
          requestId: body.requestId,
          status: existingTask.status,
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 8. Record task status (keyed by both taskId and requestId for dedup)
      const taskStatus = {
        status: 'pending',
        taskId: taskId,
        requestId: body.requestId,
        createdAt: Date.now(),
      };

      // Store by taskId for status lookups
      await env.TASK_STATUS.put(
        `task:${body.projectId}:${taskId}`,
        JSON.stringify(taskStatus),
        { expirationTtl: 86400 }  // 24 hours
      );

      // Store by requestId for deduplication
      await env.TASK_STATUS.put(
        dedupKey,
        JSON.stringify(taskStatus),
        { expirationTtl: 86400 }  // 24 hours
      );

      // 9. Build enhanced task payload
      const taskPayload: TaskPayload = {
        ...body,
        project: {
          id: project.id,
          name: project.name,
          storage: project.storageConfig,
          processing: project.processingConfig,
          callbackUrl: body.callback?.url || project.callbackUrl,
          callbackSecret: body.callback?.secret || project.callbackSecret,
        },
        queuedAt: Date.now(),
      };

      // 10. Push to queue
      if (!env.MEDIA_QUEUE) {
        throw new Error('Queue not configured');
      }

      await env.MEDIA_QUEUE.send(taskPayload);

      logger.info('Task queued successfully', {
        taskId: taskId,
        requestId: body.requestId,
        projectId: body.projectId,
      });

      // 11. Return 202 Accepted
      return new Response(JSON.stringify({
        success: true,
        taskId: taskId,           // Server-generated unique task ID
        requestId: body.requestId, // Echo back client's request ID
        message: 'Task queued for processing',
        items: body.items.length,
      }), {
        status: 202,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });

    } catch (error) {
      logger.error('Gateway error', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      return new Response(JSON.stringify({
        error: 'Internal server error',
        message: error instanceof Error ? error.message : 'Unknown error',
      }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  },
};
