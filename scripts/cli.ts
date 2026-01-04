#!/usr/bin/env node
/**
 * CLI tool for managing projects in the Media Processor
 *
 * Usage:
 *   npm run cli create-project <name> <default-bucket> [additional-buckets...]
 *   npm run cli list-projects
 *   npm run cli get-project <id>
 *   npm run cli list-buckets <project-id>
 *   npm run cli add-bucket <project-id> <bucket-name> <access-type>
 *   npm run cli remove-bucket <project-id> <bucket-name>
 *   npm run cli delete-project <id>
 */

import { randomBytes } from 'crypto';

interface ProjectConfig {
  id: string;
  name: string;
  apiKey: string;
  apiSecret: string;
  callbackSecret: string;
  callbackUrl?: string;
  storageConfig: {
    bucketName: string;
    pathPrefix?: string;
  };
  buckets: Array<{
    name: string;
    accessType: 'read' | 'write' | 'read_write';
  }>;
}

// This would normally use the D1 REST API or wrangler CLI
// For now, this is a template for the CLI structure

async function generateApiKey(): Promise<string> {
  return randomBytes(32).toString('base64url');
}

async function generateApiSecret(): Promise<string> {
  return randomBytes(32).toString('hex');
}

async function generateCallbackSecret(): Promise<string> {
  return randomBytes(32).toString('hex');
}

async function createProject(name: string, defaultBucket: string, additionalBuckets: string[] = []): Promise<ProjectConfig> {
  const id = randomBytes(16).toString('hex');
  const apiKey = await generateApiKey();
  const apiSecret = await generateApiSecret();
  const callbackSecret = await generateCallbackSecret();

  const allBuckets = [defaultBucket, ...additionalBuckets];

  const project: ProjectConfig = {
    id,
    name,
    apiKey,
    apiSecret,
    callbackSecret,
    storageConfig: {
      bucketName: defaultBucket,
      pathPrefix: 'media/',
    },
    buckets: allBuckets.map(bucket => ({
      name: bucket,
      accessType: 'read_write' as const,
    })),
  };

  console.log('\n=== New Project Created ===\n');
  console.log('Project ID:', project.id);
  console.log('Name:', project.name);
  console.log('API Key:', project.apiKey);
  console.log('API Secret:', project.apiSecret);
  console.log('Callback Secret:', project.callbackSecret);
  console.log('Default Bucket:', defaultBucket);
  console.log('All Buckets:', allBuckets.join(', '));
  console.log('\nIMPORTANT: Save these credentials securely!');
  console.log('\nNext steps:');
  console.log('1. Run the following command to insert into D1:');

  const bucketInserts = project.buckets
    .map(b => `  ('${id}', '${b.name}', '${b.accessType}')`)
    .join(',\n');

  console.log(`
wrangler d1 execute media-processor-db --command "
INSERT INTO projects (
  id, name, api_key, api_secret, callback_url, callback_secret,
  storage_type, storage_config, processing_config,
  max_file_size, max_concurrent_tasks, allowed_formats, status,
  created_at, updated_at
)
VALUES (
  '${id}',
  '${name}',
  '${apiKey}',
  '${apiSecret}',
  'https://your-domain.com/api/media-callback',
  '${callbackSecret}',
  'r2',
  '${JSON.stringify(project.storageConfig).replace(/'/g, "''")}',
  '{}',
  104857600,
  10,
  '[\"image/jpeg\",\"image/png\",\"image/webp\",\"image/avif\",\"video/mp4\",\"video/webm\",\"audio/mpeg\",\"audio/mp4\"]',
  'active',
  strftime('%s', 'now'),
  strftime('%s', 'now')
);

INSERT INTO project_bucket_permissions (project_id, bucket_name, access_type)
VALUES
${bucketInserts};
"
  `.trim());

  return project;
}

async function listProjects() {
  console.log('\nTo list all projects, run:');
  console.log(`
wrangler d1 execute media-processor-db --command "
SELECT id, name, status, created_at FROM projects ORDER BY created_at DESC;
"
  `.trim());
}

async function getProject(projectId: string) {
  console.log(`\nTo get project details, run:`);
  console.log(`
wrangler d1 execute media-processor-db --command "
SELECT * FROM projects WHERE id = '${projectId}';
"
  `.trim());
}

