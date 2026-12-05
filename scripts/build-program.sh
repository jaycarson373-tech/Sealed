#!/usr/bin/env bash
# Reproducible build of the launch program. Rebuilds programs/enigma with the pinned Solana
# platform-tools and checks the result byte-for-byte against releases/v2/enigma.so.
#   scripts/build-program.sh            build and compare (exit 1 on mismatch)
#   scripts/build-program.sh --write    build and replace releases/v2/enigma.so
# Linux x86_64 builds natively; any other host builds inside a linux/amd64 Docker container.
set -euo pipefail
cd "$(dirname "$0")/.."
PT_VERSION=v1.52
PT_SHA256=8b3861e93daf085ec12b65c4fac374d9bec4587a3de16871da6b08ab0c1d907e
ARTIFACT=releases/v2/enigma.so

if [ "$(uname -s)-$(uname -m)" != "Linux-x86_64" ]; then
  exec docker run --rm --platform linux/amd64 -v "$PWD":/src -w /src rust:1.89-bookworm \
    bash scripts/build-program.sh "$@"
fi

TOOLS="${SBF_TOOLS_DIR:-$HOME/.cache/sealed-platform-tools/$PT_VERSION}"
if [ ! -x "$TOOLS/rust/bin/rustc" ]; then
  mkdir -p "$TOOLS"
  curl -fsSL -o "$TOOLS.tar.bz2" \
    "https://github.com/anza-xyz/platform-tools/releases/download/$PT_VERSION/platform-tools-linux-x86_64.tar.bz2"
  echo "$PT_SHA256  $TOOLS.tar.bz2" | sha256sum -c -
  tar -xjf "$TOOLS.tar.bz2" -C "$TOOLS"
  rm "$TOOLS.tar.bz2"
fi
rustup toolchain link sealed-sbf "$TOOLS/rust" >/dev/null
OUT="$(mktemp -d)"
RUSTFLAGS="-Zremap-cwd-prefix=" PATH="$TOOLS/llvm/bin:$PATH" \
  cargo +sealed-sbf build --release --locked --target sbf-solana-solana -p enigma --target-dir "$OUT"
"$TOOLS/llvm/bin/llvm-objcopy" --strip-all "$OUT/sbf-solana-solana/release/enigma.so" "$OUT/enigma.so"
BUILT=$(sha256sum "$OUT/enigma.so" | cut -d' ' -f1)
echo "built   $BUILT  $(wc -c < "$OUT/enigma.so") bytes"
if [ "${1:-}" = "--write" ]; then
  cp "$OUT/enigma.so" "$ARTIFACT"
  echo "wrote   $ARTIFACT"
  exit 0
fi
SHIPPED=$(sha256sum "$ARTIFACT" | cut -d' ' -f1)
echo "shipped $SHIPPED  $(wc -c < "$ARTIFACT") bytes"
[ "$BUILT" = "$SHIPPED" ] || { echo "MISMATCH: $ARTIFACT was not built from this source."; exit 1; }
echo "match"
