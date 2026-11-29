"use client";

/** 背景特效切换按钮：与 BgmToggle 同款无框纯文字风格，由 BottomControls 组合定位。
 *  关 = 定格静态帧（保留画面丰富度，GPU 计算归零），非清屏黑底 */
import { requestFx, useFx } from "@/lib/fx";

export function FxToggle() {
  const on = useFx();
  return (
    <button
      onClick={() => requestFx(!on)}
      title={on ? "Stop animation, keep a static backdrop" : "Resume background animation"}
      className={`flex items-center gap-1.5 text-[10px] tracking-[0.25em] transition ${
        on
          ? "text-[var(--edex-acc)]"
          : "text-[var(--edex-fg-dim)] hover:text-[var(--edex-acc)]"
      }`}
    >
      <span className={on ? "opacity-80" : "opacity-40"}>◆</span>
      <span>{on ? "FX On" : "FX Off"}</span>
    </button>
  );
}
