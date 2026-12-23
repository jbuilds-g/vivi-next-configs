# vivi-next-configs

Player configuration endpoint for [Vivi Next](https://github.com/jbuilds-g/vivi-next).

## Status

The existing six-hour upstream mirror remains the production source while the independent Node.js pipeline runs in **shadow mode**. The new monitor never writes to the production JSON. Candidate extraction is experimental; a generated candidate is not a validated playback configuration.

- Production: [player_configs.json](https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/main/player_configs.json)
- Client kill-switch document: [client_config.json](https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/main/client_config.json) (not yet consumed by the app)
- Monitoring: [GitHub Actions](https://github.com/jbuilds-g/vivi-next-configs/actions)

## Local development

Requires Node.js 24+.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run scan
```

The monitor writes `output/monitor.json`, a data-only report containing observations, player identities, unverified candidates and known-config comparison results. The exact player variant requested by the Android app is `player_ias.vflset/en_GB/base.js`. The alias uses the first 10,000 UTF-16 code units, matching Vivi's Kotlin implementation.

Discovery runs three bounded samples each from iframe, music and TV surfaces. Set `DISCOVERY_VIDEO_ID` to a public test video you have permission to use to additionally observe embed, watch and mobile surfaces. A restricted or unobservable primary surface produces a failed run, not a healthy result.

To enable optional sandbox smoke checks, set the repository variable `EVALUATE_CANDIDATES=true` (or the local environment variable, with Docker and the `node:24-bookworm-slim` image available). No credentials are passed to the network-disabled container. This is a V8 smoke test, **not Android WebView parity or live CDN verification**.

The monitor runs every 30 minutes and on relevant pushes. On pull requests only the unit tests run. It uses read-only repository permissions and pins GitHub Actions references. It uploads only metadata reports, never the source player scripts, tokens or media URLs.

## Before production cutover

- [ ] Observe live rotations and confirm known player metadata can be independently reproduced.
- [ ] Expand AST matching for unsupported variants, with synthetic regression tests.
- [ ] Implement a separate authorized player-response adapter and independent live validation using multiple distinct signatures and n challenges. `src/probe.mjs` provides an exact one-byte 206 smoke check; this is not sufficient to prove the n transform.
- [ ] Validate the exact Android WebView export/runtime semantics with real challenge fixtures.
- [ ] Pin evaluator image to a reviewed digest and verify container lifecycle limits before unattended use.
- [ ] Add a separate write-capable publication workflow after the above gates; use `appendPlayers` and a fresh branch SHA to prevent collisions, deletion and stale writes.
- [ ] Disable the mirror only after successful independent rotations; otherwise the mirror can overwrite independently generated additions.
- [ ] Deploy the Worker and integrate the new endpoint/client config in Vivi's development branch.

The legacy `extract_cipher.py` is experimental and is not used by any workflow. Do not run it against the production table: it can emit incomplete or incompatible mappings.

## Cloudflare Worker

The `worker/` directory contains a strict JSON delivery layer for both endpoints. Deploy from the repository root after authenticating Wrangler:

```sh
npm ci --ignore-scripts
npx wrangler deploy --config worker/wrangler.toml
```

Use a custom domain for long-term URL stability. It caches only validated documents, normalizes query strings, performs bounded background revalidation and falls back to a previously valid cached response on origin failure. Cache entries may be evicted, and the in-memory refresh coordination is per isolate; the app should keep its own last-known-good copy. The Worker has not been deployed yet.

## Credits and license

- [ZemerTeam/zemer-cipher](https://github.com/ZemerTeam/zemer-cipher) (GPL-3.0): origin of the existing mirrored configuration and schema.
- [yt-dlp/ejs](https://github.com/yt-dlp/ejs) and [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor): architectural research references.
- Meriyah (ISC) and jsonc-parser (MIT): parser dependencies.

Licensed under [GPL-3.0](LICENSE).
