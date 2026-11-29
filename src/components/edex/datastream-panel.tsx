"use client";

import { useEffect, useRef, useState } from "react";
import { PanelFrame } from "./panel-frame";
import { ScrambleText } from "./scramble-text";
import { t_ } from "@/lib/lang";
import { usePulse, useMarket } from "@/lib/live";
import { useWorkstation } from "@/stores/workstation";
import { playUiClick } from "@/lib/sfx";

const short = (addr: string) =>
  addr.length > 12 ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : addr;

/** 真实信号条目：text 渲染文本；addr 非空 = 可点击，联动终端查询该地址资产 */
interface SignalEntry {
  text: string;
  addr?: string;
}

/** 数据流日志模板（就地双语，makeLog 运行时按当前语言取值） */
const TEMPLATES: Array<[string, string]> = [
  ["鲸鱼转账 2,400 ETH", "WHALE MOVE 2,400 ETH"],
  ["V3 报价 解析中...", "V3 QUOTE resolving..."],
  ["新池部署 Base", "NEW POOL deployed on Base"],
  ["无限授权 检出", "UNLIMITED APPROVAL detected"],
  ["MVP-7 在线", "MVP-7 online"],
  ["区块 #22,187,4xx 已确认", "BLOCK #22,187,4xx finalized"],
  ["Multicall3 聚合 30→5 RPC", "MULTICALL3 30→5 RPC"],
  ["RPC 链路 稳定", "RPC LINK stable"],
  ["内存池 心跳正常", "MEMPOOL heartbeat nominal"],
  ["fee tier 遍历 完成", "FEE TIER sweep complete"],
  ["Copilot 上下文 缓存命中", "COPILOT context cache hit"],
  ["资产快照 索引更新", "PORTFOLIO snapshot updated"],
];

function makeLog() {
  const addr = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, "0");
  const [zh, en] = TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)];
  const tpl = t_(zh, en);
  const status = Math.random() > 0.5 ? "0x00" : "OK";
  return `0x7f${addr}...  ${tpl}  ${status}`;
}

interface LogLine {
  id: number;
  text: string;
  /** 行配色档位：0 亮 / 1 中 / 2 暗 */
  tone: 0 | 1 | 2;
  /** 非空 = 鲸鱼/ERC-20 大额行，点击联动终端查询该地址 */
  addr?: string;
}

/** 开机后数据流压轴启动（晚于键盘与左右侧组件），首行前再留呼吸空隙 */
const STREAM_START_AT = 4600;
const GAP_MIN = 1000;
const GAP_MAX = 5000;
const MAX_LINES = 50;

/**
 * 底部左侧数据流面板（对应设计文档 3.11，eDEX FILESYSTEM 位）。
 * 有机节奏：每行先以乱码打字机解码浮现，随后随机 1~5 秒的
 * 呼吸间隔，下一行再同样浮现——拒绝固定频率的机械感。
 */
