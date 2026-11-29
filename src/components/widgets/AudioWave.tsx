"use client";

import { useEffect, useRef } from "react";
import { useWorkstation } from "@/stores/workstation";

/* 音频波形 · 07 §3.7
 * Q 说话时波动，静默时基线。用模拟数据 + Web Audio 风格柱状图。
 */
export function AudioWave() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const qState = useWorkstation((s) => s.qState);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);

    const speaking = qState === "speaking";
    const thinking = qState === "thinking";
    const satisfied = qState === "satisfied";
    const warning = qState === "warning";

    let raf = 0;
    const bars = 40;
    const values = new Array(bars).fill(0);

    const draw = () => {
      const color = warning ? "#ff6b6b" : satisfied ? "#ffd700" : "var(--edex-acc)";
      ctx.clearRect(0, 0, W, H);
      const barW = W / bars;

      for (let i = 0; i < bars; i++) {
        // 目标：说话时随机高，静默趋向基线
        const target = speaking
          ? (Math.random() * 0.7 + 0.3) * H
          : thinking
          ? H * 0.12
          : satisfied
          ? (Math.sin(Date.now() / 300 + i) * 0.15 + 0.2) * H
          : H * 0.06;
        values[i] += (target - values[i]) * 0.25;

        const h = Math.max(2, values[i]);
        const x = i * barW;
        const y = (H - h) / 2;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x + 1, y, barW - 2, h);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => cancelAnimationFrame(raf);
  }, [qState]);

  return (
    <div className="widget h-full">
      <div className="widget-title">AUDIO CHANNEL</div>
      <canvas ref={canvasRef} className="h-[calc(100%-18px)] w-full" />
    </div>
  );
}