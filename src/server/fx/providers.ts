import "server-only";

export interface FxQuote { base: string; at: Date; rates: Record<string, number> }
export interface FxProvider { name: string; latest(base: string): Promise<FxQuote> }

async function getJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Rate provider answered ${res.status}`);
  const body = (await res.json()) as Record<string, unknown>;
  if (body.result !== "success") throw new Error(`Rate provider error: ${String(body["error-type"] ?? "unknown")}`);
  return body;
}

/** ExchangeRate-API v6 (paid or free key). */
export const exchangeRateApi = (key: string): FxProvider => ({
  name: "exchangerate_api",
  async latest(base) {
    const b = await getJson(`https://v6.exchangerate-api.com/v6/${encodeURIComponent(key)}/latest/${base}`);
    return { base, at: new Date(Number(b.time_last_update_unix) * 1000), rates: b.conversion_rates as Record<string, number> };
  },
});

/** ExchangeRate-API open access: no key, daily updates, attribution required on pages that show these rates. */
export const openErApi = (): FxProvider => ({
  name: "open_er_api",
  async latest(base) {
    const b = await getJson(`https://open.er-api.com/v6/latest/${base}`);
    return { base, at: new Date(Number(b.time_last_update_unix) * 1000), rates: b.rates as Record<string, number> };
  },
});

let override: FxProvider | null | undefined;
export const setFxProvider = (p: FxProvider | null | undefined) => void (override = p);

/** The configured provider, or null for "manual" (or a missing key). */
export function fxProvider(name: string): FxProvider | null {
  if (override !== undefined) return override;
  if (name === "exchangerate_api") return process.env.EXCHANGERATE_API_KEY ? exchangeRateApi(process.env.EXCHANGERATE_API_KEY) : null;
  if (name === "open_er_api") return openErApi();
  return null;
}
