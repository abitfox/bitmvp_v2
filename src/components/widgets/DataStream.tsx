"use client";

import { useEffect, useState } from "react";

/* 数据流 · 07 §3.11 · 模拟终端输出流，自下而上滚动，保留最近 50 行 */
const LOG_TEMPLATES = [
  "通讯拦截 成功 0x00",
  "信号解析 进行中...",
  "数据包 已加密",
  "总部 确认 0x01",
  "特工 Q 在线",
  "目标 伦敦 51.5074°N",
  "加密算法 AES-256",
  "链路 稳定",
  "心跳包 正常",
  "密钥轮换 完成",
];

function randomHex(prefix: string) {
  let s = "";
  for (let i = 0; i < 6; i++) s += "0123456789abcdef"[Math.floor(Math.random() * 16)];
  return prefix + s;
}

const COLORS = ["var(--edex-acc)", "#00ff00", "#888888"];

export function DataStream() {
  const [logs, setLogs] = useState<string[]>([]);

  useEffect(() => {
    const gen = () => {
      const tpl = LOG_TEMPLATES[Math.floor(Math.random() * LOG_TEMPLATES.length)];
      setLogs((prev) => [...prev.slice(-49), `${randomHex("0x")} ${tpl}`]);
    };
    // 初始填充
    for (let i = 0; i < 20; i++) gen();
    const t = setInterval(gen, 200);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="widget h-full">
      <div className="widget-title">DATA STREAM</div>
      <div className="h-[calc(100%-18px)] overflow-hidden flex flex-col justify-end">
        {logs.map((l, i) => (
          <div
            key={i}
            className="text-[9.5px] leading-tight truncate"
            style={{ color: COLORS[i % 3] }}
          >
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}