/**
 * Terminal 行情代理 —— 浏览器永远不直连 DexScreener。
 *
 * 为什么走服务端：
 * 1. 统一限速：cached() 把上游请求收敛到每实例 ~2-4 次/分钟；
 * 2. 地区无关：本地开发环境直连 DexScreener 不通（实测），Vercel 美区可达；
 *    失败时返回 ok:false，客户端自动降级到演示数据源并在 UI 标注。
 *
 * held 参数：当前持仓的 tokenAddress（逗号分隔），用于拿最新价给 RISK 评估。
 */

import { NextResponse } from "next/server";
import { fetchDexMarket } from "@/lib/agent/dexscreener";

export const dynamic = "force-dynamic";

const ADDR_RE = /^0x[a-fA-F0-9]{40}$/;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const held = (searchParams.get("held") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => ADDR_RE.test(s));

  try {
    const data = await fetchDexMarket(held);
    return NextResponse.json({ ok: true, data });
  } catch {
    // 上游失败不是客户端的错，502 + 简短原因（前端据此降级到演示源）。
    // 失败详情由 dexscreener 层按熔断周期打一条友好日志，这里不再重复刷屏。
    return NextResponse.json(
      { ok: false, error: "行情源暂不可用" },
      { status: 502 },
    );
  }
}
