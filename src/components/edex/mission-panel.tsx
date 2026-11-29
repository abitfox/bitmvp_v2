"use client";

import { useEffect, useState } from "react";
import { PanelFrame } from "./panel-frame";
import { LineGraph } from "./line-graph";
import { ScrambleText } from "./scramble-text";
import { useWorkstation } from "@/stores/workstation";
import { QAvatar } from "@/components/QAvatar";
import { playUiClick } from "@/lib/sfx";
import { handleCommand } from "@/lib/commands";
import { useT, t_ } from "@/lib/lang";
import type { QState } from "@/stores/workstation";
import { DEMO_HOLDINGS, DEMO_TOTAL_USD } from "@/lib/demo-data";
import { usePortfolio, usePulse, useBlockCountdown } from "@/lib/live";

/**
 * 开机序列节奏（与 workstation page.tsx stage 5 对齐，booted 于 3200ms）：
 * 组件从上到下逐个显现（GAP 间隔），标题乱码打字机与块渐显同步；
 * AGENT Q 视频贴底最后显现；空档期由 PanelFrame 闪烁 LOADING 占位兜底。
 */
const CONTENT_AT = 3200;
const GAP = 200;
/** 本面板最后一块内容的 boot-delay（相对 CONTENT_AT）：max(AGENT Q 480, NETWORK GAP*3) */
const LAST = Math.max(480, GAP * 3);
const seq = (d: number) =>
  ({ "--boot-delay": `${CONTENT_AT + d}ms` }) as React.CSSProperties;
const titleAt = (d: number) => CONTENT_AT + d + 140;

function Field({
  label,
  value,
  bright,
  danger,
  sub,
  className,
}: {
  label: string;
  value: string;
  bright?: boolean;
  danger?: boolean;
  sub?: string;
  className?: string;
}) {
  return (
    <div className="flex flex-col leading-tight">
      <span className="edex-panel-label">{label}</span>
      <span
        className={`text-sm ${className ?? ""} ${danger ? "text-[#ff6b6b]" : bright ? "text-[var(--edex-fg-bright)]" : "text-[var(--edex-fg)]"}`}
      >
        {value}
      </span>
      {sub ? <span className="text-[10px] text-[var(--edex-fg-dim)]">{sub}</span> : null}
    </div>
  );
}

const Q_STATE_TEXT: Record<QState, string> = {
  idle: "IDLE · 待命",
  speaking: "SPEAKING · 通讯中",
  thinking: "THINKING · 解析中",
  warning: "WARNING · 异常",
  satisfied: "SATISFIED · 确认",
};

/** RISK·EXPO 字段：真实快照可用时显示最大链敞口，否则演示样张 */
function RiskExpo({ pf }: { pf: ReturnType<typeof usePortfolio> }) {
  const t = useT();
  const snap = pf.snap;
  if (snap == null || pf.failed) {
    return <Field label="EXPO" value="14%" sub={t("BNB 敞口 · 样张", "BNB exposure · sample")} bright />;
  }
  const top = [...snap.chains].sort((a, b) => b.pct - a.pct)[0];
  return (
    <Field
      label="EXPO"
      value={`${top.pct.toFixed(0)}%`}
      sub={t(`${top.chainName} 敞口`, `${top.chainName} exposure`)}
      bright
    />
  );
}

/** AGENT LINK 的 STATE 字段：● ONLINE（呼吸闪烁）。点击派发 /status 自检 —— 走 handleCommand，
 *  终端同步回显命令输入与 MVP-7 应答。 */
function AgentLinkState() {
  const t = useT();
  return (
    <button
      onClick={() => {
        playUiClick();
        const cmd = "/status";
        const ws = useWorkstation.getState();
        ws.pushLine("user", cmd); // 终端滚动区回显命令输入（手敲命令不落滚动区，此处显式补上）
        ws.commitCommand(cmd); // 进命令历史（↑ 可翻回）
        handleCommand(cmd);
      }}
      title={t("工作站自检（/status）", "Workstation self-check (/status)")}
      className="flex cursor-pointer flex-col items-start leading-tight transition hover:opacity-80"
    >
      <span className="edex-panel-label">STATE</span>
      <span className="text-sm text-[#8fe3a8]">
        <span className="breathe">● ONLINE</span>
      </span>
    </button>
  );
}

