"use client";

/**
 * 中央终端：eDEX 梯形 Tab 外壳（移植自黑客英语，保留原 Tab 壳与挂载策略）。
 * MAIN SHELL = 命令终端（保持挂载、CSS 隐藏，保滚动位置且不重放开机）；
 * SIGNALS / PORTFOLIO = 数据侧标签（P0 占位，P1 填真数据面板）；
 * TALK / SYS 为预留占位。
 */

import { useEffect } from "react";
import { Terminal } from "@/components/terminal/Terminal";
import { useWorkstation } from "@/stores/workstation";
import { useT } from "@/lib/lang";
import { ScrambleText } from "./scramble-text";

const CONTENT_AT = 3200;

const tabs = ["MAIN SHELL", "SIGNALS", "PORTFOLIO", "TALK", "SYS"];

export function TerminalPanel() {
  const t = useT();
  const active = useWorkstation((s) => s.terminalTab);
  const setTerminalTab = useWorkstation((s) => s.setTerminalTab);

  /* 回壳冲刷：回到 MAIN SHELL 时把暂缓台词逐行错峰补播（bootDelay 驱动打字机延迟） */
  useEffect(() => {
    if (active === "MAIN SHELL") {
      useWorkstation.getState().flushTerminalQueue();
    }
  }, [active]);

  /* Esc：在非 MAIN SHELL 标签下直接回主壳并交还输入焦点 */
  useEffect(() => {
    if (active === "MAIN SHELL") return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      useWorkstation.getState().setTerminalTab("MAIN SHELL");
      useWorkstation.getState().requestTerminalFocus();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [active]);

  return (
    <section className="relative flex h-full flex-col border border-[var(--edex-line)] bg-[rgba(7,13,16,0.72)] backdrop-blur-[2px]">
      <div className="flex items-center justify-between px-2 pt-1.5">
        <ScrambleText text="TERMINAL" delay={CONTENT_AT + 60} className="edex-panel-label" />
        <ScrambleText text="COMMAND DECK" delay={CONTENT_AT + 140} className="edex-panel-label" />
      </div>

      {/* 梯形 Tab 条（移动端隐藏：占地，移动端走 MAIN SHELL 单屏 + 快捷命令条） */}
      <div
        className="boot-seq mt-1 hidden items-end gap-px px-1 lg:flex"
        style={{ "--boot-delay": `${CONTENT_AT + 120}ms` } as React.CSSProperties}
      >
        {tabs.map((t) => (
          <button
            key={t}
            onClick={() => setTerminalTab(t)}
            className={`flex-1 border-l border-r border-t px-3 py-2 text-center text-xs tracking-widest transition ${
              active === t
                ? "border-[var(--edex-line-strong)] bg-[rgba(170,200,205,0.06)] text-[var(--edex-fg-bright)] edex-glow"
                : "border-transparent text-[var(--edex-fg-dim)] hover:bg-[rgba(170,200,205,0.04)] hover:text-[var(--edex-acc)]"
            }`}
            style={{
              clipPath:
                "polygon(0 100%, 8px 0, calc(100% - 8px) 0, 100% 100%)",
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="h-px bg-[var(--edex-line)]" />

      {/* MAIN SHELL：命令终端（保持挂载，非激活时隐藏 —— 保滚动位置、热键随输入框失焦自然休眠） */}
      <div
        className={`boot-seq min-h-0 flex-1 text-xs leading-relaxed ${active === "MAIN SHELL" ? "" : "hidden"}`}
        style={{ "--boot-delay": `${CONTENT_AT + 200}ms` } as React.CSSProperties}
      >
        <Terminal />
      </div>

      {/* SIGNALS / PORTFOLIO 等侧标签：P0 占位（P1 填真数据面板） */}
      {active !== "MAIN SHELL" && (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
          <div className="edex-panel-label text-[11px] tracking-[0.35em] text-[var(--edex-fg-dim)]">
            {active} · STANDBY
          </div>
          <div className="text-[12px] text-[var(--edex-fg-dim)]">
            {t("回 MAIN SHELL 输入 /signals 或 /portfolio 查看", "Return to MAIN SHELL and run /signals or /portfolio")}
          </div>
        </div>
      )}

      {/* 开机 loading 占位：终端主体 boot-delay 前闪烁，到点淡出 */}
      <div
        className="boot-loader"
        style={{ "--loader-delay": "200ms" } as React.CSSProperties}
      >
        <span className="edex-panel-label text-[10px] tracking-[0.4em] text-[var(--edex-acc)]">
          ▮ LOADING ▮
        </span>
      </div>
    </section>
  );
}
