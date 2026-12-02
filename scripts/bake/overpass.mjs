// Overpass client with mirror fallback and retries. Overpass is slow/at capacity at times (D-7),
// so we try a fast mirror first and fall back to the others.
import { fetchRetry } from "./common.mjs";

export const MIRRORS = (process.env.OVERPASS_URLS || [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
].join(",")).split(",");

export async function overpass(query) {
  let lastErr;
  for (const url of MIRRORS) {
    try {
      const res = await fetchRetry(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
      }, { tries: 3, timeoutMs: 200000, label: url });
      const j = await res.json();
      if (!Array.isArray(j.elements)) throw new Error("no elements in response");
      if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(`remark: ${j.remark}`);
      return { url, osmBase: j.osm3s?.timestamp_osm_base ?? null, elements: j.elements };
    } catch (e) {
      lastErr = e;
      console.warn(`overpass ${url} failed: ${e.message}`);
    }
  }
  throw lastErr;
}
