# Enigma v1 build provenance

Actor: Codex. Reconciled 2026-11-04 against main `ee3f8ad`.

The current 1%-maximum deployment candidate is the existing 110,760-byte
`releases/v1/enigma.so`, SHA-256
`1a55b7329c62cacdc0454f52410b2c02f9c6eb12dce0e0a8984831c73b3dc729`.
The deployment manifest and console bind to that exact artifact. This integration
does not change the Rust source, shipped binary, economic terms or activation.
`test:fork` executes the shipped artifact and rejects a hash mismatch. The browser
wallet rehearsal executes the same binary with synthetic funds in LiteSVM.

The October 27 branch recorded Linux builds for the earlier 10%-maximum source
at `5a43124`. Those records do not qualify the current source or artifact. The
obsolete `test:compiled` path and its pins are removed from this integration;
the old evidence remains in Git history at `9b497764`.

The release records name Solana CLI 3.1.10 and SBF platform tools 1.52. The local
workstation currently reports cargo-build-sbf 2.2.19/platform tools 1.48. A fresh
source rebuild with the release toolchain has not been performed here. Do not
repin the deployment manifest to a locally rebuilt binary merely to pass a test.
Exact-byte VM tests verify behavior of the shipped candidate; they do not prove
reproducible source builds or constitute an independent contract audit.

Deployment still requires a reviewed wallet-specific plan and finalized evidence;
funded acceptance and public activation are separate. See DEPLOY_ENIGMA_1.md.
