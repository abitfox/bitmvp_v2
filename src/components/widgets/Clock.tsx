"use client";

import { useEffect, useState } from "react";

/* 时钟 · 07 §3.3 · 大号时分白色，秒青色，任务日/章节灰色 */
export function Clock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");

  return (
    <div className="widget h-full flex flex-col justify-center">
      <div>
        <span className="text-[26px] leading-none text-[var(--edex-fg-bright)]">{hh}:{mm}</span>
        <span className="text-[26px] leading-none text-[var(--edex-acc)]">:{ss}</span>
      </div>
      <div className="mt-1 space-y-0.5 text-[10px] text-[var(--edex-fg-dim)]">
        <div>任务日 07 · 第 2 章</div>
        <div>暗网追踪 · Lv5</div>
      </div>
    </div>
  );
}