#!/usr/bin/env bash
# Assemble the setup-site source bundle without copying the operator's working directory.
set -euo pipefail
site=$(cd "$(dirname "$0")/../.." && pwd)
repo=$(cd "$site/.." && pwd)
stage=${1:?supply a new staging directory}
mkdir -- "$stage"
mkdir -p "$stage/public/fonts" "$stage/scripts" "$stage/deploy/aws" "$stage/content/providers"
cp "$site"/*.ts "$site/package.json" "$site/bun.lock" "$site/Dockerfile" "$site/.dockerignore" "$stage/"
cp "$site/public/"*.js "$site/public/"*.css "$site/public/"*.svg "$stage/public/"
cp "$site/public/fonts/"*.woff2 "$site/public/fonts/"LICENSE*.txt "$stage/public/fonts/"
cp "$site/scripts/"*.ts "$stage/scripts/"
cp "$site/deploy/aws/"*.sh "$site/deploy/aws/"*.service "$site/deploy/aws/"*.timer \
  "$site/deploy/aws/docker-compose.yml" "$site/deploy/aws/setupsite.caddy.tmpl" "$stage/deploy/aws/"
cp "$repo/handoff-content/providers/"*.md "$stage/content/providers/"
cp "$repo/handoff-content/welcome-email.md" "$stage/content/"