/** 多链资产实时快照（三态：SYNC 加载中 → LIVE 真实读数 → DEMO 失败降级）——点击派发 /portfolio 命令 */
function PortfolioBlock({ pf }: { pf: ReturnType<typeof usePortfolio> }) {
  const t = useT();
  const snap = pf.snap;
  const real = snap != null && !pf.failed;
  const syncing = snap == null && !pf.failed;
  const totalUsd = real && snap.totalUsd != null ? snap.totalUsd : DEMO_TOTAL_USD;
  const rows = real
    ? snap.holdings.filter((h) => h.valueUsd != null).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
    : DEMO_HOLDINGS.map((d) => ({ symbol: d.symbol, change24h: d.chg24h, valueUsd: d.usd, chainName: d.chain }));
  const top = rows[0];
  const chains = real ? snap.chains : null;
  const chainsOk = real ? snap.meta.chainOk : 5;
  const chainTotal = real ? snap.meta.chainTotal : 5;
  const topChg = top?.change24h ?? 0;
  const tag = real ? "LIVE" : syncing ? "SYNC" : "DEMO";
  const tagCls = real ? "text-[#8fe3a8]" : syncing ? "text-[var(--edex-fg-dim)]" : "text-[#ffcc77]";
  return (
    <div className="boot-seq" style={seq(60)}>
      <div className="mb-1 flex items-baseline justify-between">
        <ScrambleText text="PORTFOLIO" delay={titleAt(60)} className="edex-panel-label" />
        <span className={`text-[10px] ${tagCls}`}>{tag}</span>
      </div>
      <button
        onClick={() => {
          playUiClick();
          const cmd = "/portfolio";
          const ws = useWorkstation.getState();
          ws.pushLine("user", cmd);
          ws.commitCommand(cmd);
          handleCommand(cmd);
        }}
        title={t("查看多链资产（/portfolio）", "View multi-chain assets (/portfolio)")}
        className="block w-full cursor-pointer border border-[var(--edex-line)] bg-[rgba(170,200,205,0.03)] px-3 py-2 text-left transition hover:border-[var(--edex-acc)] hover:bg-[rgba(170,200,205,0.06)]"
      >
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] text-[var(--edex-fg-bright)]">
            {syncing ? "SYNCING…" : `$${Math.round(totalUsd).toLocaleString("en-US")}`}
          </span>
          <span className="text-sm tabular-nums text-[var(--edex-acc)]">
            {syncing ? "—" : top ? `${top.symbol} ${topChg >= 0 ? "+" : ""}${topChg.toFixed(2)}%` : "—"}
          </span>
        </div>
        <div className="mt-1.5 flex items-center gap-1">
          {(chains ?? Array.from({ length: 5 }, (_, i) => ({ pct: i < 3 ? 1 : 0, chainKey: `demo-${i}` }))).map((c, i) => (
            <span
              key={c.chainKey}
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: c.pct > 0 ? "var(--edex-fg)" : "transparent",
                border: "1px solid rgba(170,200,205,0.4)",
              }}
            />
          ))}
          <span className="ml-1 text-[10px] text-[var(--edex-fg-dim)]">
            {t(`${rows.length} 持仓 · ${chainsOk}/${chainTotal} 链在线`, `${rows.length} positions · ${chainsOk}/${chainTotal} chains online`)}
          </span>
        </div>
      </button>
    </div>
  );
}

/** 竖屏窄屏判定：真=移动端竖屏布局（AGENT Q 视频组件由 workstation 页提出到页面顶部，面板内不重复渲染，避免双份 video） */
function usePortraitMobile() {
  const [m, setM] = useState(false);
  useEffect(() => {
    const sync = () =>
      setM(
        window.matchMedia("(orientation: portrait)").matches &&
          !window.matchMedia("(min-width: 1024px)").matches,
      );
    sync();
    const on = () => sync();
    window.matchMedia("(orientation: portrait)").addEventListener("change", on);
    window.matchMedia("(min-width: 1024px)").addEventListener("change", on);
    return () => {
      window.matchMedia("(orientation: portrait)").removeEventListener("change", on);
      window.matchMedia("(min-width: 1024px)").removeEventListener("change", on);
    };
  }, []);
  return m;
}

/** MVP-7 视觉信号小组件（代码绘制头像，后续换 AI 立绘/实时渲染）——点击派发 /ai 命令。
 *  桌面/移动横屏：留在 AGENT 面板贴底；移动竖屏：由 workstation 页提出到页面顶部。 */
