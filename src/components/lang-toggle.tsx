"use client";

/** 语言切换 pill 组：`中文 / EN` 纯文字风格（与 FxToggle/BgmToggle 同款），
 *  门禁首屏、门禁底部控制行、工作站键盘下控制行三处共用同一状态源。 */
import { playUiClick } from "@/lib/sfx";
import { requestLang, useLang, type Lang } from "@/lib/lang";

const OPTS: { v: Lang; label: string }[] = [
  { v: "zh", label: "中文" },
  { v: "en", label: "EN" },
];

export function LangToggle() {
  const lang = useLang();
  return (
    <div className="flex items-center gap-1.5 text-[10px] tracking-[0.25em]">
      {OPTS.map((o, i) => (
        <span key={o.v} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-[var(--edex-fg-dim)] opacity-40">/</span>}
          <button
            onClick={() => {
              if (o.v !== lang) {
                playUiClick();
                requestLang(o.v);
              }
            }}
            title={o.v === "zh" ? "切换到中文" : "Switch to English"}
            className={`transition ${
              lang === o.v
                ? "text-[var(--edex-acc)]"
                : "text-[var(--edex-fg-dim)] hover:text-[var(--edex-acc)]"
            }`}
          >
            {o.label}
          </button>
        </span>
      ))}
    </div>
  );
}
