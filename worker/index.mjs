import {
  parseStrict,
  validateDocument,
  MAX_CONFIG_BYTES,
} from "../src/schema.mjs";

const origin = "https://raw.githubusercontent.com/jbuilds-g/vivi-next-configs";
const branches = new Set(["main", "development"]);
const policies = {
  "/player_configs.json": { fresh: 300, swr: 600, retain: 86400 },
  "/client_config.json": { fresh: 60, swr: 60, retain: 900 },
  "/seasonal_config.json": { fresh: 300, swr: 600, retain: 86400 },
};
const developmentPolicies = {
  "/player_configs.json": { fresh: 30, swr: 30, retain: 300 },
  "/client_config.json": { fresh: 15, swr: 15, retain: 300 },
  "/seasonal_config.json": { fresh: 15, swr: 15, retain: 300 },
};

async function readBounded(response) {
  if (!response.body) throw Error("Missing body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_CONFIG_BYTES) throw Error("Oversized config");
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function refresh(key, branch, path, policy, env) {
  if (
    env.ORIGIN_LIMITER &&
    !(await env.ORIGIN_LIMITER.limit({ key: branch + path })).success
  )
    throw Error("Rate limited");
  const r = await fetch(origin + "/" + branch + path, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error("Origin unavailable");
  const body = await readBounded(r);
  validateDocument(path, parseStrict(body));
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body),
  );
  const etag =
    '"' +
    Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("") +
    '"';
  const stored = new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=" + policy.retain,
      "X-Stored-At": String(Date.now()),
      "X-Config-Branch": branch,
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
    },
  });
  await caches.default.put(key, stored.clone());
  return stored;
}

function deliver(response, request, policy, age) {
  const headers = new Headers(response.headers);
  const freshness = Math.max(0, policy.fresh - Math.ceil(age));
  const stale = Math.max(
    0,
    Math.min(
      policy.swr,
      policy.fresh + policy.swr - Math.ceil(age) - freshness,
    ),
  );
  headers.set(
    "Cache-Control",
    "public, max-age=" + freshness + ", stale-while-revalidate=" + stale,
  );
  headers.delete("X-Stored-At");
  if (request.headers.get("If-None-Match") === headers.get("ETag")) {
    response.body?.cancel().catch(() => {});
    return new Response(null, { status: 304, headers });
  }
  if (request.method === "HEAD") {
    response.body?.cancel().catch(() => {});
    return new Response(null, { headers });
  }
  return new Response(response.body, { headers });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    const url = new URL(request.url);
    const path = url.pathname;
    if (!Object.hasOwn(policies, path))
      return new Response("Not found", { status: 404 });
    const branch = env.CONFIG_BRANCH;
    if (!branches.has(branch)) {
      return new Response("Invalid Worker configuration", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const policy = (branch === "development" ? developmentPolicies : policies)[
      path
    ];
    // Separate cache identities even if both environments are tested on one hostname.
    const key = new Request(url.origin + "/__config-cache/" + branch + path);
    const cached = await caches.default.match(key);
    const age =
      cached && cached.headers.has("X-Stored-At")
        ? (Date.now() - Number(cached.headers.get("X-Stored-At"))) / 1000
        : Infinity;
    if (cached && age >= 0 && age < policy.fresh)
      return deliver(cached, request, policy, age);
    if (cached && age >= 0 && age < policy.fresh + policy.swr) {
      ctx.waitUntil(
        refresh(key, branch, path, policy, env)
          .then((r) => r.body?.cancel())
          .catch(() => {}),
      );
      return deliver(cached, request, policy, age);
    }
    try {
      return deliver(
        await refresh(key, branch, path, policy, env),
        request,
        policy,
        0,
      );
    } catch {
      if (cached && age >= 0 && age < policy.retain)
        return deliver(cached, request, policy, age);
      return new Response("Configuration unavailable", {
        status: 503,
        headers: { "Cache-Control": "no-store", "Retry-After": "60" },
      });
    }
  },
};
