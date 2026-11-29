"use client";

/** 工作站键盘区下方控制行：FX / Music（复用门禁 BottomControls 同款开关）+ Full Screen。
 *  与门禁右下角 BottomControls 的区别：内联布局（非 fixed 定位），
 *  由 workstation 页桌面分支挂在键盘面板正下方，借用键盘居中布局自适应留出的空位。 */
import { playUiClick } from "@/lib/sfx";
import { useFullscreenToggle } from "@/lib/fullscreen";
import { FxToggle } from "@/components/fx-toggle";
import { BgmToggle } from "@/components/bgm-toggle";
import { LangToggle } from "@/components/lang-toggle";

/** 全屏切换：纯文字风格与 FxToggle/BgmToggle 统一（区别于门禁页带边框的独立按钮） */
export function FullscreenToggle() {
  const { fs, hint, mobile, toggle } = useFullscreenToggle();
  return (
    <span className="flex items-center gap-1.5">
      <button
        onClick={() => {
          playUiClick();
          void toggle();
        }}
        title={fs ? "Exit Full Screen" : mobile ? "Full Screen + Portrait" : "Full Screen + Landscape"}
        className={`flex items-center gap-1.5 text-[10px] tracking-[0.25em] transition ${
          fs
            ? "text-[var(--edex-acc)]"
            : "text-[var(--edex-fg-dim)] hover:text-[var(--edex-acc)]"
        }`}
      >
        <span className="opacity-80">⛶</span>
        <span>{fs ? "Exit Full Screen" : "Full Screen"}</span>
      </button>
      {hint && <span className="text-[10px] tracking-wider text-[#ffd700]">{hint}</span>}
    </span>
  );
}

/** 控制行本体：boot-seq 随 .booted 淡入（无额外延迟，与键盘同步显现） */
export function WorkstationControls() {
  return (
    <div className="boot-seq w-full pb-0.5 pt-1">
      <div className="flex items-center justify-center gap-4">
        <FxToggle />
        <BgmToggle />
        <LangToggle />
        <FullscreenToggle />
      </div>
    </div>
  );
}