export function DataStreamPanel() {
  const [lines, setLines] = useState<LogLine[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);
  /* 真实信号队列：pulse/market 到货时入队，推送循环优先消费（真实数据占比约六成） */
  const realQueue = useRef<SignalEntry[]>([]);

  /* 真实链上信号：区块确认 + 鲸鱼原生币转账 + ERC-20 大额 Transfer（鲸鱼行携带地址供点击联动） */
  const pulse = usePulse("ethereum");
  useEffect(() => {
    if (!pulse) return;
    realQueue.current.push({
      text: `LIVE › BLOCK #${pulse.blockNumber.toLocaleString("en-US")} · ${pulse.txCount} TX · ${pulse.baseFeeGwei.toFixed(2)} GWEI`,
    });
    for (const w of pulse.whaleTxs.slice(0, 2)) {
      realQueue.current.push({
        text: `LIVE › WHALE ${w.valueNative.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${pulse.nativeSymbol} · ${short(w.from)} → ${short(w.to)}`,
        addr: w.to,
      });
    }
    for (const w of (pulse.erc20Whales ?? []).slice(0, 2)) {
      const usd = w.usdValue != null ? ` ($${Math.round(w.usdValue).toLocaleString("en-US")})` : "";
      realQueue.current.push({
        text: `LIVE › ERC20 ${w.tokenSymbol} ${w.amount.toLocaleString("en-US", { maximumFractionDigits: 1 })}${usd} · ${short(w.from)} → ${short(w.to)}`,
        addr: w.to,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse?.blockNumber]);

  /* 真实市场信号：trending / 涨跌榜 */
  const market = useMarket();
  useEffect(() => {
    if (!market) return;
    const top = market.trending?.[0];
    const g = market.gainers?.[0];
    const l = market.losers?.[0];
    if (top) realQueue.current.push({ text: `LIVE › TRENDING ${top.symbol}${top.change24h != null ? ` ${top.change24h >= 0 ? "+" : ""}${top.change24h.toFixed(1)}%` : ""}` });
    if (g) realQueue.current.push({ text: `LIVE › GAINER ${g.symbol} ${g.change24h != null ? `+${g.change24h.toFixed(1)}%` : ""}` });
    if (l) realQueue.current.push({ text: `LIVE › LOSER ${l.symbol} ${l.change24h != null ? `${l.change24h.toFixed(1)}%` : ""}` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market]);

  useEffect(() => {
    let timer: number;
    let cancelled = false;

    const push = () => {
      if (cancelled) return;
      /* 队列里有真实信号 → 按类型掷骰消费（鲸鱼/ERC-20 大额 85%，区块/行情 65%），否则走本地模板 */
      const realEntry = realQueue.current.shift();
      const isWhale = realEntry != null && (realEntry.text.startsWith("LIVE › WHALE") || realEntry.text.startsWith("LIVE › ERC20"));
      const useReal = realEntry != null && Math.random() < (isWhale ? 0.85 : 0.65);
      const text = useReal && realEntry ? realEntry.text : makeLog();
      const r = Math.random();
      setLines((prev) => [
        ...prev.slice(-(MAX_LINES - 1)),
        {
          id: idRef.current++,
          text,
          tone: useReal ? 0 : r < 0.14 ? 0 : r < 0.45 ? 1 : 2,
          addr: useReal ? realEntry?.addr : undefined,
        },
      ]);
      timer = window.setTimeout(
        push,
        GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN),
      );
    };

    timer = window.setTimeout(push, STREAM_START_AT);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  const toneColor = (tone: 0 | 1 | 2) =>
    tone === 0
      ? "var(--edex-fg-bright)"
      : tone === 1
        ? "var(--edex-fg)"
        : "var(--edex-fg-dim)";

  /* 信号行点击联动（引导层 5）：把鲸鱼地址填进终端，提示回车查其资产 */
  const probeAddress = (addr: string) => {
    playUiClick();
    const ws = useWorkstation.getState();
    ws.setTerminalTab("MAIN SHELL");
    ws.requestTerminalFocus();
    ws.pushLine(
      "system",
      t_(`HINT › 已把 ${short(addr)} 填入终端，回车执行 /portfolio 查询其多链资产。`, `HINT › ${short(addr)} filled into the prompt — press Enter to run /portfolio.`),
    );
    ws.setInput(`/portfolio ${addr}`);
  };

  return (
    <PanelFrame
      leftLabel="DATASTREAM"
      rightLabel="SIGNAL FEED · LIVE"
      labelScrambleAt={3000}
      loaderDelay={200}
      className="h-full"
    >
      <div
        ref={scrollRef}
        className="edex-scroll boot-seq h-full min-h-0 overflow-y-auto p-3 text-[11px] leading-relaxed [overflow-anchor:none]"
        style={{ "--boot-delay": "3400ms" } as React.CSSProperties}
      >
        {lines.map((l) => {
          const clickable = l.addr != null;
          return (
            <div
              key={l.id}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={clickable ? () => probeAddress(l.addr as string) : undefined}
              onKeyDown={
                clickable
                  ? (e) => {
                      if (e.key === "Enter") probeAddress(l.addr as string);
                    }
                  : undefined
              }
              title={clickable ? t_("点击在终端查询该地址的资产", "Click to probe this address in the terminal") : undefined}
              className={`whitespace-nowrap ${clickable ? "cursor-pointer transition hover:bg-[rgba(170,200,205,0.08)]" : ""}`}
              style={{ color: toneColor(l.tone) }}
            >
              <ScrambleText text={l.text} speed={16} />
            </div>
          );
        })}
        <span className="edex-cursor inline-block h-3.5 w-2 translate-y-[3px] bg-[var(--edex-fg-bright)]" />
      </div>
    </PanelFrame>
  );
}
