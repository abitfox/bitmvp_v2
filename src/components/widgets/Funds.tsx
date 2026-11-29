"use client";

import { useWorkstation } from "@/stores/workstation";

/* 经费表 · 07 §3.10 */
export function Funds() {
  const points = useWorkstation((s) => s.points);
  const multiplier = useWorkstation((s) => s.multiplier);

  return (
    <div className="widget h-full">
      <div className="widget-title">FUNDS</div>
      <div className="text-[11px] leading-relaxed">
        <div className="flex justify-between">
          <span className="text-[var(--edex-fg-dim)]">$HACK</span>
          <span className="text-[var(--edex-acc)]">{points.toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--edex-fg-dim)]">ETH</span>
          <span className="text-[var(--edex-fg-bright)]">0.045</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--edex-fg-dim)]">今日收入</span>
          <span className="text-[#8fe3a8]">+320</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--edex-fg-dim)]">倍率</span>
          <span className="text-[#ffd700]">{multiplier.toFixed(1)}x</span>
        </div>
      </div>
    </div>
  );
}