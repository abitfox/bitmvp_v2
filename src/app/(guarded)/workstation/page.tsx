"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import { SystemPanel } from "@/components/edex/system-panel";
import { TerminalPanel } from "@/components/edex/terminal-panel";
import { MissionPanel, AgentQFeed } from "@/components/edex/mission-panel";
import { DataStreamPanel } from "@/components/edex/datastream-panel";
import { Keyboard } from "@/components/edex/keyboard";
import { WorkstationControls } from "@/components/edex/workstation-controls";
import { BootOverlay } from "@/components/edex/boot-overlay";
import { StatusStrip } from "@/components/edex/status-strip";
import { ScrambleText } from "@/components/edex/scramble-text";
import { useWorkstation } from "@/stores/workstation";
import {
  unlockBootAudio,
  playBootBlip,
  playBootSweep,
  playBootEngage,
} from "@/lib/sfx";

/** 桌面断点检测（与布局 lg 分支一致）：SSR 首帧按桌面渲染，挂载后校正，规避水合不一致 */
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return isDesktop;
}

/** 竖屏检测（仅移动端分支消费；横屏窄窗走页签布局） */
function useIsPortrait() {
  const [isPortrait, setIsPortrait] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(orientation: portrait)");
    const sync = () => setIsPortrait(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return isPortrait;
}

/** 移动端面板页签：单面板全屏 + 顶部页签切换（桌面端不渲染） */
function MobileTabs({
  tab,
  setTab,
}: {
  tab: string;
  setTab: (t: string) => void;
}) {
  const tabs = [
    { id: "terminal", label: "TERM", title: "终端" },
    { id: "agent", label: "AGENT", title: "副官" },
    { id: "system", label: "SYS", title: "系统" },
    { id: "feed", label: "FEED", title: "数据流" },
    { id: "keys", label: "KEYS", title: "键盘" },
  ];
  return (
    <nav className="flex shrink-0 gap-1 overflow-x-auto">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => setTab(t.id)}
          title={t.title}
          className={`edex-panel-label shrink-0 border px-2.5 py-1.5 tracking-[0.25em] transition ${
            tab === t.id
              ? "border-[var(--edex-acc)] bg-[rgba(170,200,205,0.1)] text-[var(--edex-acc)]"
              : "border-[var(--edex-line)] bg-[rgba(7,13,16,0.72)] text-[var(--edex-fg-dim)]"
          }`}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}

/**
 * 开机序列状态机（照搬黑客英语）：
 * 0 待命 → 1 矩形框渐显 → 2 Loading 乱码+进度条 → 3 Loading 隐/矩形扩张
 * → 4 覆盖层淡出露出面板外框 → 5 内容 .boot-seq 节奏显现 → 6 卸载覆盖层
 * 各阶段伴随 Web Audio 合成音效（自动播放策略拦截时静默跳过）。
 */
export default function WorkstationPage() {
  const router = useRouter();
  const { address, status } = useAccount();
  const [stage, setStage] = useState(0);
  const isDesktop = useIsDesktop();
  const isPortrait = useIsPortrait();
  const [mobileTab, setMobileTab] = useState("terminal");
  const [authed, setAuthed] = useState<boolean | null>(null);

  /* 门禁：钱包已连接，或游客模式（首页入口已写入 sessionStorage 标记）才放行；
   * 关键 › wagmi 持久化连接在挂载初期 status 会短暂处于 "disconnected"→"reconnecting"，
   * 若此时立即踢回首页会造成「进站闪黑屏又弹回」的体感。因此：
   *  - 已连接 / 游客标记 → 放行；
   *  - 重连中 → 静候（不重定向）；
   *  - 确认断开 → 延迟 600ms 踢回首页（期间状态翻转为重连则自动取消）。 */
  useEffect(() => {
    if (address) {
      setAuthed(true);
      return;
    }
    let guest = false;
    try {
      guest = sessionStorage.getItem("bitmvp.guest") === "1";
    } catch {
      /* 忽略 */
    }
    if (guest) {
      setAuthed(true);
      return;
    }
    if (status === "connecting" || status === "reconnecting") return;
    const t = window.setTimeout(() => router.replace("/"), 600);
    return () => window.clearTimeout(t);
  }, [address, status, router]);

  useEffect(() => {
    if (authed !== true) return;

    // 引导任务进度回填（sessionStorage，本会话内刷新不丢）
    useWorkstation.getState().hydrateMissions();

    // 尽早解锁音频；首次手势时再次尝试（直接刷新进入的场景）
    unlockBootAudio();
    const unlock = () => unlockBootAudio();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);

    // 回访（本会话开机序列已走过）：跳过覆盖层直接呈现内容，不重放演出
    if (useWorkstation.getState().hasBooted) {
      setStage(6);
      return () => {
        window.removeEventListener("pointerdown", unlock);
        window.removeEventListener("keydown", unlock);
      };
    }

    const timers = [
      window.setTimeout(() => {
        setStage(1);
        playBootBlip();
      }, 80),
      window.setTimeout(() => {
        // stage 2 的解码声由覆盖层乱码文字的打字 tick 音承担（与解码逐帧同步）
        setStage(2);
      }, 500),
      window.setTimeout(() => {
        setStage(3);
        playBootSweep();
      }, 2200),
      window.setTimeout(() => {
        setStage(4);
        playBootEngage();
      }, 2900),
      window.setTimeout(() => {
        // 内容开始显现即视为已开机：此后导航返回不再重放
        setStage(5);
        useWorkstation.getState().markBooted();
      }, 3200),
      window.setTimeout(() => setStage(6), 5600),
    ];
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [authed]);

  /* 门禁未判定：渲染「建立上行链路」引导画面（不是纯黑屏，避免进站体感断裂）；
   * 判定为未授权时短暂展示 VERIFYING 后被踢回首页 */
  if (authed !== true) {
    return (
      <main className="edex edex-scanlines h-dvh-safe w-screen overflow-hidden">
        <div className="flex h-full items-center justify-center px-4">
          <div className="relative border border-[var(--edex-line-strong)] bg-[var(--edex-bg-2)] px-8 py-7 shadow-[0_0_24px_rgba(127,179,186,0.08)]">
            {(["left-0 top-0 border-l border-t", "right-0 top-0 border-r border-t", "bottom-0 left-0 border-b border-l", "bottom-0 right-0 border-b border-r"] as const).map(
              (pos) => (
                <span key={pos} className={`absolute h-4 w-4 border-[var(--edex-acc)] ${pos}`} />
              ),
            )}
            <div className="flex flex-col items-center gap-3">
              <ScrambleText text="ESTABLISHING UPLINK" speed={26} sound className="edex-glow text-sm tracking-[0.3em] text-[var(--edex-fg-bright)]" />
              <ScrambleText text="VERIFYING OPERATOR CREDENTIALS ..." delay={350} speed={28} sound className="text-[10px] tracking-[0.25em] text-[var(--edex-fg-dim)]" />
              <div className="mt-1 h-px w-44 overflow-hidden bg-[rgba(170,200,205,0.14)]">
                <div className="h-full w-full origin-left animate-pulse bg-[var(--edex-fg)]" />
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main
      className={`edex edex-scanlines relative h-dvh-safe w-screen overflow-hidden p-2 ${
        stage >= 5 ? "booted" : ""
      }`}
    >
      <div className="mx-auto flex h-fill-safe max-w-[1920px] flex-col gap-2">
        {/* 引导层状态条：我是谁 · 连着哪 · 数据多新鲜（三种布局共用） */}
        <StatusStrip />
        {isDesktop ? (
          <>
            {/* 上区：系统 | 终端 | 副官 —— minmax(0,1fr) 强制行高恒等于容器高，杜绝内容撑行 */}
            <div className="grid min-h-0 flex-[3] grid-cols-1 grid-rows-[minmax(0,1fr)] gap-2 lg:grid-cols-[minmax(280px,1fr)_minmax(0,2.2fr)_minmax(280px,1fr)] lg:grid-rows-1">
              <SystemPanel />
              <TerminalPanel />
              <MissionPanel />
            </div>

            {/* 下区：数据流 | 键盘（键盘面板正下方借居中布局的空位放控制行：FX/Music/Lang/Full Screen） */}
            <div className="grid min-h-0 flex-[1.15] grid-cols-1 grid-rows-[minmax(0,1fr)] gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:grid-rows-1">
              <DataStreamPanel />
              <div className="flex min-h-0 flex-col">
                <div className="min-h-0 flex-1">
                  <Keyboard />
                </div>
                <WorkstationControls />
              </div>
            </div>
          </>
        ) : isPortrait ? (
          <>
            {/* 移动端竖屏：MVP-7 头像提到页面最顶（从 AGENT 面板拿出），
                终端满首屏（含快捷命令条），其余组件顺排其下整页滚动；不显示键盘 */}
            <div className="edex-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto [overflow-anchor:none]">
              <div className="flex h-full shrink-0 flex-col gap-2">
                <div className="shrink-0">
                  <AgentQFeed />
                </div>
                <div className="min-h-0 flex-1">
                  <TerminalPanel />
                </div>
              </div>
              <div className="shrink-0">
                <MissionPanel />
              </div>
              <div className="shrink-0">
                <SystemPanel />
              </div>
              <div className="h-[300px] shrink-0">
                <DataStreamPanel />
              </div>
            </div>
          </>
        ) : (
          <>
            {/* 移动端横屏：顶部页签 + 单面板全屏（全部挂载，切换零重建，状态不丢） */}
            <MobileTabs tab={mobileTab} setTab={setMobileTab} />
            <div className="min-h-0 flex-1">
              <div className={mobileTab === "terminal" ? "h-full" : "hidden"}>
                <TerminalPanel />
              </div>
              <div className={mobileTab === "agent" ? "h-full" : "hidden"}>
                <MissionPanel />
              </div>
              <div className={mobileTab === "system" ? "h-full" : "hidden"}>
                <SystemPanel />
              </div>
              <div className={mobileTab === "feed" ? "h-full" : "hidden"}>
                <DataStreamPanel />
              </div>
              <div className={mobileTab === "keys" ? "h-full" : "hidden"}>
                <Keyboard />
              </div>
            </div>
          </>
        )}
      </div>
      <BootOverlay stage={stage} />
    </main>
  );
}
