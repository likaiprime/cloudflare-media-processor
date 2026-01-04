#!/bin/bash

# Setup script for callback receiver worker
# Creates KV namespace and updates wrangler config

set -e

echo "🚀 Setting up callback receiver worker..."

# Create KV namespace for production
echo "📦 Creating KV namespace..."
KV_OUTPUT=$(wrangler kv namespace create "CALLBACK_LOGS" 2>&1)
KV_ID=$(echo "$KV_OUTPUT" | grep -o 'id = "[^"]*"' | cut -d'"' -f2)

echo "✅ KV namespace created: $KV_ID"

# Create KV namespace for preview
echo "📦 Creating preview KV namespace..."
PREVIEW_OUTPUT=$(wrangler kv namespace create "CALLBACK_LOGS" --preview 2>&1)
PREVIEW_ID=$(echo "$PREVIEW_OUTPUT" | grep -o 'preview_id = "[^"]*"' | cut -d'"' -f2)

echo "✅ Preview KV namespace created: $PREVIEW_ID"

# Update wrangler-callback.toml
echo "📝 Updating wrangler-callback.toml..."
sed -i.bak "s/YOUR_KV_ID/$KV_ID/g" wrangler-callback.toml
sed -i.bak "s/YOUR_PREVIEW_KV_ID/$PREVIEW_ID/g" wrangler-callback.toml
rm wrangler-callback.toml.bak

echo "✅ Configuration updated"

# Deploy the worker
echo "🚀 Deploying callback receiver worker..."
wrangler deploy -c wrangler-callback.toml

echo ""
echo "✅ Setup complete!"
echo ""
echo "📋 Next steps:"
echo "   1. Set environment variables in .env.test:"
echo "      CALLBACK_URL=https://media-processor-callback.<your-subdomain>.workers.dev/callback"
echo "   2. Run integration tests: npm run test:integration"
echo ""
echo "🧹 Cleanup when done:"
echo "   npm run test:cleanup"
