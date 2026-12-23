# vivi-next-configs

Automated YouTube player config updater for `vivi-next`.

## Setup
1. Push these files to your public GitHub repository (`jbuilds-g/vivi-next-configs`).
2. Go to **Actions → Update player_configs.json → Run workflow** once to populate `player_configs.json`.
3. The workflow runs automatically every 6 hours and commits updates only when `player_configs.json` changes.

## Raw Endpoint
```
https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/main/player_configs.json
```

Licensed under GPL-3.0.
