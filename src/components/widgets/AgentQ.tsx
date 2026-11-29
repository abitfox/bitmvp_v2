"use client";

import { useWorkstation } from "@/stores/workstation";

/* 特工 Q · 07 §3.6
 * 五种状态：idle/speaking/thinking/warning/satisfied
 * 用 CSS/SVG 模拟呼吸与表情，AI 立绘接入后可替换 <Face/>
 */
const STATE_META: Record<string, { label: string; color: string; breathe: string }> = {
  idle: { label: "待命", color: "var(--edex-acc)", breathe: "breathe" },
  speaking: { label: "说话中", color: "var(--edex-acc)", breathe: "breathe" },
  thinking: { label: "处理中", color: "#ffcc77", breathe: "" },
  warning: { label: "警告", color: "#ff6b6b", breathe: "" },
  satisfied: { label: "成功", color: "#ffd700", breathe: "breathe" },
};

function Face({ state }: { state: string }) {
  const s = STATE_META[state] ?? STATE_META.idle;
  // 眼睛状态
  const eyes =
    state === "thinking"
      ? [{ cy: 42, r: 2.5 }, { cy: 42, r: 2.5 }]
      : [{ cy: 44, r: 3 }, { cy: 44, r: 3 }];
  // 嘴部（说话时上下波动）
  const mouthOpen = state === "speaking" ? 10 : state === "satisfied" ? 8 : state === "warning" ? 4 : 2;

  return (
    <svg viewBox="0 0 80 80" className="h-full w-full">
      {/* 头部光晕 */}
      <circle cx="40" cy="40" r="34" fill="none" stroke={s.color} strokeOpacity="0.25" />
      <circle cx="40" cy="40" r="30" fill="#0d1117" stroke={s.color} strokeOpacity="0.5" />
      {/* 眼睛 */}
      {eyes.map((e, i) => (
        <circle key={i} cx={i === 0 ? 32 : 48} cy={e.cy} r={e.r} fill={s.color} />
      ))}
      {/* 嘴 */}
      <path
        d={`M ${40 - mouthOpen / 2} 56 Q 40 ${56 + mouthOpen} ${40 + mouthOpen / 2} 56`}
        fill="none"
        stroke={s.color}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* 呼吸动画（整体轻微缩放） */}
      <animateTransform
        attributeName="transform"
        type="scale"
        values="1;1.02;1"
        dur="3s"
        repeatCount="indefinite"
      />
    </svg>
  );
}

export function AgentQ() {
  const qState = useWorkstation((s) => s.qState);
  const qLine = useWorkstation((s) => s.qLine);
  const meta = STATE_META[qState] ?? STATE_META.idle;

  /* 点击面板打开入门视频邮件（与 /intro 命令同一弹窗） */
  const openIntro = () => {
    const st = useWorkstation.getState();
    if (!st.introVideoOpen) st.setIntroVideoOpen(true);
  };

  return (
    <button
      onClick={openIntro}
      title="点击观看 Q 的入门视频邮件"
      className="widget h-full flex w-full cursor-pointer items-center gap-3 text-left transition-opacity hover:opacity-85 active:scale-[0.99]"
    >
      {/* 立绘 */}
      <div className="h-full max-w-[70px] flex-1 min-h-0" style={{ background: "radial-gradient(circle at 50% 40%, rgba(150,220,225,0.12), transparent 70%)" }}>
        <Face state={qState} />
      </div>
      {/* 信息 */}
      <div className="flex-1 min-h-0 text-[10.5px] leading-snug">
        <div className="flex items-center gap-2">
          <span className="text-[var(--edex-fg-bright)] font-bold">Q</span>
          <span className="text-[10px]" style={{ color: meta.color }}>
            ● {meta.label}
          </span>
          <span className="ml-auto text-[9px] tracking-widest text-[var(--edex-fg-dim)] opacity-70">
            ▶ INTRO
          </span>
        </div>
        <div className="mt-1.5 text-[var(--edex-acc)] line-clamp-4 whitespace-pre-wrap break-words">
          “{qLine}”
        </div>
      </div>
    </button>
  );
}