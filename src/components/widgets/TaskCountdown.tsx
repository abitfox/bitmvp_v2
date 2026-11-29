"use client";

import { useEffect, useState } from "react";
import { useWorkstation } from "@/stores/workstation";

/* 任务倒计时 · 07 §3.8
 * 状态机 idle/armed/running/warning/critical/expired
 * 颜色与闪烁频率随剩余时间变化
 */
const Q_LINES: Record<string, string> = {
  armed: "通讯窗口即将开启。",
  running: "正在拦截信号...",
  warning: "信号开始衰减，抓紧。",
  critical: "窗口即将关闭！",
  expired: "信号已丢失。",
};

function getColor(state: string, ratio: number): string {
  if (state === "expired" || (state === "running" && ratio <= 0.1)) return "#ff6b6b";
  if (state === "critical") return "#ff6b6b";
  if (state === "warning") return "#ffcc77";
  if (ratio > 0.5) return "#00ff00";
  if (ratio > 0.2) return "#88ff00";
  return "#ffcc77";
}

function getFreq(state: string, ratio: number, remaining: number): number {
  if (state === "idle" || state === "expired") return 0;
  if (ratio > 0.8) return 2000;
  if (ratio > 0.5) return 1000;
  if (ratio > 0.2) return 500;
  if (remaining > 10) return 250;
  return 125;
}

export function TaskCountdown() {
  const state = useWorkstation((s) => s.countdownState);
  const remaining = useWorkstation((s) => s.countdownRemaining);
  const total = useWorkstation((s) => s.countdownTotal);
  const setQLine = useWorkstation((s) => s.setQLine);

  const [blink, setBlink] = useState(true);

  const ratio = total > 0 ? remaining / total : 1;
  const color = getColor(state, ratio);
  const freq = getFreq(state, ratio, remaining);

  useEffect(() => {
    if (freq === 0) {
      setBlink(true);
      return;
    }
    const t = setInterval(() => setBlink((b) => !b), freq);
    return () => clearInterval(t);
  }, [freq]);

  // 状态变化时更新 Q 台词
  useEffect(() => {
    if (Q_LINES[state]) setQLine(Q_LINES[state]);
  }, [state, setQLine]);

  const fmt = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  };

  return (
    <div className="widget h-full flex flex-col justify-center">
      <div className="widget-title">TIME REMAINING</div>
      <div
        className="text-[30px] leading-none font-bold text-center"
        style={{ color, opacity: freq === 0 ? 1 : blink ? 1 : 0.3 }}
      >
        {state === "idle" ? "--:--" : fmt(remaining)}
      </div>
      {/* 进度条 */}
      <div className="mt-2 h-1.5 w-full bg-[#111] rounded-sm overflow-hidden">
        <div
          className="h-full transition-[width] duration-1000"
          style={{
            width: `${state === "idle" ? 0 : ratio * 100}%`,
            background: color,
          }}
        />
      </div>
      <div className="mt-1 text-center text-[10px] text-[var(--edex-fg-dim)]">
        {state === "idle" ? "未激活" : state === "armed" ? "已武装" : state === "expired" ? "已过期" : "拦截中"}
      </div>
    </div>
  );
}