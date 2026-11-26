# IPOCurve Green

Homepage layout retained from https://www.ipocurve.cloud/ (owner-requested source), with green accents and original vector mark. Launch and Explore route to the local Enigma terminal, not a frontend mock. Enigma source: 323b24ae4290670d4b1f34b41f42a3250acae8c8. Uses the existing public Enigma program intentionally, not a new independent program or cloned treasury.

All API, transaction preparation, simulation, wallet signing, receipt/recovery and claim code retained. Reference tax, vanity-address and automatic-migration claims replaced with actual Enigma mechanics. No credentials, mint identity or production state copied. Fresh deployment needs its own RPC and metadata storage credentials. Writes default off; no funded transaction or delivery worker activated. Source release records deployment, but this fork has not completed a funded launch.

Run npm ci, npm test, npm run build. Hosting should deploy once after checks, with no duplicate automatic previews.

Validation: 40 application tests passed with existing local dependencies. Homepage visually checked. Production build blocked by workstation disk exhaustion. No funded acceptance or public deployment performed.
