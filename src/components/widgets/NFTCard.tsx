"use client";

import { useWorkstation } from "@/stores/workstation";

/* NFT 档案 · 07 §3.9 · 动态 SVG，等级越高颜色越亮，毕业加金框 */
const LVL_COLORS = ["#808080", "#808080", "var(--edex-acc)", "var(--edex-acc)", "#8a2be2", "#8a2be2", "#8a2be2", "#ffd700", "#ffd700", "#ffd700"];

export function NFTCard() {
  const level = useWorkstation((s) => s.level);
  const accuracy = useWorkstation((s) => s.accuracy);
  const color = LVL_COLORS[Math.min(level, 10) - 1] ?? "var(--edex-acc)";
  const graduated = false;

  return (
    <div className="widget h-full flex items-center gap-3">
      {/* SVG 徽章 */}
      <div className="h-full aspect-square max-w-[58px] min-h-0 flex-none">
        <svg viewBox="0 0 60 60" className="h-full w-full">
          <rect
            x="1" y="1" width="58" height="58" rx="8"
            fill="#0d1117"
            stroke={graduated ? "#ffd700" : color}
            strokeWidth={graduated ? 2.5 : 1.5}
          />
          {/* 徽标图案 */}
          <circle cx="30" cy="26" r="12" fill="none" stroke={color} strokeWidth="2.5" />
          <path d="M22 40 L26 33 L30 37 L34 33 L38 40" fill="none" stroke={color} strokeWidth="2" />
          <text x="30" y="16" textAnchor="middle" fontSize="7" fill="#fff">AGENT</text>
          <text x="30" y="54" textAnchor="middle" fontSize="9" fontWeight="bold" fill={color}>
            Lv.{level}
          </text>
        </svg>
      </div>
      {/* 信息 */}
      <div className="flex-1 min-w-0 text-[10.5px] leading-relaxed">
        <div className="text-[var(--edex-fg-bright)] font-bold truncate">渗透测试员</div>
        <div>
          <span className="text-[var(--edex-fg-dim)]">Lv. </span>
          <span className="text-[var(--edex-fg-bright)]">{level}</span>
        </div>
        <div>
          <span className="text-[var(--edex-fg-dim)]">准确率 </span>
          <span className="text-[#8fe3a8]">{accuracy}%</span>
        </div>
        <div className="text-[var(--edex-acc)]">状态：活跃</div>
        <div className="text-[var(--edex-fg-dim)] text-[9.5px] truncate">0x1234...5678</div>
      </div>
    </div>
  );
}