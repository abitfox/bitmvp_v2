"use client";

import { useWorkstation } from "@/stores/workstation";

/* 进程表 · 07 §3.5 */
export function ProcessTable() {
  const taskState = useWorkstation((s) => s.countdownState);
  const running = taskState === "running" || taskState === "warning" || taskState === "critical";
  const active = taskState !== "idle" && taskState !== "expired";

  return (
    <div className="widget h-full">
      <div className="widget-title">PROCESSES</div>
      <div className="space-y-1 text-[10.5px]">
        <div className="flex items-center gap-1.5">
          <span className={running ? "text-[#8fe3a8]" : "text-[var(--edex-fg-dim)]"}>{running ? "●" : "○"}</span>
          <span className="text-[var(--edex-fg-bright)]">[1] 通讯拦截</span>
          <span className="ml-auto">{running ? "运行" : "等待"}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={running ? "text-[#8fe3a8]" : "text-[var(--edex-fg-dim)]"}>{running ? "●" : "○"}</span>
          <span className="text-[var(--edex-fg-bright)]">[2] 信号解析</span>
          <span className="ml-auto">{running ? "运行" : "等待"}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={active ? "text-[#ffcc77]" : "text-[var(--edex-fg-dim)]"}>{active ? "◐" : "○"}</span>
          <span className="text-[var(--edex-fg-bright)]">[3] AI 评分</span>
          <span className="ml-auto">{active ? "等待" : "待命"}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[var(--edex-fg-dim)]">○</span>
          <span className="text-[var(--edex-fg-bright)]">[4] 链上同步</span>
          <span className="ml-auto">等待</span>
        </div>
      </div>
    </div>
  );
}