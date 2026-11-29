"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { PanelFrame } from "./panel-frame";
import { LineGraph } from "./line-graph";
import { Globe, type GlobeTone } from "./globe";
import { ScrambleText } from "./scramble-text";
import { useWorkstation } from "@/stores/workstation";
import { playUiClick } from "@/lib/sfx";
import { handleCommand } from "@/lib/commands";
import { requestBgm, useBgm } from "@/lib/bgm";
import { useT, t_ } from "@/lib/lang";

/* ============ MISSION LIST（引导层 2：上手任务清单） ============ */

const MISSIONS: { key: string; cmd: string; label: string; labelEn: string }[] = [
  { key: "status", cmd: "/status", label: "工作站自检", labelEn: "self-check" },
  { key: "gas", cmd: "/gas", label: "Gas 脉搏", labelEn: "gas pulse" },
  { key: "portfolio", cmd: "/portfolio", label: "多链资产", labelEn: "portfolio" },
  { key: "swap", cmd: "/swap", label: "V3 实时报价", labelEn: "V3 quote" },
  { key: "revoke", cmd: "/revoke", label: "授权风险扫描", labelEn: "allowance scan" },
  { key: "ai", cmd: "/ai", label: "问 MVP-7", labelEn: "ask MVP-7" },
];

/** 单条任务：点击 = 派发对应命令（终端回显 + 执行），完成打 [OK] */
function MissionRow({
  cmd,
  label,
  done,
}: {
  cmd: string;
  label: string;
  done: boolean;
}) {
  const t = useT();
  return (
    <button
      onClick={() => {
        playUiClick();
        const ws = useWorkstation.getState();
        ws.setTerminalTab("MAIN SHELL");
        ws.requestTerminalFocus();
        ws.pushLine("user", cmd);
        ws.commitCommand(cmd);
        handleCommand(cmd);
      }}
      title={t(`在终端执行 ${cmd}`, `Run ${cmd} in the terminal`)}
      className="flex w-full cursor-pointer items-center justify-between px-1 py-0.5 text-left transition hover:bg-[rgba(170,200,205,0.06)]"
    >
      <span className="text-[11px]">
        <span className={done ? "text-[#8fe3a8]" : "text-[var(--edex-fg-dim)]"}>
          {done ? "[OK]" : "[ · ]"}
        </span>
        <span className={`ml-2 ${done ? "text-[var(--edex-fg-dim)] line-through decoration-[rgba(170,200,205,0.4)]" : "text-[var(--edex-fg)]"}`}>
          {cmd}
        </span>
      </span>
      <span className="text-[10px] text-[var(--edex-fg-dim)]">{label}</span>
    </button>
  );
}

/** MISSION LIST 块：完成度进度条 + 全部完成徽章 */
function MissionList({ delay }: { delay: number }) {
  const t = useT();
  const missions = useWorkstation((s) => s.missions);
  const done = MISSIONS.filter((m) => missions[m.key]).length;
  const all = done === MISSIONS.length;
  return (
    <div
      className="boot-seq border border-[var(--edex-line)] bg-[rgba(170,200,205,0.03)] px-2 py-2"
      style={{ "--boot-delay": `${CONTENT_AT + delay}ms` } as React.CSSProperties}
    >
      <div className="mb-1.5 flex items-baseline justify-between">
        <ScrambleText text="MISSION LIST" delay={CONTENT_AT + delay + 140} className="edex-panel-label" />
        <span className={`text-[10px] tabular-nums ${all ? "text-[#ffd700]" : "text-[var(--edex-fg-dim)]"}`}>
          {done}/{MISSIONS.length}
        </span>
      </div>
      <div className="flex flex-col">
        {MISSIONS.map((m) => (
          <MissionRow key={m.key} cmd={m.cmd} label={t(m.label, m.labelEn)} done={!!missions[m.key]} />
        ))}
      </div>
      <div className="mt-1.5 h-1 w-full bg-[rgba(170,200,205,0.14)]">
        <div
          className="h-full transition-[width] duration-500"
          style={{
            width: `${(done / MISSIONS.length) * 100}%`,
            background: all ? "#ffd700" : "var(--edex-fg)",
          }}
        />
      </div>
      {all && (
        <div className="mt-1 text-[10px] tracking-[0.2em] text-[#ffd700] edex-glow">
          {t_("▊ CERTIFIED OPERATOR", "▊ CERTIFIED OPERATOR")}
        </div>
      )}
    </div>
  );
}

