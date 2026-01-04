#!/bin/bash
# Cloudflare Media Processor Setup Script
# This script helps set up all required Cloudflare resources

set -e

echo "=== Cloudflare Media Processor Setup ==="
echo ""

# Check if wrangler is installed
if ! command -v wrangler &> /dev/null; then
    echo "Error: wrangler CLI not found. Please install it first:"
    echo "npm install -g wrangler"
    exit 1
fi

# Check if logged in
echo "Checking Cloudflare authentication..."
if ! wrangler whoami &> /dev/null; then
    echo "Please log in to Cloudflare:"
    wrangler login
fi

echo ""
echo "Step 1: Creating D1 Database..."
echo "Run: wrangler d1 create media-processor-db"
echo "Then update wrangler.toml files with the database_id"
read -p "Press Enter when ready to continue..."

echo ""
echo "Step 2: Creating database schema..."
echo "Run: wrangler d1 execute media-processor-db --file=./scripts/schema.sql"
read -p "Press Enter when ready to continue..."

echo ""
echo "Step 3: Creating KV namespaces..."
echo "For production:"
echo "  wrangler kv:namespace create REQUEST_CACHE"
echo "  wrangler kv:namespace create TASK_STATUS"
echo ""
echo "For preview (development):"
echo "  wrangler kv:namespace create REQUEST_CACHE --preview"
echo "  wrangler kv:namespace create TASK_STATUS --preview"
echo ""
echo "Then update wrangler.toml files with the namespace IDs"
read -p "Press Enter when ready to continue..."

echo ""
echo "Step 4: Creating Queue..."
echo "Run: wrangler queues create media-processing"
echo "Note: Queue name is already configured in wrangler.toml"
read -p "Press Enter when ready to continue..."

echo ""
echo "Step 5: Creating R2 Bucket..."
echo "Run: wrangler r2 bucket create media-storage"
echo ""
echo "Optional: Set up public access for the bucket"
echo "1. Go to Cloudflare Dashboard > R2"
echo "2. Select 'media-storage' bucket"
echo "3. Enable 'Public Access' and note the public URL"
echo "4. Set R2_PUBLIC_DOMAIN in wrangler.toml"
read -p "Press Enter when ready to continue..."

echo ""
echo "Step 6: Deploying Workers..."
echo "This will deploy all three workers:"
echo "  1. API Gateway Worker"
echo "  2. Queue Consumer Worker"
echo "  3. DLQ Handler Worker"
echo ""
read -p "Ready to deploy? (y/n) " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "Deploying API Gateway..."
    wrangler deploy

    echo "Deploying Queue Consumer..."
    wrangler deploy --config wrangler-consumer.toml

    echo "Deploying DLQ Handler..."
    wrangler deploy --config wrangler-dlq.toml

    echo ""
    echo "✅ Deployment complete!"
fi

echo ""
echo "Step 7: Creating your first project..."
echo "Run: npm run cli create-project <name> <default-bucket>"
echo "Example: npm run cli create-project my-app media-storage"

echo ""
echo "=== Setup Complete ==="
echo ""
echo "Next steps:"
echo "1. Create a project using the CLI"
echo "2. Save the API key and callback secret securely"
echo "3. Configure your client application with the credentials"
echo "4. Test the API endpoint"
echo ""
echo "Useful commands:"
echo "  wrangler tail                                    # View Gateway logs"
echo "  wrangler tail --config wrangler-consumer.toml    # View Consumer logs"
echo "  wrangler d1 execute media-processor-db --command \"SELECT * FROM projects\""
echo ""