async function listBuckets(projectId: string) {
  console.log(`\nTo list all buckets for project ${projectId}, run:`);
  console.log(`
wrangler d1 execute media-processor-db --command "
SELECT bucket_name, access_type, created_at
FROM project_bucket_permissions
WHERE project_id = '${projectId}'
ORDER BY created_at DESC;
"
  `.trim());
}

async function addBucket(projectId: string, bucketName: string, accessType: 'read' | 'write' | 'read_write') {
  console.log(`\nTo add bucket permission, run:`);
  console.log(`
wrangler d1 execute media-processor-db --command "
INSERT INTO project_bucket_permissions (project_id, bucket_name, access_type)
VALUES ('${projectId}', '${bucketName}', '${accessType}');
"
  `.trim());
}

async function removeBucket(projectId: string, bucketName: string) {
  console.log(`\nWARNING: This will remove bucket access for '${bucketName}' from project ${projectId}!`);
  console.log(`To confirm removal, run:`);
  console.log(`
wrangler d1 execute media-processor-db --command "
DELETE FROM project_bucket_permissions
WHERE project_id = '${projectId}' AND bucket_name = '${bucketName}';
"
  `.trim());
}

async function deleteProject(projectId: string) {
  console.log(`\nWARNING: This will permanently delete the project and all related data!`);
  console.log(`To confirm deletion, run:`);
  console.log(`
wrangler d1 execute media-processor-db --command "
DELETE FROM projects WHERE id = '${projectId}';
"
  `.trim());
}

// CLI entry point
const command = process.argv[2];
const args = process.argv.slice(3);

(async () => {
  try {
    switch (command) {
      case 'create-project':
        if (args.length < 2) {
          console.error('Usage: npm run cli create-project <name> <default-bucket> [additional-bucket-1] [additional-bucket-2] ...');
          console.error('Example: npm run cli create-project "My Project" bucket1 bucket2 bucket3');
          process.exit(1);
        }
        await createProject(args[0], args[1], args.slice(2));
        break;

      case 'list-projects':
        await listProjects();
        break;

      case 'get-project':
        if (args.length < 1) {
          console.error('Usage: npm run cli get-project <project-id>');
          process.exit(1);
        }
        await getProject(args[0]);
        break;

      case 'list-buckets':
        if (args.length < 1) {
          console.error('Usage: npm run cli list-buckets <project-id>');
          process.exit(1);
        }
        await listBuckets(args[0]);
        break;

      case 'add-bucket':
        if (args.length < 3) {
          console.error('Usage: npm run cli add-bucket <project-id> <bucket-name> <access-type>');
          console.error('Access type: read | write | read_write');
          process.exit(1);
        }
        await addBucket(args[0], args[1], args[2] as any);
        break;

      case 'remove-bucket':
        if (args.length < 2) {
          console.error('Usage: npm run cli remove-bucket <project-id> <bucket-name>');
          process.exit(1);
        }
        await removeBucket(args[0], args[1]);
        break;

      case 'delete-project':
        if (args.length < 1) {
          console.error('Usage: npm run cli delete-project <project-id>');
          process.exit(1);
        }
        await deleteProject(args[0]);
        break;

      default:
        console.log('Cloudflare Media Processor - CLI');
        console.log('\nAvailable commands:');
        console.log('  create-project <name> <default-bucket> [buckets...]  - Create a new project with multiple buckets');
        console.log('  list-projects                                        - List all projects');
        console.log('  get-project <id>                                     - Get project details');
        console.log('  list-buckets <project-id>                            - List all buckets for a project');
        console.log('  add-bucket <id> <bucket> <access-type>               - Add bucket permission to project');
        console.log('  remove-bucket <id> <bucket>                          - Remove bucket permission from project');
        console.log('  delete-project <id>                                  - Delete a project');
        console.log('\nExamples:');
        console.log('  npm run cli create-project "My App" my-public-bucket my-private-bucket');
        console.log('  npm run cli list-buckets <project-id>');
        console.log('  npm run cli add-bucket <project-id> my-bucket read_write');
        console.log('  npm run cli remove-bucket <project-id> my-bucket');
        break;
    }
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
})();
