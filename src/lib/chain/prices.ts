import { cached, TTL } from "./cache";
import { gatePriceOf } from "./gate";

/**
 * 价格服务。
 *
 * 主源：CoinGecko 公共接口（无需 API Key，限制 ~10-30 次/分钟）。
 * 兜底：Gate.io 公共行情（部分网络环境 CoinGecko 直连不可达）。
 * 生产环境建议申请免费 Demo Key 并走 COINGECKO_API_KEY 环境变量。
 *
 * 设计原则：**价格挂了不能让整个资产页挂掉**。
 * 失败时逐级降级，稳定币永远有 $1 兜底，长尾币显示「—」。
 */

const BASE = process.env.COINGECKO_BASE || "https://api.coingecko.com/api/v3";

export interface PriceData {
  usd: number;
  change24h: number | null;
}

export type PriceMap = Record<string, PriceData>;

/** 稳定币兜底价，价格 API 不可用时用 */
const FALLBACK: Record<string, number> = {
  tether: 1,
  "usd-coin": 1,
  dai: 1,
};

export async function getPrices(ids: string[]): Promise<PriceMap> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return {};

  return cached(`prices:${unique.slice().sort().join(",")}`, TTL.price, () =>
    fetchPrices(unique),
  );
}

async function fetchPrices(ids: string[]): Promise<PriceMap> {
  const url =
    `${BASE}/simple/price?ids=${encodeURIComponent(ids.join(","))}` +
    `&vs_currencies=usd&include_24hr_change=true`;

  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      console.warn(`[prices] CoinGecko ${res.status}, 降级 Gate.io 行情`);
      return await gateFallback(ids);
    }

    const raw = (await res.json()) as Record<
      string,
      { usd?: number; usd_24h_change?: number }
    >;

    const out: PriceMap = {};
    const missing: string[] = [];
    for (const id of ids) {
      const p = raw[id];
      // API 成功但没返回某个 id 时，稳定币仍兜底
      if (p?.usd != null) {
        out[id] = { usd: p.usd, change24h: p.usd_24h_change ?? null };
      } else {
        missing.push(id);
      }
    }
    // CoinGecko 没覆盖的 id（映射差异）补一次 Gate
    if (missing.length > 0) {
      const gate = await gateFallback(missing, out);
      Object.assign(out, gate);
    }
    return out;
  } catch (err) {
    console.warn("[prices] 请求失败，降级 Gate.io 行情:", err);
    return await gateFallback(ids);
  }
}

/** Gate.io 兜底：逐 id 尝试映射交易对取价；稳定币仍 $1 兜底 */
async function gateFallback(ids: string[], into?: PriceMap): Promise<PriceMap> {
  const out: PriceMap = into ?? {};
  await Promise.all(
    ids.map(async (id) => {
      const p = await gatePriceOf(id).catch(() => null);
      if (p && p.usd > 0) {
        out[id] = { usd: p.usd, change24h: p.change24h };
      } else if (FALLBACK[id] != null) {
        out[id] = { usd: FALLBACK[id], change24h: 0 };
      }
    }),
  );
  return out;
}
