import { createPublicClient, http, formatUnits, parseAbiItem, type Address } from "viem";
import { CHAINS, CHAIN_BY_KEY } from "./chains";
import { cached, TTL } from "./cache";
import { getPrices } from "./prices";
import { fetchGateTickers } from "./gate";

/**
 * Radar 数据层 —— 三个信号源：
 *
 * 1. 市场热度（CoinGecko /search/trending）：当前讨论度最高的币
 * 2. 市场异动（CoinGecko /coins/markets）：24h 涨跌幅榜（市值 Top 100 内）；
 *    CoinGecko 不可达时降级 Gate.io 主流交易对涨跌榜
 * 3. 链上脉搏（直接读取最新区块）：
 *    最新块高 / 交易数 / 块时间 / Base Fee /
 *    原生币大额转账 + 主流 ERC-20 Transfer 事件扫描（鲸鱼雷达）
 *
 * 前两个是市场数据，第三个直接来自区块链本身，不经过第三方数据服务。
 */

const CG_BASE = process.env.COINGECKO_BASE || "https://api.coingecko.com/api/v3";

/* ---------------- 1. 市场热度 ---------------- */

export interface TrendingCoin {
  id: string;
  name: string;
  symbol: string;
  marketCapRank: number | null;
  priceUsd: number | null;
  change24h: number | null;
}

