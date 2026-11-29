"use client";

/**
 * 客户端实时数据层（P1）：统一出口，面板与终端命令共用。
 * 全部走 v2 自带的 /api 路由（服务端统一缓存与容错），不直连节点。
 * 失败时返回 null 由调用方诚实降级——不打假数据。
 */

import { useEffect, useState } from "react";
import { getAccount } from "wagmi/actions";
import { wagmiConfig } from "@/lib/wagmi";

/** 游客演示地址（真实链上数据，非模拟）：vitalik.eth */
export const GUEST_ADDRESS = "vitalik.eth";

export type PortfolioSnapshot = import("@/lib/chain/portfolio").PortfolioSnapshot;
export type OnchainPulse = import("@/lib/chain/radar").OnchainPulse;
export type MarketPulse = import("@/lib/chain/radar").MarketPulse;
export type SwapQuote = import("@/lib/chain/swap").SwapQuote;
export type AllowanceReport = import("@/lib/chain/security").AllowanceReport;

/** 当前操作员地址：已连接钱包用真地址，游客用 vitalik.eth */
export function operatorAddress(): string {
  try {
    const acc = getAccount(wagmiConfig);
    if (acc.address) return acc.address;
  } catch {
    /* SSR/未初始化时忽略 */
  }
  return GUEST_ADDRESS;
}

/** 最近一次轻量 API 往返延迟（客户端→服务端→RPC→客户端）；>8s 的重聚合（多链 portfolio）不计入，避免污染读数 */
let lastRpcLatencyMs = 0;
export function getLastRpcLatency(): number {
  return lastRpcLatencyMs;
}

async function getJson<T>(url: string, timeoutMs = 20000): Promise<T | null> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
    if (!json.ok || json.data == null) return null;
    const elapsed = Date.now() - t0;
    if (elapsed < 8000) lastRpcLatencyMs = elapsed;
    return json.data;
  } catch {
    return null;
  }
}

/** 多链资产快照（首次跨 6 链 Multicall 较慢，超时放宽到 45s） */
export function fetchPortfolio(address: string): Promise<PortfolioSnapshot | null> {
  return getJson<PortfolioSnapshot>(`/api/portfolio/${encodeURIComponent(address)}`, 45000);
}

/** 单链脉搏（区块高 / gas / 原生币鲸鱼转账） */
export function fetchPulse(chainKey = "ethereum"): Promise<OnchainPulse | null> {
  return getJson<OnchainPulse>(`/api/radar/onchain?chainKey=${chainKey}`);
}

/** 市场热度（trending + gainers/losers） */
export function fetchMarket(): Promise<MarketPulse | null> {
  return getJson<MarketPulse>("/api/radar/market");
}

/** 从 toToken 推断报价链（v2 简化路由：符号 → 默认链） */
const SYMBOL_CHAIN: Record<string, string> = {
  ETH: "ethereum",
  WETH: "ethereum",
  STETH: "ethereum",
  USDC: "ethereum",
  USDT: "ethereum",
  DAI: "ethereum",
  AAVE: "ethereum",
  UNI: "ethereum",
  BNB: "bnb",
  CAKE: "bnb",
  WBNB: "bnb",
};

export function chainForSymbol(symbol: string): string {
  return SYMBOL_CHAIN[symbol.toUpperCase()] ?? "ethereum";
}

/** V3 报价 */
export function fetchQuote(
  chainKey: string,
  fromTokenSymbol: string,
  toTokenSymbol: string,
  fromAmount: number,
  slippageBps = 50,
): Promise<SwapQuote | null> {
  const qs = new URLSearchParams({
    chainKey,
    fromTokenSymbol,
    toTokenSymbol,
    fromAmount: String(fromAmount),
    slippageBps: String(slippageBps),
  });
  return getJson<SwapQuote>(`/api/swap/quote?${qs.toString()}`, 30000);
}

/** ERC-20 授权扫描（已知路由 spender × 持仓代币，Multicall 批量读） */
export function fetchAllowances(address: string): Promise<AllowanceReport | null> {
  return getJson<AllowanceReport>(
    `/api/security/allowances?address=${encodeURIComponent(address)}`,
    45000,
  );
}

/* ============ 面板轮询 hooks ============ */

/** 多链资产快照轮询（60s；失败 8s 快速重试，成功后回到常规间隔）——failed=true 表示最近一次取数失败 */
export function usePortfolio(address?: string, intervalMs = 60_000) {
  const [snap, setSnap] = useState<PortfolioSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let timer: number;
    const load = () =>
      fetchPortfolio(address ?? operatorAddress()).then((d) => {
        if (!alive) return;
        setSnap(d);
        setFailed(!d);
        // 失败 8s 后快速重试（首次多链 Multicall 较慢），成功回到常规间隔
        timer = window.setTimeout(load, d ? intervalMs : 8000);
      });
    load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);
  return { snap, failed };
}

/** 链上脉搏轮询（30s）：区块高 / baseFee / 块时间 / 鲸鱼转账 */
export function usePulse(chainKey = "ethereum", intervalMs = 30_000) {
  const [pulse, setPulse] = useState<OnchainPulse | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchPulse(chainKey).then((d) => {
        if (alive) setPulse(d);
      });
    load();
    const id = setInterval(load, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [chainKey, intervalMs]);
  return pulse;
}

/** 市场热度轮询（120s，CoinGecko 服务端缓存 120s） */
export function useMarket(intervalMs = 120_000) {
  const [market, setMarket] = useState<MarketPulse | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchMarket().then((d) => {
        if (alive) setMarket(d);
      });
    load();
    const id = setInterval(load, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [intervalMs]);
  return market;
}

/** 下一区块倒计时（依赖 usePulse 的 blockTimeSec 驱动，每秒回退到 0 归位） */
export function useBlockCountdown(pulse: OnchainPulse | null) {
  const [secLeft, setSecLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!pulse || !pulse.blockTimeSec) {
      setSecLeft(null);
      return;
    }
    setSecLeft(pulse.blockTimeSec);
    const id = setInterval(() => {
      setSecLeft((s) => (s == null || s <= 1 ? pulse.blockTimeSec : s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [pulse?.blockNumber, pulse?.blockTimeSec]);
  return secLeft;
}
