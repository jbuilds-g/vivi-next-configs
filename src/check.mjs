import { readFileSync } from "node:fs";
import { parseStrict, validatePlayers, validateClients } from "./schema.mjs";
const players = validatePlayers(
  parseStrict(readFileSync("player_configs.json", "utf8")),
);
validateClients(parseStrict(readFileSync("client_config.json", "utf8")));
console.log(
  "Validated",
  Object.keys(players.players).length,
  "player entries and client configuration.",
);
