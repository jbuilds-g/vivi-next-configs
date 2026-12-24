# vivi-next-configs

Player configuration endpoint for [Vivi Next](https://github.com/jbuilds-g/vivi-next).

## Status

The existing six-hour upstream mirror runs only on `main` and remains the production source while the independent Node.js pipeline runs in **shadow mode**. The new monitor never writes to the production JSON. Candidate extraction is experimental; a generated candidate is not a validated playback configuration.

- Development: [player_configs.json](https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/development/player_configs.json)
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

The monitor runs every 30 minutes for both branches (scheduled by the default branch), on relevant pushes to either branch, and on manual dispatch using the selected branch. On pull requests only the unit tests run. It uses read-only repository permissions and pins GitHub Actions references. It uploads only metadata reports, never the source player scripts, tokens or media URLs.

## Before production cutover

- [ ] Observe live rotations and confirm known player metadata can be independently reproduced.
- [ ] Expand AST matching for unsupported variants, with synthetic regression tests.
- [ ] Implement a separate authorized player-response adapter and independent live validation using multiple distinct signatures and n challenges. `src/probe.mjs` provides an exact one-byte 206 smoke check; this is not sufficient to prove the n transform.
- [ ] Validate the exact Android WebView export/runtime semantics with real challenge fixtures.
- [ ] Pin evaluator image to a reviewed digest and verify container lifecycle limits before unattended use.
- [ ] Add a separate write-capable publication workflow after the above gates; use `appendPlayers` and a fresh branch SHA to prevent collisions, deletion and stale writes.
- [ ] Disable the mirror only after successful independent rotations; otherwise the mirror can overwrite independently generated additions.
- [x] Deploy the `main` and `development` Cloudflare Workers and switch `PlayerConfigStore.kt` to use them (`BuildConfig.DEBUG` routes to `development`).
- [ ] Integrate `client_config.json` in Vivi Next.

## Cloudflare Worker environments

The shared root `wrangler.toml` defines two independent Workers. The Worker validates the configured branch; missing or invalid values fail closed rather than defaulting to production. The cache keys and rate limit namespaces are environment-specific. Development uses short cache lifetimes (30 seconds for player configs and 15 seconds for client configs).

Connect the repository twice in Cloudflare Workers & Pages with the following settings:

| Setting           | Stable                    | Development                   |
| ----------------- | ------------------------- | ----------------------------- |
| Worker name       | vivi-next-configs         | vivi-next-configs-development |
| Production branch | main                      | development                   |
| Root directory    | / (repository root)       | / (repository root)           |
| Build command     | npm run check && npm test | npm run check && npm test     |
| Deploy command    | npm run deploy:production | npm run deploy:development    |
| Build variable    | NODE_VERSION=24           | NODE_VERSION=24               |
| Preview builds    | Off                       | Off                           |

Wrangler is pinned in the npm lockfile. Install with `npm ci` if the build platform does not install dependencies automatically. To deploy manually from the corresponding checked-out branch:

```sh
npm ci
npm run check
npm test
npm run deploy:production   # main only
npm run deploy:development  # development only
```

Both Workers serve `/player_configs.json` and `/client_config.json`:

- Production: `https://vivi-next-configs.jbuilds.workers.dev`
- Development: `https://vivi-next-configs-development.jbuilds.workers.dev`

Check the response header `X-Config-Branch` to confirm the origin. Consider a custom domain for long-term stability.

Work on development, test the development Worker, then promote reviewed changes into main. Because the production mirror commits to main separately, merge or rebase the latest main into development before a fast-forward promotion, and never force-push or discard the known-good production configuration.

Vivi Next now routes `PlayerConfigStore.kt` through these Workers (`development` for debug builds, `main` for release builds). Neither the independent monitor nor the client kill switch publishes unverified configurations.

## Credits and license

- [ZemerTeam/zemer-cipher](https://github.com/ZemerTeam/zemer-cipher) (GPL-3.0): origin of the existing mirrored configuration and schema.
- [yt-dlp/ejs](https://github.com/yt-dlp/ejs) and [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor): architectural research references.
- Meriyah (ISC) and jsonc-parser (MIT): parser dependencies.

Licensed under [GPL-3.0](LICENSE).
