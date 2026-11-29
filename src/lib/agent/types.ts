/**
 * Terminal agent 引擎 · 类型定义
 *
 * 设计约束（docs/08 D3 铁律）：engine 与数据提供方全部环境无关——
 * P0 由浏览器 driver 驱动（app/terminal 页面），P1 同一份 engine
 * 搬进 Supabase Edge Function 由 cron tick 驱动，只换 driver 不换引擎。
 *
 * 真实性边界（docs/08 D4 写实契约）：
 * - 行情/规则证据/打分：真实数据（DexScreener）
 * - 成交与持仓：模拟（paper），但用真实价格 + 显式滑点模型
 */

/** 一只候选代币的行情快照（由 provider 从 DexScreener 或演示源产出） */
export interface PairMeta {
  chainId: string;
  tokenAddress: string;
  pairAddress: string;
  symbol: string;
  name: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volumeH1: number | null;
  volumeH24: number | null;
  txnsH1Buys: number | null;
  txnsH1Sells: number | null;
  /** 5m / 1h / 24h 涨跌幅（百分比） */
  changeM5: number | null;
  changeH1: number | null;
  changeH24: number | null;
  /** 市值（marketCap 优先，fdv 兜底） */
  mcapUsd: number | null;
  /** 对子创建时间（ms epoch） */
  pairCreatedAtMs: number | null;
  dexId?: string;
}

/** 一次行情拉取的完整快照：SCOUT 候选 + 持仓代币的最新价 */
export interface MarketSnapshot {
  source: "dexscreener" | "demo";
  fetchedAt: number;
  candidates: PairMeta[];
  /** tokenAddress → 最新价（用于 RISK 评估持仓） */
  quotes: Record<string, number>;
}

export type AgentName =
  | "scout"
  | "filter"
  | "analyst"
  | "executor"
  | "risk"
  | "logger"
  | "engine";

/** 事件类型——UI 日志按类型着色 */
export type EventType =
  | "scan"
  | "pass"
  | "kill"
  | "score"
  | "enter"
  | "win"
  | "loss"
  | "note"
  | "engine";

export interface AgentEvent {
  id: number;
  ts: number;
  agent: AgentName;
  type: EventType;
  symbol?: string;
  /** 人话描述，UI 直接渲染（tail -f 风格） */
  text: string;
}

/** run 配置（对应未来 DB 的 config jsonb） */
export interface RunConfig {
  label: string;
  chainLabel: string;
  startCash: number;
  /** 单笔仓位上限（占现金比例） */
  maxPositionPct: number;
  /** 止损（入场即设，不可改） */
  stopPct: number;
  /** 盈利多少后武装追踪止盈 */
  trailArmPct: number;
  /** 追踪止盈回撤宽度 */
  trailPct: number;
  /** 成交后冷却（tick 数） */
  cooldownTicks: number;
  /** 持仓代币的最大仓位占池子深度比例（写实：深度约束） */
  maxDepthPct: number;
}

export interface Position {
  tokenAddress: string;
  pairAddress: string;
  symbol: string;
  sizeUsd: number;
  entryPrice: number;
  stopPrice: number;
  trailArmed: boolean;
  highWater: number;
  openedAt: number;
  /** 入场滑点（写实快照，审计用） */
  entrySlipPct: number;
  /** 入场时的池子深度（审计快照） */
  entryLiquidityUsd: number;
  /** 价格采样（mini 图用） */
  history: Array<{ t: number; p: number }>;
}

/** FILTER 单条规则的裁决 */
export interface RuleOutcome {
  key: string;
  label: string;
  status: "pass" | "fail" | "skip";
  /** 证据值（如 "$184k"、"renounced"） */
  value: string;
}

/** ANALYST 单因子分 */
export interface AnalystFactor {
  key: string;
  label: string;
  score: number;
}

export interface AnalystResult {
  factors: AnalystFactor[];
  total: number;
}

/** 当前评估焦点——UI 三块面板（FILTER/ANALYST/管线热点）都读它 */
export interface EvalFocus {
  pair: PairMeta;
  /** 进入焦点时的阶段 */
  stage: "filter" | "analyst" | "executor";
  rules: RuleOutcome[];
  analyst: AnalystResult | null;
  /** 面板底部那条结论（KILLED · xxx / 74 ≥ 70 → 交接） */
  verdict: string;
  verdictKind: "kill" | "pass" | "enter" | "drop";
}

/** run 运行状态（全部可 JSON 序列化，方便 sessionStorage 持久化与未来入库） */
export interface RunState {
  tick: number;
  startedAt: number;
  cash: number;
  /** tokenAddress → { pair, seenTs }（上限截断防膨胀） */
  seen: Record<string, { pair: PairMeta; seenTs: number }>;
  seenCount: number;
  /** 最近发现的候选（LIVE FLOW chips） */
  recent: Array<{ pair: PairMeta; ts: number }>;
  ruleCounts: Record<string, number>;
  killedCount: number;
  scoredCount: number;
  passCount: number;
  tradesCount: number;
  wins: number;
  losses: number;
  stopsCount: number;
  worstLossUsd: number;
  bestWinUsd: number;
  realizedPnlUsd: number;
  openPosition: Position | null;
  /** 成交后的冷却截止 tick */
  cooldownUntilTick: number;
  /** 最近被 kill 的代币（避免反复评估同一只） */
  killedAt: Record<string, number>;
  /** ANALYST 打分不足被丢弃的代币（短冷却） */
  droppedAt: Record<string, number>;
  /** 已交易过的代币（不重复入场） */
  tradedAddrs: Record<string, number>;
  events: AgentEvent[];
  equityHistory: Array<{ t: number; v: number }>;
  focus: EvalFocus | null;
  nextEventId: number;
}

export interface TickResult {
  state: RunState;
  events: AgentEvent[];
}

/** 引擎常量：候选取多少、事件上限等 */
export const ENGINE_LIMITS = {
  maxEvents: 220,
  maxHistoryPoints: 80,
  maxEquityPoints: 140,
  maxSeen: 600,
  maxRecent: 6,
  /** 引擎心跳间隔（tick） */
  heartbeatTicks: 10,
} as const;
