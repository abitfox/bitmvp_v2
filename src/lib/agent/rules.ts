/**
 * FILTER · 8 条硬规则（EVM 化映射，docs/08 §四）
 *
 * P0 真实性边界：
 * - 3 条只依赖 DexScreener 字段（流动性 / 1h 交易量 / 1h 拉升），全部真实；
 * - 所有权 / LP / 持仓集中度 / 开发者持仓 / 捆绑买入五条需要合约读或
 *   explorer API，P0 如实标 skip（不是假装通过），P1 接 RPC 后变真。
 *
 * 规则语义：一票否决（hard handoffs）——遇到第一条 fail 即 KILL。
 */

import type { PairMeta, RuleOutcome } from "./types";

export interface FilterRule {
  key: string;
  label: string;
  evaluate: (pair: PairMeta, now: number) => {
    status: "pass" | "fail" | "skip";
    value: string;
  };
}

const fmtUsd = (v: number): string =>
  v >= 1_000_000
    ? `$${(v / 1_000_000).toFixed(1)}M`
    : `$${(v / 1_000).toFixed(0)}k`;

const ageHours = (pair: PairMeta, now: number): number | null =>
  pair.pairCreatedAtMs == null
    ? null
    : Math.max(0, (now - pair.pairCreatedAtMs) / 3_600_000);

export const FILTER_RULES: FilterRule[] = [
  {
    key: "renounce",
    label: "所有权已放弃",
    evaluate: () => ({ status: "skip", value: "P1 接 RPC" }),
  },
  {
    key: "lp",
    label: "LP 已锁定 / 销毁",
    evaluate: () => ({ status: "skip", value: "P1 接 RPC" }),
  },
  {
    key: "liquidity",
    label: "流动性 ≥ $40k",
    evaluate: (pair) => {
      const v = pair.liquidityUsd;
      if (v == null) return { status: "skip", value: "无数据" };
      return {
        status: v >= 40_000 ? "pass" : "fail",
        value: fmtUsd(v),
      };
    },
  },
  {
    key: "volume",
    label: "1h 交易量 ≥ $50k",
    evaluate: (pair) => {
      const v = pair.volumeH1;
      if (v == null) return { status: "skip", value: "无数据" };
      return {
        status: v >= 50_000 ? "pass" : "fail",
        value: fmtUsd(v),
      };
    },
  },
  {
    key: "holders",
    label: "前 10 持仓 ≤ 25%",
    evaluate: () => ({ status: "skip", value: "P1 接 explorer" }),
  },
  {
    key: "dev",
    label: "开发者持仓 ≤ 3%",
    evaluate: () => ({ status: "skip", value: "P1 接 RPC" }),
  },
  {
    key: "bundled",
    label: "捆绑买入 ≤ 10%",
    evaluate: () => ({ status: "skip", value: "P2" }),
  },
  {
    key: "pump",
    label: "1h 拉升 ≤ 80%",
    evaluate: (pair) => {
      const v = pair.changeH1;
      if (v == null) return { status: "skip", value: "无数据" };
      return {
        status: v <= 80 ? "pass" : "fail",
        value: `${v > 0 ? "+" : ""}${v.toFixed(1)}%`,
      };
    },
  },
];

/**
 * 按序评估，一票否决：遇到第一条 fail 就停（hard handoff）。
 * 返回的 outcomes 截断到第一条 fail 为止（和截图里的展示一致：
 * fail 之后的规则还没轮到）。
 */
export function evaluateFilter(
  pair: PairMeta,
  now: number,
): { outcomes: RuleOutcome[]; killed: RuleOutcome | null } {
  const outcomes: RuleOutcome[] = [];
  for (const rule of FILTER_RULES) {
    const outcome = { key: rule.key, label: rule.label, ...rule.evaluate(pair, now) };
    outcomes.push(outcome);
    if (outcome.status === "fail") {
      return { outcomes, killed: outcome };
    }
  }
  return { outcomes, killed: null };
}

/** SCOUT 预筛（不是 FILTER 规则，是发现阶段的入口门槛，docs/08 §四 SCOUT 行） */
export function scoutGate(pair: PairMeta, now: number): boolean {
  const ageH = ageHours(pair, now);
  if (ageH != null && (ageH < 0.5 || ageH > 72)) return false;
  if (pair.mcapUsd != null && (pair.mcapUsd < 300_000 || pair.mcapUsd > 20_000_000)) {
    return false;
  }
  if (pair.liquidityUsd != null && pair.liquidityUsd < 10_000) return false;
  return pair.priceUsd != null;
}

export function formatAge(pair: PairMeta, now: number): string {
  const h = ageHours(pair, now);
  if (h == null) return "age?";
  if (h < 1) return `${Math.round(h * 60)}m old`;
  return `${h < 24 ? h.toFixed(0) + "h old" : (h / 24).toFixed(1) + "d old"}`;
}

export function fmtUsdShort(v: number | null): string {
  if (v == null) return "—";
  return fmtUsd(v);
}