/**
 * 开机序列节奏（与 workstation page.tsx stage 5 对齐，booted 于 3200ms）：
 * 组件从上到下逐个显现（GAP 间隔），标题乱码打字机与块渐显同步；
 * WORLD VIEW 作为重型组件延后 LATE，错峰避免同帧动效过多卡顿；
 * 空档期由 PanelFrame 的闪烁 LOADING 占位兜底（loaderDelay = 最后一块显现时刻）。
 */
const CONTENT_AT = 3200;
const GAP = 200;
const LATE = 550;
/** 本面板最后一块内容的 boot-delay（相对 CONTENT_AT） */
const LAST = GAP * 5 + GAP + LATE;
const seq = (d: number) =>
  ({ "--boot-delay": `${CONTENT_AT + d}ms` }) as React.CSSProperties;
const titleAt = (d: number) => CONTENT_AT + d + 140;

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex flex-col leading-tight">
      <span className="edex-panel-label">{label}</span>
      <span className="text-sm text-[var(--edex-fg-bright)]">{value}</span>
      {sub ? (
        <span className="text-[10px] text-[var(--edex-fg-dim)]">{sub}</span>
      ) : null}
    </div>
  );
}

/** 确定性伪随机点阵（eDEX 内存网格） */
function MemoryGrid() {
  const cells = useMemo(() => {
    const arr: boolean[] = [];
    let s = 7;
    for (let i = 0; i < 30 * 5; i++) {
      s = (s * 9301 + 49297) % 233280;
      arr.push(s / 233280 < 0.46);
    }
    return arr;
  }, []);
  return (
    <div
      className="grid gap-[2px] opacity-60"
      style={{ gridTemplateColumns: "repeat(30, minmax(0, 1fr))" }}
    >
      {cells.map((on, i) => (
        <span
          key={i}
          className="aspect-square"
          style={{
            background: on
              ? "var(--edex-fg)"
              : "rgba(170,200,205,0.14)",
          }}
        />
      ))}
    </div>
  );
}

