# Build provenance

## Current artifact: releases/v2/enigma.so

- 114,976 bytes, SHA-256
  `4eceef63948a21ac424f18531bd8c384903d7f7b481462ca4c0f635c3d79906c`.
- Source: `programs/enigma` at the commit that adds `releases/v2` (adds the
  failed-launch `refund` instruction to the v1 source; no other rule changes).
- Toolchain: Solana platform-tools v1.52 (`platform-tools-linux-x86_64.tar.bz2`,
  SHA-256 `8b3861e93daf085ec12b65c4fac374d9bec4587a3de16871da6b08ab0c1d907e`),
  `cargo build --release --locked --target sbf-solana-solana -p enigma` with
  `RUSTFLAGS=-Zremap-cwd-prefix=`, then `llvm-objcopy --strip-all`.

Reproduce:

```sh
npm run program:build          # rebuild and compare byte-for-byte; exit 1 on mismatch
```

`scripts/build-program.sh` downloads the pinned platform-tools from GitHub, checks
the tarball hash, builds and compares with the shipped file. Linux x86_64 builds
natively; other hosts build inside a `linux/amd64` `rust:1.89-bookworm` container.
The build does not depend on the checkout path. On 2026-12-05 it reproduced the
shipped hash from two different checkout paths on Linux x86_64. A build on macOS
through Docker has not been compared.

The same hash is bound in three places, and each refuses a mismatch:
`lib/enigma-deployment.mjs` (`ARTIFACT`), `scripts/program-deploy.mjs` before
signing, and the website's readiness check, which compares the deployed
ProgramData bytes with the artifact (exact bytes, zero padding only).

`npm run test:fork` runs this exact file in LiteSVM against the mainnet Pump,
Pump Fee and Mayhem programs pinned in `fixtures/upstream/pins.json`
(refreshed read-only with `npm run upstream:refresh`).

## Previous artifact: releases/v1/enigma.so

110,760 bytes, SHA-256
`1a55b7329c62cacdc0454f52410b2c02f9c6eb12dce0e0a8984831c73b3dc729`. It was
deployed as `9BGu…F9HN`, whose ProgramData has since been closed. It could not be
reproduced byte-for-byte here: platform-tools v1.52 produces a file of the same
size with a different hash, and v1.48 cannot build the source. It is kept only so
the upgrade test can deploy it and upgrade to v2.

Exact-byte VM tests verify behavior of the shipped artifact; they are not an
independent security audit.
