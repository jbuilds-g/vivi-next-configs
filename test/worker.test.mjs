import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.mjs";

test("Worker validates and caches both fixed paths, with conditional and stale fallback", async (t) => {
  const oldCache = globalThis.caches,
    oldFetch = globalThis.fetch;
  const entries = new Map();
  let originCalls = 0,
    bad = false;
  const origins = [];
  globalThis.caches = {
    default: {
      match: async (request) => entries.get(request.url)?.clone(),
      put: async (request, response) => {
        entries.set(request.url, response.clone());
      },
    },
  };
  globalThis.fetch = async (url) => {
    originCalls++;
    origins.push(url);
    if (bad) return new Response("not json");
    return new Response(
      JSON.stringify(
        url.endsWith("client_config.json")
          ? {
              schemaVersion: 1,
              disabledClients: url.includes("/development/")
                ? ["WEB_CREATOR"]
                : [],
            }
          : {
              schemaVersion: 1,
              players: {
                "1234abcd": {
                  sig: "X(4,149,INPUT)",
                  nClass: "Yx",
                  sts: 20802,
                  aliases: [],
                },
              },
            },
      ),
    );
  };
  t.after(() => {
    globalThis.caches = oldCache;
    globalThis.fetch = oldFetch;
  });
  const env = {
    CONFIG_BRANCH: "main",
    ORIGIN_LIMITER: { limit: async () => ({ success: true }) },
  };
  const ctx = { waitUntil: () => {} };
  const url = "https://config.example.com/player_configs.json";
  const first = await worker.fetch(new Request(url + "?random=1"), env, ctx);
  assert.equal(first.status, 200);
  const etag = first.headers.get("etag");
  assert.ok(etag);
  const second = await worker.fetch(
    new Request(url + "?random=2", { headers: { "If-None-Match": etag } }),
    env,
    ctx,
  );
  assert.equal(second.status, 304);
  assert.equal(originCalls, 1);
  const clientUrl = "https://config.example.com/client_config.json";
  const client = await worker.fetch(new Request(clientUrl), env, ctx);
  assert.equal(client.status, 200);
  assert.equal(
    (
      await worker.fetch(
        new Request("https://config.example.com/anything"),
        env,
        ctx,
      )
    ).status,
    404,
  );
  const dev = { ...env, CONFIG_BRANCH: "development" };
  const devClient = await worker.fetch(new Request(clientUrl), dev, ctx);
  assert.equal(devClient.status, 200);
  assert.equal(devClient.headers.get("x-config-branch"), "development");
  assert.deepEqual((await devClient.json()).disabledClients, ["WEB_CREATOR"]);
  assert.equal(
    devClient.headers.get("cache-control"),
    "public, max-age=15, stale-while-revalidate=15",
  );
  const devPlayer = await worker.fetch(new Request(url), dev, ctx);
  assert.equal(devPlayer.headers.get("x-config-branch"), "development");
  assert.equal(
    devPlayer.headers.get("cache-control"),
    "public, max-age=30, stale-while-revalidate=30",
  );
  assert.equal(
    origins[0],
    "https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/main/player_configs.json",
  );
  assert.ok(
    origins.includes(
      "https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/development/player_configs.json",
    ),
  );
  assert.ok(
    origins.includes(
      "https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs/development/client_config.json",
    ),
  );
  const prodClient = await worker.fetch(new Request(clientUrl), env, ctx);
  assert.deepEqual((await prodClient.json()).disabledClients, []);
  const count = originCalls;
  assert.equal(
    (
      await worker.fetch(
        new Request(url),
        { ...env, CONFIG_BRANCH: "wrong" },
        ctx,
      )
    ).status,
    503,
  );
  assert.equal((await worker.fetch(new Request(url), {}, ctx)).status, 503);
  assert.equal(originCalls, count);
  const mainKey =
    "https://config.example.com/__config-cache/main/player_configs.json";
  const old = entries.get(mainKey);
  const headers = new Headers(old.headers);
  headers.set("X-Stored-At", String(Date.now() - 3600000));
  entries.set(mainKey, new Response(await old.text(), { headers }));
  bad = true;
  const stale = await worker.fetch(new Request(url), env, ctx);
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get("etag"), etag);
  assert.equal(
    stale.headers.get("cache-control"),
    "public, max-age=0, stale-while-revalidate=0",
  );
  entries.delete(
    "https://config.example.com/__config-cache/main/client_config.json",
  );
  assert.equal(
    (await worker.fetch(new Request(clientUrl), env, ctx)).status,
    503,
  );
  // A fresh development entry must still be served when production is unavailable.
  assert.equal(
    (await worker.fetch(new Request(clientUrl), dev, ctx)).status,
    200,
  );
});