/** AUDIO 电平条：确定性伪随机参数的装饰性动态波形（非真实频谱） */
function AudioBars({ live }: { live: boolean }) {
  const bars = useMemo(() => {
    const arr: { dur: number; delay: number; opacity: number }[] = [];
    let s = 13;
    for (let i = 0; i < 48; i++) {
      s = (s * 9301 + 49297) % 233280;
      const r = s / 233280;
      arr.push({
        dur: 0.55 + r * 0.75,
        delay: -r * 1.3,
        opacity: 0.45 + r * 0.55,
      });
    }
    return arr;
  }, []);
  return (
    <div className="flex h-6 items-end gap-[3px] overflow-hidden ">
      {bars.map((b, i) => (
        <span
          key={i}
          className={`w-full rounded-[1px] ${live ? "eq-bar" : ""}`}
          style={{
            height: "100%",
            background: "var(--edex-fg)",
            opacity: live ? b.opacity*0.2 : 0.01,
            transform: live ? undefined : "scaleY(0.14)",
            transformOrigin: "bottom",
            animationDuration: `${b.dur}s`,
            animationDelay: `${b.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

/**
 * TOP PROCESSES 进程模拟：
 * - jitter tick（2.5~4s 随机间隔）：每个进程 cpu 围绕基线随机游走并缓慢回归基线；
 * - burst（30~60s 随机间隔）：随机挑 1~2 个非榜首进程 CPU 突增登顶 → 触发排序变化；
 * - 排序按 cpu 降序实时计算，行用 framer-motion layout 做上下滑动换位；
 * - 数值用 RollingNumber 做 600ms ease-out 滚动补间（小跳流过中间小数，大跳快速窜升）。
 */
const PROC_DEFS = [
  { pid: 5636, name: "报价路由", nameEn: "Quote Router", run: 62.3, idle: 0.2 },
  { pid: 2404, name: "雷达信号", nameEn: "Radar Feed", run: 41.4, idle: 0.1 },
  { pid: 1137, name: "MVP-7 推理", nameEn: "MVP-7 Inference", run: 12.1, idle: 0.0 },
  { pid: 2316, name: "资产同步", nameEn: "Portfolio Sync", run: 2.0, idle: 2.0 },
  { pid: 5627, name: "bitmvp-core", nameEn: "bitmvp-core", run: 1.8, idle: 1.8 },
] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** 异步命令 → 进程名映射：执行中插入 TOP PROCESSES 榜首（CPU 70~90 快速抖动） */
const ACTIVE_PROC_PID = 7302;
const PROC_NAME_BY_CMD: Record<string, { name: string; nameEn: string }> = {
  "/portfolio": { name: "多链资产解析", nameEn: "Multi-chain Resolve" },
  "/swap": { name: "V3 报价引擎", nameEn: "V3 Quote Engine" },
  "/signals": { name: "信号雷达扫描", nameEn: "Radar Sweep" },
  "/revoke": { name: "授权风险扫描", nameEn: "Allowance Audit" },
  "/ai": { name: "MVP-7 推理", nameEn: "MVP-7 Inference" },
  "/demo": { name: "自动驾驶", nameEn: "Auto Pilot" },
  "/gas": { name: "Gas 遥测", nameEn: "Gas Telemetry" },
  "/status": { name: "系统自检", nameEn: "Self-check" },
  "/help": { name: "命令检索", nameEn: "Cmd Index" },
};

/** 数值滚动补间：value 变化时从当前显示值平滑数到新值（600ms ease-out，1 位小数） */
function RollingNumber({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const displayRef = useRef(value);
  useEffect(() => {
    const from = displayRef.current;
    if (from === value) return;
    const start = performance.now();
    const dur = 600;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = from + (value - from) * eased;
      displayRef.current = v;
      setDisplay(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular-nums text-[var(--edex-fg-dim)]">{display.toFixed(1)}%</span>;
}

/** 进程 CPU 模拟：targets 为每个进程的目标 CPU 值（渲染时降序排序） */
function useProcessSim(running: boolean) {
  const [targets, setTargets] = useState<number[]>(() => PROC_DEFS.map((d) => d.idle));
  const targetsRef = useRef(targets);
  const set = (next: number[]) => {
    targetsRef.current = next;
    setTargets(next);
  };

  // 任务运行状态切换：基线整体迁移（数值由 RollingNumber 平滑滚过去）
  useEffect(() => {
    set(PROC_DEFS.map((d) => (running ? d.run : d.idle)));
  }, [running]);

  // jitter tick：围绕基线随机游走 + 缓慢回归（间隔 2.5~4s 随机）
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (alive && !document.hidden) {
        const next = targetsRef.current.map((t, i) => {
          const base = running ? PROC_DEFS[i].run : PROC_DEFS[i].idle;
          const pulled = t + (base - t) * 0.35;
          const noise = (Math.random() - 0.5) * Math.max(base * 0.6, 0.12);
          return clamp(pulled + noise, base * 0.2, base * 2.2);
        });
        set(next);
      }
      timer = setTimeout(tick, rand(2500, 4000));
    };
    timer = setTimeout(tick, rand(2500, 4000));
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [running]);

  // burst：随机挑 1~2 个非榜首进程突增登顶，触发排序变化（间隔 30~60s 随机）
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const burst = () => {
      if (alive && !document.hidden) {
        const topIdx = targetsRef.current.indexOf(Math.max(...targetsRef.current));
        const candidates = PROC_DEFS.map((_, i) => i).filter((i) => i !== topIdx);
        const count = Math.random() < 0.6 ? 1 : 2;
        const picked = candidates.sort(() => Math.random() - 0.5).slice(0, count);
        const top = Math.max(...targetsRef.current);
        const next = [...targetsRef.current];
        for (const i of picked) {
          const base = running ? PROC_DEFS[i].run : PROC_DEFS[i].idle;
          // 略压过当前榜首即可登顶；同时不低于自身基线的 2 倍，保证待机时也有可观跳动
          next[i] = Math.max(top * rand(1.05, 1.3), base * rand(2, 4), 0.5);
        }
        set(next);
      }
      timer = setTimeout(burst, rand(30000, 60000));
    };
    timer = setTimeout(burst, rand(30000, 60000));
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [running]);

  return PROC_DEFS.map((d, i) => ({ ...d, cpu: targets[i] })).sort((a, b) => b.cpu - a.cpu);
}

/** 左侧 SYSTEM 面板：时钟 + 工作站状态 + CPU + 进程（对应设计文档 3.1/3.2/3.3/3.4/3.5） */
export function SystemPanel() {
  const router = useRouter();
  const now = useClock();
  const taskState = useWorkstation((s) => s.countdownState);
  const thinking = useWorkstation((s) => s.qState === "thinking");
  /* 最近一条命令：执行中映射成进程名插入 TOP PROCESSES 榜首 */
  const lastCmdRef = useWorkstation((s) => s.commandHistory.at(-1) ?? "");
  const time = now
    ? now.toLocaleTimeString("en-GB", { hour12: false })
    : "--:--:--";
  const dateStr = now
    ? now
        .toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
        .toUpperCase()
    : "--- --";
  const uptime = useUptime();

  const running = taskState === "running" || taskState === "critical" || taskState === "warning";
  const procs = useProcessSim(running);
  const t = useT();

  /* 活动进程 CPU：执行期间 700ms 快速抖动（70~90），停止后从列表消失 */
  const [activeCpu, setActiveCpu] = useState(78);
  useEffect(() => {
    if (!thinking) return;
    setActiveCpu(rand(72, 88));
    const id = window.setInterval(() => setActiveCpu(rand(70, 90)), 700);
    return () => window.clearInterval(id);
  }, [thinking]);

  /* WORLD VIEW 地球仪线条色：命令执行 / 链上信号活跃=红色闪烁，其余白（待机） */
  const globeTone: GlobeTone = running || thinking ? "alert" : "idle";

  /* 合成进程榜：执行中把任务进程（CPU 70~90）插入并置顶 */
  const cmdWord = lastCmdRef.split(/\s+/)[0]?.toLowerCase() ?? "";
  const activeDef = PROC_NAME_BY_CMD[cmdWord];
  const procRows: { pid: number; name: string; nameEn: string; cpu: number; active: boolean }[] =
    (() => {
      const base = procs.map((p) => ({
        pid: p.pid,
        name: p.name,
        nameEn: p.nameEn,
        cpu: p.cpu,
        active: false,
      }));
      if (!(thinking && activeDef)) return base;
      return [
        ...base,
        {
          pid: ACTIVE_PROC_PID,
          name: activeDef.name,
          nameEn: activeDef.nameEn,
          cpu: activeCpu,
          active: true,
        },
      ].sort((a, b) => b.cpu - a.cpu);
    })();

  return (
    <PanelFrame
      leftLabel="PANEL"
      rightLabel="SYSTEM"
      labelScrambleAt={3000}
      loaderDelay={LAST}
      className="h-full"
    >
      <div className="edex-scroll flex h-full flex-col gap-3 overflow-y-auto p-3">
        {/* 时钟 */}
        <div className="boot-seq edex-glow text-5xl leading-none tracking-widest text-[var(--edex-fg-bright)] tabular-nums" style={seq(0)}>
          {time}
        </div>

        {/* 日期 / 在线 / 系统 / 电量 */}
        <div className="boot-seq grid grid-cols-4 gap-2 border-y border-[var(--edex-line)] py-2" style={seq(GAP)}>
          <Stat label="DATE" value={dateStr} />
          <Stat label="UPTIME" value={uptime} />
          <Stat label="TYPE" value="bitmvp-os" />
          <Stat label="POWER" value="CHARGE" />
        </div>

        {/* 操作员状态（点击回主终端触发 /portfolio） */}
        <button
          onClick={() => { playUiClick(); router.refresh(); }}
          title="多链资产总览（MAIN SHELL 输入 /portfolio）"
          className="boot-seq grid w-full cursor-pointer grid-cols-3 gap-2 text-left transition hover:bg-[rgba(170,200,205,0.05)]"
          style={seq(GAP * 2)}
        >
          <Stat label="OPERATOR" value="MVP-OS" sub="链上工作台" />
          <Stat label="CHAINS" value="5" sub="RPC 矩阵在线" />
          <Stat label="CHASSIS" value="Command" sub="指挥中心" />
        </button>

        {/* MISSION LIST：上手任务（点击任务 = 终端执行对应命令，完成自动打勾） */}
        <MissionList delay={GAP * 2 + 60} />

        {/* CPU 折线（垂直空间不足时隐藏，为 WORLD VIEW 让位） */}
        <div className="boot-seq [@media(max-height:899px)]:hidden" style={seq(GAP * 3)}>
          <div className="mb-1 flex items-baseline justify-between">
            <ScrambleText text="CPU USAGE" delay={titleAt(GAP * 3)} className="edex-panel-label" />
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              信号处理单元
            </span>
          </div>
          <div className="mb-1 flex items-center justify-between text-[10px]">
            <span className="text-[var(--edex-fg-bright)]">#1-4</span>
            <span className="text-[var(--edex-fg-dim)]">
              Avg. {running ? "67%" : "17%"}
            </span>
          </div>
          <LineGraph
            seed={running ? 0.65 : 0.18}
            min={running ? 0.45 : 0.06}
            max={running ? 0.9 : 0.28}
            intervalMs={1100}
          />
        </div>

        {/* 内存网格 */}
        <div className="boot-seq" style={seq(GAP * 4)}>
          <div className="mb-1 flex items-baseline justify-between">
            <ScrambleText text="MEMORY" delay={titleAt(GAP * 4)} className="edex-panel-label" />
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              任务缓冲区
            </span>
          </div>
          <MemoryGrid />
        </div>

        {/* 任务进程（CPU 模拟：随机游走 + burst 重排 + 滚动数值 + layout 换位动画） */}
        <div className="boot-seq" style={seq(GAP * 5)}>
          <div className="mb-1 flex items-baseline justify-between">
            <ScrambleText text="TOP PROCESSES" delay={titleAt(GAP * 5)} className="edex-panel-label" />
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              PID | NAME | CPU
            </span>
          </div>
          <ul className="flex flex-col gap-1 text-xs">
            {procRows.map((p) => (
              <motion.li
                key={p.pid}
                layout="position"
                transition={{ layout: { duration: 0.45, ease: "easeOut" } }}
                className="flex items-center justify-between"
              >
                <span className="flex gap-2">
                  <span className={`tabular-nums ${p.active ? "text-[#ffcc77]" : "text-[var(--edex-fg-dim)]"}`}>
                    {p.pid}
                  </span>
                  <span
                    className={`${p.active ? "proc-running text-[#ffcc77]" : "text-[var(--edex-fg-bright)]"}`}
                  >
                    {t(p.name, p.nameEn)}
                  </span>
                </span>
                {p.active ? (
                  <span className="proc-running tabular-nums text-[#ffcc77]">{p.cpu.toFixed(1)}%</span>
                ) : (
                  <RollingNumber value={p.cpu} />
                )}
              </motion.li>
            ))}
          </ul>
        </div>

        {/* 音频监控：背景音乐播放状态 + 装饰性电平条（紧凑单行块） */}
        <AudioBlock delay={GAP * 6} />

        {/* 世界视图（RPC 矩阵端点，贴底；错峰延后显现） */}
        <div className="boot-seq mt-auto" style={seq(GAP * 5 + GAP + LATE)}>
          <div className="mb-1 flex items-baseline justify-between">
            <ScrambleText text="WORLD VIEW" delay={titleAt(GAP * 6 + LATE)} className="edex-panel-label" />
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              TARGET: ETH L1
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="edex-panel-label">ENDPOINT LAT/LON</span>
            <span className="text-[10px] text-[var(--edex-fg-dim)]">
              51.5074, -0.1278
            </span>
          </div>
          <div className="flex justify-center py-1">
            <Globe size={150} endpoint={{ x: -0.15, y: -0.35 }} tone={globeTone} />
          </div>
        </div>
      </div>
    </PanelFrame>
  );
}

/** AUDIO 监控块：背景音乐状态 + 电平条 + 播放/暂停（与底部 BgmToggle、启动页共享同一引擎） */
function AudioBlock({ delay }: { delay: number }) {
  const bgmOn = useBgm();
  return (
    <div
      className="boot-seq border-t border-[var(--edex-line)] py-2"
      style={{ "--boot-delay": `${CONTENT_AT + delay}ms` } as React.CSSProperties}
    >
      <div className="mb-1 flex items-baseline justify-between ">
        <ScrambleText
          text="AUDIO MONITOR"
          delay={CONTENT_AT + delay + 140}
          className="edex-panel-label"
        />
        <button
          onClick={() => requestBgm(!bgmOn)}
          className="text-[10px] tracking-widest text-[var(--edex-acc)] transition hover:text-[var(--edex-bright)]"
        >
          {bgmOn ? "▮▮ OFF" : "▶ ON"}
        </button>
      </div>
      <AudioBars live={bgmOn} />
    </div>
  );
}

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** 会话 UPTIME：以挂载时刻为起点持续计时。
 * 不依赖 now（时钟每秒刷新会令 effect 重跑、起点被重置，导致读数永远停在 0:00:00/01） */
function useUptime() {
  const [uptime, setUptime] = useState("0:00:00");
  useEffect(() => {
    const start = Date.now();
    const tick = () => {
      const s = Math.floor((Date.now() - start) / 1000);
      setUptime(
        `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`,
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return uptime;
}