export async function getTrending(): Promise<TrendingCoin[]> {
  return cached("radar:trending", 120_000, async () => {
    const res = await fetch(`${CG_BASE}/search/trending`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return [];

    const raw = (await res.json()) as {
      coins?: Array<{
        item: {
          id: string;
          name: string;
          symbol: string;
          market_cap_rank?: number | null;
          data?: {
            price?: number | string;
            price_change_percentage_24h?: { usd?: number } | number;
          };
        };
      }>;
    };

    return (raw.coins ?? []).slice(0, 7).map(({ item }) => {
      // trending 接口的 price 有时是 "$1,234.56" 这种带符号字符串，做防御
      const priceRaw = item.data?.price;
      const priceUsd =
        typeof priceRaw === "number"
          ? priceRaw
          : priceRaw != null
            ? parseFloat(String(priceRaw).replace(/[^0-9.\-]/g, ""))
            : null;

      const chg = item.data?.price_change_percentage_24h;
      const change24h =
        typeof chg === "number" ? chg : (chg?.usd ?? null);

      return {
        id: item.id,
        name: item.name,
        symbol: item.symbol,
        marketCapRank: item.market_cap_rank ?? null,
        priceUsd: Number.isFinite(priceUsd) ? priceUsd : null,
        change24h,
      } satisfies TrendingCoin;
    });
  });
}

/* ---------------- 2. 市场异动 ---------------- */

export interface MoverCoin {
  id: string;
  symbol: string;
  name: string;
  priceUsd: number;
  change24h: number;
  marketCapUsd: number | null;
}

export async function getMovers(): Promise<{
  gainers: MoverCoin[];
  losers: MoverCoin[];
}> {
  return cached("radar:movers", 60_000, async () => {
    try {
      const res = await fetch(
        `${CG_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc` +
          `&per_page=100&page=1&price_change_percentage=24h`,
        {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (res.ok) {
        const raw = (await res.json()) as Array<{
          id: string;
          symbol: string;
          name: string;
          current_price: number;
          market_cap: number | null;
          price_change_percentage_24h: number | null;
        }>;

        const withChange = raw
          .filter((c) => c.price_change_percentage_24h != null)
          .map(
            (c): MoverCoin => ({
              id: c.id,
              symbol: c.symbol.toUpperCase(),
              name: c.name,
              priceUsd: c.current_price,
              change24h: c.price_change_percentage_24h!,
              marketCapUsd: c.market_cap ?? null,
            }),
          );

        const gainers = [...withChange]
          .sort((a, b) => b.change24h - a.change24h)
          .slice(0, 6);
        const losers = [...withChange]
          .sort((a, b) => a.change24h - b.change24h)
          .slice(0, 6);
        if (gainers.length > 0 || losers.length > 0) {
          return { gainers, losers };
        }
      }
    } catch {
      /* CoinGecko 不可达 → Gate 兜底 */
    }
    return gateMovers();
  });
}

/** CoinGecko 不可达时的涨跌榜兜底：Gate.io 主流 USDT 交易对按 24h 涨跌排序 */
const GATE_MAJOR_PAIRS = [
  "BTC_USDT", "ETH_USDT", "SOL_USDT", "BNB_USDT", "XRP_USDT", "DOGE_USDT",
  "ADA_USDT", "AVAX_USDT", "LINK_USDT", "UNI_USDT", "AAVE_USDT", "PEPE_USDT",
  "ARB_USDT", "OP_USDT", "SUI_USDT", "APT_USDT", "NEAR_USDT", "INJ_USDT",
  "LTC_USDT", "DOT_USDT", "TRX_USDT", "TON_USDT", "CAKE_USDT", "GMX_USDT",
  "WLD_USDT", "SEI_USDT", "FIL_USDT", "ATOM_USDT", "ETC_USDT", "TIA_USDT",
];

async function gateMovers(): Promise<{ gainers: MoverCoin[]; losers: MoverCoin[] }> {
  const tickers = await fetchGateTickers();
  if (!tickers) return { gainers: [], losers: [] };
  const major = tickers
    .filter((t) => GATE_MAJOR_PAIRS.includes(t.currencyPair) && t.quoteVolumeUsd > 500_000)
    .map((t): MoverCoin => ({
      id: t.currencyPair.toLowerCase(),
      symbol: t.currencyPair.replace("_USDT", ""),
      name: t.currencyPair.replace("_USDT", ""),
      priceUsd: t.last,
      change24h: t.changePercentage,
      marketCapUsd: null,
    }));
  const gainers = [...major].sort((a, b) => b.change24h - a.change24h).slice(0, 6);
  const losers = [...major].sort((a, b) => a.change24h - b.change24h).slice(0, 6);
  return { gainers, losers };
}

/* ---------------- 3. 链上脉搏（鲸鱼雷达） ---------------- */

export interface WhaleTx {
  hash: `0x${string}`;
  from: Address;
  to: Address;
  /** 原生币数量（已格式化） */
  valueNative: number;
}

/** ERC-20 大额转账（Transfer 事件索引） */
export interface Erc20WhaleTx {
  hash: `0x${string}`;
  /** 代币合约地址 */
  tokenAddress: Address;
  tokenSymbol: string;
  from: Address;
  to: Address;
  /** 代币数量（按 decimals 格式化） */
  amount: number;
  /** USD 价值（价格源不可达时为 null） */
  usdValue: number | null;
  logIndex: number;
}

export interface OnchainPulse {
  chainKey: string;
  chainName: string;
  nativeSymbol: string;
  blockNumber: number;
  blockTimeSec: number;
  txCount: number;
  baseFeeGwei: number;
  gasUsedRatio: number;
  whaleTxs: WhaleTx[];
  /** 主流 ERC-20 Transfer 事件里的大额转账（P2 接入） */
  erc20Whales: Erc20WhaleTx[];
  fetchedAt: string;
}

/** 鲸鱼阈值：value 超过它就上榜 */
const WHALE_THRESHOLD: Record<string, number> = {
  ethereum: 50,
  base: 20,
  arbitrum: 20,
  optimism: 20,
  bnb: 100,
};

/**
 * ERC-20 Transfer 事件监视清单：主流代币 + USD 入榜阈值。
 * 无法全链扫描所有代币（公共 RPC getLogs 范围/成本限制），
 * 与代币清单同理：精选主流资产，真实事件、真实阈值。
 */
const ERC20_WATCH: Record<
  string,
  Array<{ address: Address; symbol: string; coingeckoId: string; decimals: number; thresholdUsd: number }>
> = {
  ethereum: [
    { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", symbol: "USDT", coingeckoId: "tether", decimals: 6, thresholdUsd: 1_000_000 },
    { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", symbol: "USDC", coingeckoId: "usd-coin", decimals: 6, thresholdUsd: 1_000_000 },
    { address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", symbol: "WETH", coingeckoId: "weth", decimals: 18, thresholdUsd: 200_000 },
    { address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", symbol: "WBTC", coingeckoId: "wrapped-bitcoin", decimals: 8, thresholdUsd: 1_000_000 },
    { address: "0x6B175474E89094C44Da98b954EedeAC495271d0F", symbol: "DAI", coingeckoId: "dai", decimals: 18, thresholdUsd: 1_000_000 },
  ],
  bnb: [
    { address: "0x55d398326f99059fF775485246999027B3197955", symbol: "USDT", coingeckoId: "tether", decimals: 18, thresholdUsd: 1_000_000 },
    { address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", symbol: "USDC", coingeckoId: "usd-coin", decimals: 18, thresholdUsd: 1_000_000 },
    { address: "0x2170Ed0880ac9A755fd29B2688956BD959F933F8", symbol: "ETH", coingeckoId: "weth", decimals: 18, thresholdUsd: 300_000 },
  ],
  base: [
    { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", coingeckoId: "usd-coin", decimals: 6, thresholdUsd: 250_000 },
    { address: "0x4200000000000000000000000000000000000006", symbol: "WETH", coingeckoId: "weth", decimals: 18, thresholdUsd: 100_000 },
  ],
  arbitrum: [
    { address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", symbol: "USDC", coingeckoId: "usd-coin", decimals: 6, thresholdUsd: 500_000 },
    { address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", symbol: "USDT", coingeckoId: "tether", decimals: 6, thresholdUsd: 500_000 },
    { address: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", symbol: "WETH", coingeckoId: "weth", decimals: 18, thresholdUsd: 100_000 },
    { address: "0x912CE59144191C1204E64559FE8253a0e49E6548", symbol: "ARB", coingeckoId: "arbitrum", decimals: 18, thresholdUsd: 100_000 },
  ],
  optimism: [
    { address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", symbol: "USDC", coingeckoId: "usd-coin", decimals: 6, thresholdUsd: 250_000 },
    { address: "0x4200000000000000000000000000000000000006", symbol: "WETH", coingeckoId: "weth", decimals: 18, thresholdUsd: 100_000 },
    { address: "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58", symbol: "USDT", coingeckoId: "tether", decimals: 6, thresholdUsd: 250_000 },
  ],
};

const TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

/** 扫描最近 5 个块的 ERC-20 Transfer 事件，按 USD 阈值过滤出大额转账 */
async function scanErc20Whales(
  chainKey: string,
  client: ReturnType<typeof createPublicClient>,
  latestBlock: bigint,
): Promise<Erc20WhaleTx[]> {
  const watch = ERC20_WATCH[chainKey];
  if (!watch || watch.length === 0) return [];

  const ids = [...new Set(watch.map((t) => t.coingeckoId))];
  const prices = await getPrices(ids);

  const fromBlock = latestBlock - 4n > 0n ? latestBlock - 4n : latestBlock;
  const logs = await client.getLogs({
    address: watch.map((t) => t.address),
    event: TRANSFER_EVENT,
    fromBlock,
    toBlock: latestBlock,
  });

  const out: Erc20WhaleTx[] = [];
  for (const log of logs) {
    const token = watch.find(
      (t) => t.address.toLowerCase() === log.address.toLowerCase(),
    );
    const rawValue = log.args.value;
    if (!token || rawValue == null) continue;

    const amount = Number(formatUnits(rawValue, token.decimals));
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const usd = prices[token.coingeckoId]?.usd;
    const usdValue = usd != null ? amount * usd : null;
    // 价格不可达时按稳定币 $1 保守处理，其余跳过（宁可少报不虚报）
    const effectiveUsd = usdValue ?? (token.coingeckoId === "tether" || token.coingeckoId === "usd-coin" || token.coingeckoId === "dai" ? amount : null);
    if (effectiveUsd == null || effectiveUsd < token.thresholdUsd) continue;

    out.push({
      hash: log.transactionHash,
      tokenAddress: log.address,
      tokenSymbol: token.symbol,
      from: log.args.from as Address,
      to: log.args.to as Address,
      amount,
      usdValue,
      logIndex: log.logIndex,
    });
  }
  return out.sort((a, b) => (b.usdValue ?? 0) - (a.usdValue ?? 0)).slice(0, 6);
}

export async function getOnchainPulse(
  chainKey: string,
): Promise<OnchainPulse> {
  const cfg = CHAIN_BY_KEY.get(chainKey);
  if (!cfg) throw new Error(`不支持的链: ${chainKey}`);

  return cached(`radar:pulse:${chainKey}`, TTL.balance, async () => {
    const client = createPublicClient({
      chain: cfg.chain,
      transport: http(cfg.rpcUrl),
    });

    // 最新块（含全部交易）
    const latest = await client.getBlock({ includeTransactions: true });
    const prev = await client.getBlock({
      blockNumber: latest.number - 1n,
    });

    const blockTimeSec = Number(latest.timestamp - prev.timestamp) || 12;

    // 大额转账：从真实区块交易里捞
    const threshold = WHALE_THRESHOLD[chainKey] ?? 20;
    const whaleTxs: WhaleTx[] = latest.transactions
      .filter((tx) => tx.to !== null && tx.value > 0n)
      .map((tx) => ({
        hash: tx.hash,
        from: tx.from as Address,
        to: tx.to as Address,
        valueNative: Number(formatUnits(tx.value, 18)),
      }))
      .filter((tx) => tx.valueNative >= threshold)
      .sort((a, b) => b.valueNative - a.valueNative)
      .slice(0, 8);

    const baseFeeGwei = latest.baseFeePerGas
      ? Number(formatUnits(latest.baseFeePerGas, 9))
      : 0;

    const gasUsedRatio =
      latest.gasLimit > 0n
        ? Number((latest.gasUsed * 10_000n) / latest.gasLimit) / 100
        : 0;

    // ERC-20 Transfer 事件扫描（失败静默降级：原生币鲸鱼照常返回）
    const erc20Whales = await scanErc20Whales(cfg.key, client, latest.number).catch(
      (err) => {
        console.warn(`[radar] ERC-20 whale scan failed on ${cfg.key}:`, err);
        return [] as Erc20WhaleTx[];
      },
    );

    return {
      chainKey: cfg.key,
      chainName: cfg.name,
      nativeSymbol: cfg.nativeSymbol,
      blockNumber: Number(latest.number),
      blockTimeSec,
      txCount: latest.transactions.length,
      baseFeeGwei,
      gasUsedRatio,
      whaleTxs,
      erc20Whales,
      fetchedAt: new Date().toISOString(),
    } satisfies OnchainPulse;
  });
}

/* ---------------- 组合接口（一次给市场全景） ---------------- */

export interface MarketPulse {
  trending: TrendingCoin[];
  gainers: MoverCoin[];
  losers: MoverCoin[];
}

export async function getMarketPulse(): Promise<MarketPulse> {
  const [trending, movers] = await Promise.all([
    getTrending().catch(() => [] as TrendingCoin[]),
    getMovers().catch(() => ({ gainers: [], losers: [] })),
  ]);
  return { trending, gainers: movers.gainers, losers: movers.losers };
}

/** 前端展示用的区块浏览器映射 */
export function explorerUrlOf(chainKey: string): string {
  const urls: Record<string, string> = {
    ethereum: "https://etherscan.io",
    base: "https://basescan.org",
    arbitrum: "https://arbiscan.io",
    optimism: "https://optimistic.etherscan.io",
    bnb: "https://bscscan.com",
  };
  return urls[chainKey] ?? "https://etherscan.io";
}

export { CHAINS };
