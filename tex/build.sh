#!/usr/bin/env bash
# Render build for forge-tex (render.yaml). Downloads Tectonic, checked against the SHA-256 that its GitHub
# release publishes, then compiles a sample paper in every venue's format (warmup/, made by make_warmup.mjs)
# so the LaTeX packages are already in cache/ when the service starts: the first PDF after a deploy is quick.
set -euo pipefail
VERSION=0.17.0
SHA256=8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7
cd "$(dirname "$0")"
curl -fsSL --retry 3 -o tectonic.tar.gz \
  "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${VERSION}/tectonic-${VERSION}-x86_64-unknown-linux-musl.tar.gz"
echo "${SHA256}  tectonic.tar.gz" | sha256sum -c -
tar -xzf tectonic.tar.gz
[ -f tectonic ] || mv "$(find . -name tectonic -type f | head -1)" tectonic
rm -f tectonic.tar.gz
chmod +x tectonic
./tectonic --version
export TECTONIC_CACHE_DIR="$PWD/cache"
for d in warmup/*/; do
  if (cd "$d" && ../../tectonic --untrusted -c minimal paper.tex > /dev/null 2>&1); then echo "ready: $d"; else echo "warm-up failed (not fatal): $d"; fi
  rm -f "$d"paper.pdf
done
du -sh cache
