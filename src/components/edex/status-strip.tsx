"use client";

/**
 * 顶部状态条（引导层 1）：一眼看清「我是谁 · 连着哪 · 数据新不新鲜」。
 * OPERATOR（游客/钱包地址）· CHAIN（钱包所在链）· BLOCK（实时块高）
 * · DATA（最近一次真实数据年龄，秒级跳动）· RPC（最近轻量请求往返延迟）。
 * 无任何弹层，纯被动展示，不干扰 eDEX 交互风格。
 */

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { usePulse, getLastRpcLatency } from "@/lib/live";
import { useT } from "@/lib/lang";

const CHAIN_NAME: Record<number, string> = {
  1: "ETH L1",
  10: "OPTIMISM",
  56: "BSC",
  8453: "BASE",
  42161: "ARBITRUM",
};

const short = (addr: string) => `${addr.slice(0, 6)}...${addr.slice(-4)}`;

export function StatusStrip() {
  const t = useT();
  const { address, chainId } = useAccount();
  const pulse = usePulse("ethereum");

  /* 每秒重渲染：驱动 DATA 年龄跳动 */
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((v) => v + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const operator = address ? short(address) : t("GUEST · 游客演示", "GUEST · demo");
  const chain = chainId != null && CHAIN_NAME[chainId] ? CHAIN_NAME[chainId] : "ETH L1";

  const freshAt = pulse?.fetchedAt ? new Date(pulse.fetchedAt).getTime() : 0;
  const age = freshAt != null ? Math.max(0, Math.floor((Date.now() - freshAt) / 1000)) : null;
  const latency = getLastRpcLatency();
  const ledCls =
    age == null
      ? "bg-[rgba(170,200,205,0.3)]"
      : age < 70
        ? "breathe bg-[#8fe3a8]"
        : "bg-[#ffcc77]";

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-0.5 border border-[var(--edex-line)] bg-[rgba(7,13,16,0.72)] px-3 py-1 text-[10px] tracking-[0.18em] text-[var(--edex-fg-dim)]">
      <span className="flex items-center gap-1.5">
        <span className={`inline-block h-1.5 w-1.5 rounded-full ${ledCls}`} aria-hidden />
        <span className="text-[var(--edex-acc)]">OPERATOR</span>
        <span className="text-[var(--edex-fg)]">{operator}</span>
      </span>
      <span>
        <span className="text-[var(--edex-acc)]">CHAIN</span>
        <span className="ml-1 text-[var(--edex-fg)]">{chain}</span>
      </span>
      <span>
        <span className="text-[var(--edex-acc)]">BLOCK</span>
        <span className="ml-1 tabular-nums text-[var(--edex-fg)]">
          {pulse ? `#${pulse.blockNumber.toLocaleString("en-US")}` : "SYNCING…"}
        </span>
      </span>
      <span>
        <span className="text-[var(--edex-acc)]">DATA</span>
        <span className="ml-1 tabular-nums text-[var(--edex-fg)]">
          {age == null ? t("等待首个信号", "awaiting first signal") : t(`${age}s AGO`, `${age}s AGO`)}
        </span>
      </span>
      {latency > 0 && (
        <span>
          <span className="text-[var(--edex-acc)]">RPC</span>
          <span className="ml-1 tabular-nums text-[var(--edex-fg)]">{latency}ms</span>
        </span>
      )}
      <span className="ml-auto hidden text-[var(--edex-fg-dim)] opacity-70 sm:inline">
        {t("输入 /help 查看全部命令 · MISSION LIST 里有上手任务", "Type /help for commands · see MISSION LIST for starter tasks")}
      </span>
    </div>
  );
}