export function AgentQFeed() {
  const t = useT();
  const qState = useWorkstation((s) => s.qState);
  return (
    <button
      onClick={() => {
        playUiClick();
        const cmd = "/ai";
        const ws = useWorkstation.getState();
        ws.pushLine("user", cmd);
        ws.commitCommand(cmd);
        handleCommand(cmd);
      }}
      title={t("MVP-7 洞察（/ai）", "MVP-7 insight (/ai)")}
      className="boot-seq group mt-auto block w-full cursor-pointer text-left transition-opacity hover:opacity-85 active:scale-[0.99]"
      style={seq(480)}
    >
      <div className="mb-1 flex items-baseline justify-between">
        <ScrambleText text="MVP-7 COPILOT" delay={CONTENT_AT + 540} className="edex-panel-label" />
        <span className="text-[10px] text-[var(--edex-fg-dim)]">
          VISUAL FEED · LIVE
        </span>
      </div>
      <div className="flex items-center justify-between">
        <span className="edex-panel-label">CHANNEL</span>
        <span className="text-[10px] text-[var(--edex-fg-dim)]">
          ONCHAIN-443 · ENCRYPTED
        </span>
      </div>
      <div className="relative mt-1 flex justify-center border border-[var(--edex-line)] bg-[rgba(170,200,205,0.03)] p-2 transition-colors group-hover:border-[var(--edex-acc)]">
        <QAvatar size={140} state={qState} />
        {/* 中央提示：hover 浮现，覆盖在头像上，不占版面空间 */}
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 text-[11px] font-bold tracking-[0.3em] text-[var(--edex-acc)] opacity-0 transition-opacity group-hover:opacity-100">
          ▶ /AI
        </span>
      </div>
    </button>
  );
}

