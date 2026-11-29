/**
 * Q 的占位形象 —— 代码绘制的特工头像（SVG）。
 * 后续设计定稿后替换为 AI 生成的 5 态静态立绘。
 */
export function QAvatar({
  size = 120,
  state = "idle",
}: {
  size?: number;
  state?: "idle" | "speaking" | "thinking" | "warning" | "satisfied";
}) {
  const color =
    state === "warning"
      ? "#FF4444"
      : state === "satisfied"
        ? "#FFD700"
        : "#7fb3ba";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      style={{ display: "block" }}
    >
      {/* 头部轮廓 */}
      <rect
        x="22"
        y="16"
        width="76"
        height="88"
        rx="10"
        fill="rgba(0,0,0,0.7)"
        stroke={color}
        strokeWidth="1.5"
      />
      {/* 头盔线 */}
      <line x1="22" y1="42" x2="98" y2="42" stroke={color} strokeWidth="1" opacity="0.5" />
      {/* 眼部区域 */}
      <rect x="32" y="50" width="56" height="16" rx="4" fill="rgba(150,220,225,0.08)" stroke={color} strokeWidth="0.8" opacity="0.8" />
      {/* 双眼 */}
      <rect x="40" y="55" width="10" height="6" fill={color} className="breathe" />
      <rect x="70" y="55" width="10" height="6" fill={color} className="breathe" />
      {/* 声纹嘴 */}
      {state === "speaking" ? (
        <g>
          {[0, 1, 2, 3, 4].map((i) => (
            <rect
              key={i}
              x={46 + i * 6}
              y={78 - (i === 2 ? 10 : i % 2 === 0 ? 6 : 3)}
              width="3"
              height={i === 2 ? 20 : i % 2 === 0 ? 12 : 6}
              fill={color}
              className="breathe"
            />
          ))}
        </g>
      ) : (
        <rect x="52" y="76" width="16" height="3" fill={color} opacity="0.7" />
      )}
      {/* 天线 */}
      <line x1="60" y1="16" x2="60" y2="8" stroke={color} strokeWidth="1.5" />
      <circle cx="60" cy="6" r="2.5" fill={color} className="breathe" />
      {/* 代号 */}
      <text
        x="60"
        y="118"
        textAnchor="middle"
        fill={color}
        fontSize="9"
        letterSpacing="3"
      >
        MVP-7
      </text>
    </svg>
  );
}
