/**
 * 真实行情源：DexScreener 公开 API（免费、无 key）
 *
 * 候选发现思路（DexScreener 没有官方「新对子」端点，用组合拳）：
 * 1. /token-boosts/latest/v1  正在加热推的代币（meme 活跃度最好的代理）
 * 2. /token-profiles/latest/v1 最近更新资料的代币
 * 3. 不足时 /latest/dex/search?q=base 兜底
 * → 过滤 chainId=base → 批量 /tokens/v1/base/{addresses}（≤30/次）拿行情
 *
 * 服务端专用（走 cache.ts 统一限速），浏览器永远不直连 DexScreener：
 * 页面只请求 /api/terminal/market。
 *
 * 注意：本文件在大陆网络环境直连不通（实测超时）——这是「本地开发
 * 自动降级演示数据」的原因，生产（Vercel 美区）不受影响。
 */

import { cached } from "@/lib/chain/cache";
import { scoutGate } from "./rules";
import type { MarketSnapshot, PairMeta } from "./types";

const DEX = "https://api.dexscreener.com";
const CHAIN = "base";
const TIMEOUT = 6_000;

/** DexScreener pair 响应里我们关心的字段（宽松类型，缺字段兜 null） */
interface DexPair {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  baseToken?: { address?: string; symbol?: string; name?: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: { h1?: number; h24?: number };
  txns?: { h1?: { buys?: number; sells?: number } };
  priceChange?: { m5?: number; h1?: number; h24?: number };
  marketCap?: number;
  fdv?: number;
  pairCreatedAt?: number;
}

function toMeta(p: DexPair): PairMeta | null {
  const tokenAddress = p.baseToken?.address;
  if (!tokenAddress || !p.pairAddress) return null;
  const price = p.priceUsd != null ? parseFloat(p.priceUsd) : NaN;
  return {
    chainId: p.chainId ?? CHAIN,
    tokenAddress,
    pairAddress: p.pairAddress,
    symbol: p.baseToken?.symbol ?? "???",
    name: p.baseToken?.name ?? "",
    priceUsd: Number.isFinite(price) ? price : null,
    liquidityUsd: p.liquidity?.usd ?? null,
    volumeH1: p.volume?.h1 ?? null,
    volumeH24: p.volume?.h24 ?? null,
    txnsH1Buys: p.txns?.h1?.buys ?? null,
    txnsH1Sells: p.txns?.h1?.sells ?? null,
    changeM5: p.priceChange?.m5 ?? null,
    changeH1: p.priceChange?.h1 ?? null,
    changeH24: p.priceChange?.h24 ?? null,
    mcapUsd: p.marketCap ?? p.fdv ?? null,
    pairCreatedAtMs: p.pairCreatedAt ?? null,
    dexId: p.dexId,
  };
}

async function dexFetch(path: string): Promise<unknown> {
  const res = await fetch(`${DEX}${path}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new Error(`dexscreener ${path} → ${res.status}`);
  return res.json();
}

/** 发现候选 token 地址（boosts + profiles，不足用 search 兜底） */
async function discoverAddresses(): Promise<string[]> {
  return cached("terminal:dex:addresses", 45_000, async () => {
    const addrs = new Set<string>();

    const [boosts, profiles] = await Promise.allSettled([
      dexFetch("/token-boosts/latest/v1") as Promise<Array<{ chainId?: string; tokenAddress?: string }>>,
      dexFetch("/token-profiles/latest/v1") as Promise<Array<{ chainId?: string; tokenAddress?: string }>>,
    ]);
    if (boosts.status === "fulfilled" && Array.isArray(boosts.value)) {
      for (const it of boosts.value) {
        if (it.chainId === CHAIN && it.tokenAddress) addrs.add(it.tokenAddress);
      }
    }
    if (profiles.status === "fulfilled" && Array.isArray(profiles.value)) {
      for (const it of profiles.value) {
        if (it.chainId === CHAIN && it.tokenAddress) addrs.add(it.tokenAddress);
      }
    }

    const anyDiscoveryOk =
      boosts.status === "fulfilled" || profiles.status === "fulfilled";
    if (addrs.size < 8 && anyDiscoveryOk) {
      try {
        const search = (await dexFetch("/latest/dex/search?q=base")) as {
          pairs?: DexPair[];
        };
        for (const p of search.pairs ?? []) {
          if (p.chainId === CHAIN && p.baseToken?.address) {
            addrs.add(p.baseToken.address);
          }
        }
      } catch {
        // search 失败不致命，有多少用多少
      }
    }

    // 发现端点全挂（网络不通的典型信号）：立刻失败进熔断，
    // 不再白等 search 兜底的第二个超时
    if (addrs.size === 0 && !anyDiscoveryOk) {
      throw new Error("dexscreener: discovery endpoints unreachable");
    }

    return Array.from(addrs).slice(0, 30);
  });
}

async function fetchPairs(addresses: string[]): Promise<DexPair[]> {
  if (addresses.length === 0) return [];
  const data = (await dexFetch(`/tokens/v1/${CHAIN}/${addresses.join(",")}`)) as DexPair[];
  return Array.isArray(data) ? data : [];
}

/** 候选列表：每个 token 取流动性最好的一条 pair，SCOUT 门槛预筛后取 8 */
async function fetchCandidates(): Promise<PairMeta[]> {
  return cached("terminal:dex:candidates", 30_000, async () => {
    const addresses = await discoverAddresses();
    const pairs = await fetchPairs(addresses);
    const now = Date.now();

    const bestByToken = new Map<string, DexPair>();
    for (const p of pairs) {
      const addr = p.baseToken?.address;
      if (!addr) continue;
      const cur = bestByToken.get(addr);
      if (!cur || (p.liquidity?.usd ?? 0) > (cur.liquidity?.usd ?? 0)) {
        bestByToken.set(addr, p);
      }
    }

    return Array.from(bestByToken.values())
      .map(toMeta)
      .filter((m): m is PairMeta => m != null)
      .filter((m) => scoutGate(m, now))
      .sort((a, b) => (b.volumeH1 ?? 0) - (a.volumeH1 ?? 0))
      .slice(0, 8);
  });
}

/** 持仓代币最新价（短缓存） */
async function fetchQuotes(held: string[]): Promise<Record<string, number>> {
  if (held.length === 0) return {};
  const key = held.map((a) => a.toLowerCase()).sort().join(",");
  return cached(`terminal:dex:quotes:${key}`, 10_000, async () => {
    const pairs = await fetchPairs(held);
    const best = new Map<string, number>();
    for (const p of pairs) {
      const addr = p.baseToken?.address?.toLowerCase();
      const price = p.priceUsd != null ? parseFloat(p.priceUsd) : NaN;
      if (!addr || !Number.isFinite(price)) continue;
      if (!best.has(addr) || p.liquidity?.usd) best.set(addr, price);
    }
    return Object.fromEntries(best);
  });
}

/**
 * 失败熔断：上游不可达时（本地被墙 / 上游故障），不要每轮 tick 都傻等
 * 8s 超时——失败一次后冷却 5 分钟，期间立即抛错让客户端走演示源；
 * 冷却结束后重试一次（网络恢复 / Vercel 上 DexScreener 本来就通）。
 */
let downUntil = 0;
const DOWN_COOLDOWN_MS = 5 * 60_000;

export async function fetchDexMarket(held: string[]): Promise<MarketSnapshot> {
  if (Date.now() < downUntil) {
    // 熔断中：不等待、不刷日志，直接让客户端降级（上次失败已打过日志）
    throw new Error(
      `dexscreener: circuit open until ${new Date(downUntil).toISOString().slice(11, 19)}`,
    );
  }
  try {
    const [candidates, quotes] = await Promise.all([
      fetchCandidates(),
      fetchQuotes(held.map((a) => a.toLowerCase())),
    ]);
    // 候选为空视为上游故障（发现端点全挂/被墙）：抛错让路由返回 502，
    // 客户端据此降级演示源——宁可明示降级，不给一个「看起来活着其实死了」的页面
    if (candidates.length === 0) {
      throw new Error("dexscreener: no candidates (upstream unreachable or empty)");
    }
    downUntil = 0;
    return { source: "dexscreener", fetchedAt: Date.now(), candidates, quotes };
  } catch (error) {
    downUntil = Date.now() + DOWN_COOLDOWN_MS;
    const reason = error instanceof Error ? error.message : String(error);
    console.log(
      `[terminal/market] DexScreener 不可达（${reason.slice(0, 80)}）· 客户端已自动降级演示源 · ${DOWN_COOLDOWN_MS / 60_000} 分钟后重试真实源`,
    );
    throw error;
  }
}
