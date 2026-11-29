import type { PricingConfigStore } from "./store";
import type { PricingTablePayload, Ward, WardZoningPayload } from "./types";

export type ZoningIndex = {
  byCode: Map<string, Ward>;
  provinces: Array<{ code: string; name: string }>;
  wardsByProvince: Map<string, Array<{ code: string; name: string }>>;
};

export type ActivePricingConfig = {
  pricing: { versionId: number; payload: PricingTablePayload } | null;
  zoning: { versionId: number; payload: WardZoningPayload; index: ZoningIndex } | null;
};

export function buildZoningIndex(payload: WardZoningPayload): ZoningIndex {
  const byCode = new Map<string, Ward>();
  const provinceNames = new Map<string, string>();
  const wardsByProvince = new Map<string, Array<{ code: string; name: string }>>();
  for (const ward of payload.wards) {
    byCode.set(ward.code, ward);
    provinceNames.set(ward.provinceCode, ward.provinceName);
    const list = wardsByProvince.get(ward.provinceCode) ?? [];
    list.push({ code: ward.code, name: ward.name });
    wardsByProvince.set(ward.provinceCode, list);
  }
  for (const list of wardsByProvince.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }
  const provinces = [...provinceNames]
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return { byCode, provinces, wardsByProvince };
}

// Version payloads are immutable, so caching by version id is always safe; the active
// version ids are re-read on every call (cheap query) so a new activation is seen at once.
const pricingCache = new Map<number, PricingTablePayload>();
const zoningCache = new Map<number, { payload: WardZoningPayload; index: ZoningIndex }>();
const CACHE_LIMIT = 4;

function remember<T>(cache: Map<number, T>, id: number, value: T) {
  cache.set(id, value);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return value;
}

export function clearActiveConfigCache() {
  pricingCache.clear();
  zoningCache.clear();
}

export async function loadActivePricingConfig(store: PricingConfigStore): Promise<ActivePricingConfig> {
  const active = await store.activeVersionIds();
  const pricingId = active.find((row) => row.kind === "pricing_table")?.id;
  const zoningId = active.find((row) => row.kind === "ward_zoning")?.id;

  const loadPayload = async (id: number) => {
    const row = await store.findById(id);
    return row ? JSON.parse(row.payloadJson) : null;
  };

  let pricing: ActivePricingConfig["pricing"] = null;
  if (pricingId !== undefined) {
    const payload =
      pricingCache.get(pricingId) ??
      remember(pricingCache, pricingId, (await loadPayload(pricingId)) as PricingTablePayload);
    if (payload) pricing = { versionId: pricingId, payload };
  }

  let zoning: ActivePricingConfig["zoning"] = null;
  if (zoningId !== undefined) {
    let cached = zoningCache.get(zoningId);
    if (!cached) {
      const payload = (await loadPayload(zoningId)) as WardZoningPayload | null;
      if (payload) cached = remember(zoningCache, zoningId, { payload, index: buildZoningIndex(payload) });
    }
    if (cached) zoning = { versionId: zoningId, ...cached };
  }

  return { pricing, zoning };
}
