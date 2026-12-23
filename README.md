# vivi-next-configs

Player configuration mirror and endpoint for [VIVIN (`jbuilds-g/vivi-next`)](https://github.com/jbuilds-g/vivi-next).

## What this repo does

A GitHub Actions workflow (`.github/workflows/update.yml`) runs every 6 hours to sync and JSON-validate `player_configs.json` from upstream, committing only when the file changes.

### Endpoint

```text
[https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/main/player_configs.json](https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/main/player_configs.json)
```

## Roadmap

Currently mirrors `player_configs.json` from `ZemerTeam/zemer-cipher`. A fully independent config generator is planned for the future so this repo can run standalone.

## Credits

- [ZemerTeam/zemer-cipher](https://github.com/ZemerTeam/zemer-cipher) (GPL-3.0) — source of the HTTP-206-validated `player_configs.json` mappings synced by this repository.

## License

Licensed under the [GPL-3.0](LICENSE) license.
