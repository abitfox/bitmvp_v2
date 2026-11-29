/* BitMVP 演示数据层（P0 终端样张与面板占位统一出口）
 * P1 换真实数据时只改这一层：portfolio/gas/signals 各自替换为 API 取数 */

export const DEMO_ADDRESS = "vitalik.eth";

export interface DemoHolding {
  symbol: string;
  chain: string;
  amount: string;
  usd: number;
  chg24h: number;
}

export const DEMO_HOLDINGS: DemoHolding[] = [
  { symbol: "ETH", chain: "Ethereum", amount: "212.40", usd: 731_762, chg24h: 2.41 },
  { symbol: "USDC", chain: "Ethereum", amount: "88,400", usd: 88_400, chg24h: 0.01 },
  { symbol: "stETH", chain: "Ethereum", amount: "54.20", usd: 186_829, chg24h: 2.38 },
  { symbol: "BNB", chain: "BNB Chain", amount: "210.00", usd: 128_940, chg24h: -1.12 },
  { symbol: "USDT", chain: "BNB Chain", amount: "42,000", usd: 42_000, chg24h: -0.02 },
  { symbol: "AAVE", chain: "Base", amount: "380.00", usd: 45_672, chg24h: 5.87 },
];

export const DEMO_TOTAL_USD = 1_223_603;

export const DEMO_CHAINS = [
  { key: "ethereum", label: "Ethereum", pct: 82.4, ok: true },
  { key: "bnb", label: "BNB Chain", pct: 14.0, ok: true },
  { key: "base", label: "Base", pct: 3.6, ok: true },
  { key: "arbitrum", label: "Arbitrum", pct: 0.0, ok: true },
  { key: "optimism", label: "Optimism", pct: 0.0, ok: false },
];

export function demoGas() {
  return {
    baseFee: 14.2 + Math.random() * 4,
    slow: 12.1,
    normal: 15.4,
    fast: 21.8,
    suggestion: "NORMAL · 常规窗口，适合挂单执行",
  };
}

export function demoSignals() {
  return [
    { tone: "warning" as const, text: `WHALE · 2,400 ETH 自 0x8f...3a21 转入 Binance 热钱包` },
    { tone: "error" as const, text: `APPROVAL · 0x5c...9d02 对 USDC 授予无限授权（风险）` },
    { tone: "system" as const, text: `NEW POOL · ETH/USDC 0.05% 池部署于 Base，TVL 1.2M` },
    { tone: "success" as const, text: `SWEEP · 0x71...4e88 分 6 笔共吸筹 812 AAVE` },
    { tone: "system" as const, text: `BLOCK · #22,187,4xx · gasUsedRatio 0.61 · 拥堵正常` },
  ];
}
