#!/usr/bin/env bash
# Build the single Lambda deployment zip used by all four functions.
# Lambda runs Amazon Linux on Graviton (arm64), so dependencies are installed as
# manylinux aarch64 wheels regardless of the machine doing the build.
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf build && mkdir -p build/package
uv export --no-dev --no-hashes --frozen --no-emit-project > build/requirements.txt
uv pip install -r build/requirements.txt \
  --target build/package \
  --python-platform aarch64-manylinux2014 \
  --python-version 3.13 \
  --only-binary :all: \
  --quiet

cp -R app migrations build/package/
# Amazon RDS CA bundle, so the API verifies it is really talking to our database.
curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  -o build/package/app/rds-global-bundle.pem

find build/package -name "__pycache__" -type d -prune -exec rm -rf {} +
(cd build/package && zip -qr9 ../lambda.zip .)
echo "built backend/build/lambda.zip ($(du -h build/lambda.zip | cut -f1))"
