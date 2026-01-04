#!/bin/bash

# Cleanup script for callback receiver worker

set -e

echo "🧹 Cleaning up callback receiver worker..."

# Delete the worker
echo "🗑️  Deleting worker..."
wrangler delete media-processor-callback --force || echo "Worker already deleted or doesn't exist"

echo ""
echo "✅ Cleanup complete!"
echo ""
echo "⚠️  Note: KV namespaces are preserved for safety."
echo "   To delete them manually, use:"
echo "   wrangler kv namespace delete --namespace-id=<ID>"
