import { cached } from "./cache";

/**
 * Gate.io 行情兜底源。
 *
 * 背景：CoinGecko 在部分网络环境不可达（直连被拦截），而主网数据不能停摆。
 * Gate.io 公共行情接口无需 Key、返回全量现货 ticker（含 24h 涨跌与成交量），
 * 作为价格与涨跌榜的降级数据源——失败时依然诚实降级，不打假数据。
 *
 * 全量 ticker 约 2000+ 条，进程内缓存 60s，一次拉取多方共用。
 */

const GATE_BASE = "https://api.gateio.ws/api/v4/spot/tickers";

export interface GateTicker {
  currencyPair: string;
  last: number;
  changePercentage: number;
  quoteVolumeUsd: number;
}

/** CoinGecko id → Gate 交易对（无映射的 id 走稳定币/无价降级） */
export const GATE_PAIR_BY_ID: Record<string, string> = {
  ethereum: "ETH_USDT",
  weth: "ETH_USDT",
  "wrapped-bitcoin": "BTC_USDT",
  "coinbase-wrapped-btc": "BTC_USDT",
  "binance-wrapped-btc": "BTC_USDT",
  "usd-coin": "USDC_USDT",
  tether: "USDT_USDT",
  binancecoin: "BNB_USDT",
  uniswap: "UNI_USDT",
  chainlink: "LINK_USDT",
  aave: "AAVE_USDT",
  pepe: "PEPE_USDT",
  arbitrum: "ARB_USDT",
  optimism: "OP_USDT",
  gmx: "GMX_USDT",
  "aerodrome-finance": "AERO_USDT",
  "degen-base": "DEGEN_USDT",
  "pancakeswap-token": "CAKE_USDT",
  solana: "SOL_USDT",
};

/** 全量 ticker（60s 缓存），失败返回 null 由调用方降级 */
export async function fetchGateTickers(): Promise<GateTicker[] | null> {
  return cached("gate:tickers", 60_000, async () => {
    const res = await fetch(GATE_BASE, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as Array<{
      currency_pair: string;
      last: string;
      change_percentage: string;
      quote_volume: string;
    }>;
    return raw.map((t) => ({
      currencyPair: t.currency_pair,
      last: parseFloat(t.last) || 0,
      changePercentage: parseFloat(t.change_percentage) || 0,
      quoteVolumeUsd: parseFloat(t.quote_volume) || 0,
    }));
  });
}

/** 按 CoinGecko id 取价格（Gate 兜底），找不到返回 null */
export async function gatePriceOf(coingeckoId: string): Promise<{ usd: number; change24h: number } | null> {
  const pair = GATE_PAIR_BY_ID[coingeckoId];
  if (!pair) return null;
  const tickers = await fetchGateTickers();
  if (!tickers) return null;
  const t = tickers.find((t) => t.currencyPair === pair);
  if (!t || t.last <= 0) return null;
  return { usd: t.last, change24h: t.changePercentage };
}
