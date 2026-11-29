"use client";

/** 背景音乐切换按钮：无外框纯文字，与终端 AUDIO 组件共用同一引擎状态。
 *  定位由 BottomControls 容器统一管理（右下角，FX 开关左侧）。 */
import { requestBgm, useBgm } from "@/lib/bgm";

export function BgmToggle() {
  const playing = useBgm();
  return (
    <button
      onClick={() => requestBgm(!playing)}
      title={playing ? "Pause background music" : "Play background music"}
      className={`flex items-center gap-1.5 text-[10px] tracking-[0.25em] transition ${
        playing
          ? "text-[var(--edex-acc)]"
          : "text-[var(--edex-fg-dim)] hover:text-[var(--edex-acc)]"
      }`}
    >
      <span className={playing ? "animate-pulse" : "opacity-60"}>♪</span>
      <span>{playing ? "Music On" : "Music Off"}</span>
    </button>
  );
}
