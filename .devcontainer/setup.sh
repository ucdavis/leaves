#!/usr/bin/env bash
set -e

echo "🔧 Running post-create setup..."


# Wait for SQL to be ready
bash .devcontainer/wait-for-sql.sh

# Restore .NET tools and packages
echo "📦 Restoring .NET tools and packages..."
(cd server && dotnet restore && dotnet tool restore)

# Install root npm dependencies (for npm-run-all, etc.)
echo "📦 Installing root dependencies..."
# Restore the committed dependency tree without rewriting host-owned lockfiles.
npm ci

# Install frontend dependencies
echo "📦 Installing client dependencies..."
(cd client && npm ci)

# EF helper scripts are already tracked as executable. The container user may
# read a host-owned checkout without permission to change its file modes.

echo "✅ Dev container setup complete."
