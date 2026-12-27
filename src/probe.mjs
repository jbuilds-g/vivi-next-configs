// Smoke-test helper for authorized test media; a 206 alone is not verification of n.
export function isMediaUrl(value) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      u.hostname.endsWith(".googlevideo.com") &&
      u.pathname === "/videoplayback" &&
      !u.username &&
      !u.password &&
      !u.port
    );
  } catch {
    return false;
  }
}
export async function probeMedia(url, fetcher = fetch) {
  if (!isMediaUrl(url)) throw Error("Unsupported media origin");
  const response = await fetcher(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { Range: "bytes=0-0", "Accept-Encoding": "identity" },
  });
  try {
    if (
      response.status !== 206 ||
      !/^bytes 0-0\/[1-9]\d*$/.test(
        response.headers.get("content-range") ?? "",
      ) ||
      !response.headers.get("content-type")?.startsWith("audio/") ||
      !response.body
    )
      return false;
    const reader = response.body.getReader();
    try {
      const first = await reader.read();
      return (
        !first.done &&
        first.value.byteLength === 1 &&
        (await reader.read()).done
      );
    } finally {
      await reader.cancel().catch(() => {});
    }
  } finally {
    if (!response.bodyUsed) await response.body?.cancel().catch(() => {});
  }
}
