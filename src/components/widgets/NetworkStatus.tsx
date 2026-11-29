"use client";

import { useEffect, useState } from "react";

/* 网络状态 · 07 §3.4 */
export function NetworkStatus() {
  const [ping, setPing] = useState(12);

  useEffect(() => {
    const t = setInterval(() => setPing(10 + Math.floor(Math.random() * 41)), 1500);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="widget h-full">
      <div className="widget-title">NETWORK</div>
      <div className="text-[11px] leading-relaxed">
        <div>
          <span className="text-[var(--edex-fg-dim)]">STATUS </span>
          <span className="text-[#8fe3a8]">● ONLINE</span>
        </div>
        <div>
          <span className="text-[var(--edex-fg-dim)]">IP </span>
          <span className="text-[var(--edex-fg-bright)]">10.0.7.42</span>
        </div>
        <div>
          <span className="text-[var(--edex-fg-dim)]">PING </span>
          <span className="text-[var(--edex-acc)]">{ping}ms</span>
        </div>
        <div>
          <span className="text-[var(--edex-fg-dim)]">PROTOCOL </span>
          <span className="text-[var(--edex-fg-bright)]">HACK-443</span>
        </div>
      </div>
    </div>
  );
}