/** 右侧 AGENT 面板：MVP-7 链路 + 区块窗口 + 资产 + 网络流量（对应设计文档 3.6/3.7/3.8/3.9/3.10/3.4 网络态） */
export function MissionPanel() {
  const t = useT();
  const portraitMobile = usePortraitMobile();
  const qState = useWorkstation((s) => s.qState);
  /* 区块窗口：真实块高 + blockTimeSec 驱动的下一区块倒计时 */
  const pulse = usePulse("ethereum");
  const secLeft = useBlockCountdown(pulse);
  const blockTotal = pulse?.blockTimeSec ?? 12;
  const ratio = secLeft != null ? secLeft / blockTotal : 1;
  const cdColor = secLeft != null && secLeft <= 2 ? "text-[#ff6b6b]" : "text-[var(--edex-fg-bright)]";
  /* 资产快照：面板内 PORTFOLIO / RISK 两块共用一次轮询 */
  const pf = usePortfolio();

  return (
    <PanelFrame
      leftLabel="PANEL"
      rightLabel="AGENT"
      labelScrambleAt={3000}
      loaderDelay={LAST}
      className="h-full"
    >
      <div className="edex-scroll flex h-full flex-col gap-4 overflow-y-auto p-3">
        {/* AGENT LINK（MVP-7） */}
        <div className="boot-seq" style={seq(0)}>
          <div className="mb-2 flex items-baseline justify-between">
            <ScrambleText text="AGENT LINK" delay={titleAt(0)} className="edex-panel-label" />
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              ENCRYPTED · ONCHAIN-443
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <AgentLinkState />
            <Field label="COPILOT" value="MVP-7" bright />
            <Field label="PING" value="12ms" />
          </div>
          {/* MVP-7 状态行 */}
          <div className="mt-2 flex items-center justify-between border border-[var(--edex-line)] bg-[rgba(170,200,205,0.04)] px-2 py-1.5">
            <span className="text-[11px] text-[var(--edex-fg-bright)] edex-glow">
              {Q_STATE_TEXT[qState]}
            </span>
            <span className="flex items-end gap-[2px]" aria-hidden>
              {[5, 9, 13, 8, 11, 6].map((h, i) => (
                <span
                  key={i}
                  className={`w-[3px] ${qState === "speaking" ? "breathe bg-[var(--edex-fg)]" : "bg-[rgba(170,200,205,0.25)]"}`}
                  style={{
                    height: qState === "speaking" ? h : 3,
                    animationDelay: `${i * 120}ms`,
                  }}
                />
              ))}
            </span>
          </div>
        </div>

        {/* 多链资产快照（真实读数，失败降级 DEMO） */}
        <PortfolioBlock pf={pf} />

        {/* 区块窗口倒计时（真实块高 + blockTimeSec 驱动，12s 一个 ETH 块） */}
        <div className="boot-seq" style={seq(120)}>
          <div className="mb-1 flex items-baseline justify-between">
            <ScrambleText text="BLOCK WINDOW" delay={CONTENT_AT + 180} className="edex-panel-label" />
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              {pulse ? `ETH #${pulse.blockNumber.toLocaleString("en-US")}` : "下一区块"}
            </span>
          </div>
          <div className="border border-[var(--edex-line)] bg-[rgba(170,200,205,0.03)] px-3 py-2">
            <div
              className={`text-4xl leading-none tracking-widest tabular-nums ${cdColor} ${secLeft != null ? "edex-glow" : ""}`}
            >
              {secLeft == null
                ? "--:--"
                : `0:${String(secLeft).padStart(2, "0")}`}
            </div>
            <div className="mt-2 h-1.5 w-full bg-[rgba(170,200,205,0.14)]">
              <div
                className="h-full bg-[var(--edex-fg)] transition-[width] duration-1000 ease-linear"
                style={{ width: `${Math.max(0, ratio * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-right text-[10px] text-[var(--edex-fg-dim)]">
              {secLeft == null
                ? t_("RPC 降级 · 倒计时不可用", "RPC degraded · countdown offline")
                : pulse
                  ? `baseFee ${pulse.baseFeeGwei.toFixed(2)} GWEI`
                  : "ETH L1"}
            </div>
          </div>
        </div>

        {/* 风险面板（EXPO=真实最大链敞口；ALLOW 演示样张，P2 接 allowance 扫描）
            点击 → 派发 /revoke 命令（切回主终端并执行） */}
        <div className="boot-seq" style={seq(240)}>
          <button
            onClick={() => {
              playUiClick();
              const cmd = "/revoke";
              const ws = useWorkstation.getState();
              ws.pushLine("user", cmd);
              ws.commitCommand(cmd);
              handleCommand(cmd);
            }}
            title="授权风险扫描（/revoke）"
            className="block w-full -m-1 cursor-pointer rounded p-1 text-left transition hover:bg-[rgba(170,200,205,0.05)]"
          >
            <div className="mb-2 flex items-baseline justify-between">
              <ScrambleText text="RISK" delay={CONTENT_AT + 300} className="edex-panel-label" />
              <span className={`text-[10px] ${pf.snap && !pf.failed ? "text-[#8fe3a8]" : pf.snap == null && !pf.failed ? "text-[var(--edex-fg-dim)]" : "text-[#ffcc77]"}`}>
                {pf.snap && !pf.failed ? "EXPO LIVE" : pf.snap == null && !pf.failed ? "SYNC" : "DEMO SAMPLE"}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <RiskExpo pf={pf} />
              <Field label="ALLOW" value="2" sub={t("活跃授权 · 样张", "active · sample")} danger />
              <Field label="SIGS" value={pulse ? String(pulse.whaleTxs.length) : "—"} sub="最新区块大额" />
            </div>
          </button>
        </div>

        {/* 网络流量（移植自 eDEX NETWORK TRAFFIC，叙事包装为拦截通道流量） */}
        <div className="boot-seq [@media(max-height:899px)]:hidden" style={seq(GAP * 3)}>
          <div className="mb-1 flex items-baseline justify-between">
            <ScrambleText text="NETWORK TRAFFIC" delay={titleAt(GAP * 3)} className="edex-panel-label" />
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              UP / DOWN, MB/S
            </span>
          </div>
          <div className="mb-2 flex items-center justify-between">
            <span className="edex-panel-label">TOTAL</span>
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              158 MB OUT, 1.32 GB IN
            </span>
          </div>
          <LineGraph height={70} points={40} seed={0.5} min={0.1} max={0.9} intervalMs={900} />
        </div>

        {/* Agent Q 视觉信号：移动竖屏时由 workstation 页提出到页面顶部，此处不重复渲染（避免双份 video 播放） */}
        {!portraitMobile && <AgentQFeed />}
      </div>
    </PanelFrame>
  );
}
