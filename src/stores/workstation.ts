"use client";

import { create } from "zustand";
import { isMobileLike } from "@/lib/platform";
import { t_, langNow } from "@/lib/lang";

/* ============ 终端行 ============ */
export type LineKind = "user" | "q" | "system" | "success" | "error" | "warning" | "progress";

export interface TerminalLine {
  id: number;
  kind: LineKind;
  text: string;
  /** progress 行：0-100 */
  progress?: number;
  /** 开机序列压轴乱码显现的启动时刻（ms）；无此字段则静态显示 */
  bootDelay?: number;
}

/* ============ 弹窗 ============ */
export type PopupType = "input-single" | "input-triple" | "input-tags" | "input-multiline" | "warn";

export interface ActivePopup {
  type: PopupType;
  title: string;
  prompt?: string;
  audioLabel?: string;
  timeLimit?: number;
}

/* ============ Q 状态 ============ */
export type QState = "idle" | "speaking" | "thinking" | "warning" | "satisfied";

/* ============ 任务倒计时状态 ============ */
export type CountdownState = "idle" | "armed" | "running" | "warning" | "critical" | "expired";

/* ============ 答题界面模式 ============ */
/** popup = 居中弹窗（P2 原方案）；tab = 终端 DECODE 标签页内嵌（右侧倒计时全程可见） */
export type TaskUiMode = "popup" | "tab";

/* ============ MISSION LIST（引导任务清单） ============ */
export type MissionKey = "status" | "gas" | "portfolio" | "swap" | "revoke" | "ai";
const MISSION_KEYS: MissionKey[] = ["status", "gas", "portfolio", "swap", "revoke", "ai"];
/** 任务完成进度持久化（sessionStorage）：同一会话内刷新不丢 */
const MISSIONS_KEY = "bitmvp.missions";

/* ============ 工作站 Store ============ */
interface WorkstationState {
  /* 终端 */
  terminalLines: TerminalLine[];
  pendingInput: string;
  commandHistory: string[];
  historyIndex: number;
  showCompletion: boolean;
  completionFilter: string;

  /* Q */
  qState: QState;
  qLine: string;

  /* 倒计时 */
  countdownState: CountdownState;
  countdownRemaining: number;
  countdownTotal: number;

  /* 弹窗 */
  activePopup: ActivePopup | null;
  popupAnswers: string[];

  /* 面板数据（真实化：level/streakDays/points/accuracy 由 hydrateProgress 水合，
   * points 在其上按结算增量累加；multiplier 仅为遗留兼容保留，展示层改由任务链状态实时推导） */
  level: number;
  accuracy: number | null;
  /** ACC 生涯口径的已计入尝试数（= attempts 行数）：结算时按增量平均实时刷新 ACC，
   * 与 hydrateProgress 的 avg(attempts.accuracy) 口径一致 */
  accCount: number;
  points: number;
  streakDays: number;
  multiplier: number;
  chatUnlocked: boolean;

  /* 本会话开机序列是否已完整走过：导航返回/同标签页刷新跳过重放（新标签页=从头进入） */
  hasBooted: boolean;

  /* 终端激活标签（MAIN SHELL / DRILL / DECODE / TALK / SYS） */
  terminalTab: string;

  /* 答题界面模式（localStorage 持久化，/popup 切换） */
  taskUi: TaskUiMode;

  /* DECODE 预热中：tab 模式 /decode 后 5 秒倒计时再切标签（期间任务计时器被门控） */
  decodePreroll: boolean;

  /* 终端输入焦点请求计数器：Esc 从 DRILL/DECODE 等标签回 MAIN SHELL 时 +1，
   * Terminal 订阅此信号在标签切回后把焦点交还输入框（Terminal 常驻挂载，自持 inputRef） */
  terminalFocusTick: number;

  /* /drill 训练批次计数器：每次 /drill（tab 模式）+1，DrillTab 据此进入训练态；
   * 离开 DRILL 标签归零 → 再次进入回到待命态（默认待命，与 DECODE 一致） */
  drillRunTick: number;

  /* 终端暂缓队列（剧情反馈时序）：任务 UI 活跃期间（terminalHold=true）Q 台词入队不落盘，
   * 用户回到 MAIN SHELL 空闲态后 flushTerminalQueue 逐行错峰补播——
   * 「系统回应」发生在用户看得见的时候，而不是答题期间在隐藏终端里静默积累 */
  terminalHold: boolean;
  pendingTerminalLines: { kind: LineKind; text: string }[];
  /* 直落 Q 台词的错峰序号（3s 内连续推送视作同批，逐行 +620ms 打字机错峰） */
  queueSeq: number;
  lastQueueAt: number;
  /* 开机序列时间轴终点（绝对 epoch ms，Terminal 挂载 effect 写入；0=无开机/已播完）：
   * queueLine 据此判断开机是否仍在播——未完则给动态行补上剩余等待，
   * 防止异步装载后到的台词（归队简报等）抢在开机行之前打出（顺序倒挂根因） */
  bootSeqEndsAt: number;

  /* 管理员登录弹窗（/admin-tools 命令触发，成功后跳 /admin） */
  adminLoginOpen: boolean;

  /* 入门视频弹窗（/intro 命令触发）；introSeen 控制欢迎提示行与命令提示轮换（SSR 安全：默认 false，挂载后回填） */
  introVideoOpen: boolean;
  introSeen: boolean;

  /* MISSION LIST 引导任务：key → 是否已完成（sessionStorage 持久）；missionsBadge 防止徽章台词重复 */
  missions: Record<string, boolean>;
  missionsBadge: boolean;

  /* 快速演练弹窗（/drill 命令触发）：抽卷引擎选择题，纯练习不落库 */
  drillOpen: boolean;

  /* 通行证弹窗（/pass 命令与 paywall 触发）：SKU 展示 + 钱包支付 + 兑换码入口 */
  passOpen: boolean;

  /* 动作 */
  pushLine: (kind: LineKind, text: string, progress?: number, bootDelay?: number) => void;
  /** 新建一行并返回 id（SSE 流式输出用：先建行，再 appendToLine 增量追加文本） */
  appendLine: (kind: LineKind, text: string) => number;
  /** 按 id 追加文本到既有行（流式打字效果） */
  appendToLine: (id: number, text: string) => void;
  markBooted: () => void;
  setTerminalTab: (t: string) => void;
  setTaskUi: (m: TaskUiMode) => void;
  initTaskUi: () => void;
  startDecodePreroll: () => void;
  endDecodePreroll: () => void;
  requestTerminalFocus: () => void;
  startDrillRun: () => void;
  resetDrillRun: () => void;
  /** 终端暂缓开关：任务 UI 活跃期间置 true，Q 台词改走 queueLine 入队 */
  setTerminalHold: (on: boolean) => void;
  /** Q 台词统一入口：hold 期间入队暂缓，空闲时直接落盘（行为同 pushLine） */
  queueLine: (kind: LineKind, text: string) => void;
  /** 冲刷暂缓队列并解除 hold（空闲态调用；队列空时仅解除 hold） */
  flushTerminalQueue: () => void;
  setAdminLoginOpen: (open: boolean) => void;
  setIntroVideoOpen: (open: boolean) => void;
  setDrillOpen: (open: boolean) => void;
  setPassOpen: (open: boolean) => void;
  markIntroSeen: () => void;
  hydrateIntroSeen: () => void;
  /** 挂载后从 sessionStorage 回填任务进度（SSR 安全） */
  hydrateMissions: () => void;
  /** 标记一个引导任务完成；全部完成时终端打一次 CERTIFIED OPERATOR 金色台词 */
  completeMission: (key: MissionKey) => void;
  setInput: (val: string) => void;
  commitCommand: (cmd: string) => void;
  setQState: (s: QState) => void;
  setQLine: (t: string) => void;
  setCountdown: (state: CountdownState, remaining: number, total: number) => void;
  openPopup: (p: ActivePopup) => void;
  closePopup: () => void;
  setPopupAnswers: (a: string[]) => void;
  setCompletion: (show: boolean, filter?: string) => void;
  clearTerminal: () => void;
  /** 挂载后按当前语言一次性改写开机静态文案（en 用户；zh 为默认渲染无需处理） */
  localizeBootCopy: () => void;
}

let uid = 0;
const nextId = () => ++uid;

/* 开机静态文案（zh 常量 + localizeBootCopy 挂载后按语言一次性改写：
 * store 初始值在 SSR 首帧参与渲染，不能用 t_() 直接求值，否则 en 用户会水合不一致） */
const BOOT_WELCOME_ZH = "操作员，欢迎接入。我是你的链上副官，代号 MVP-7。输入 /help 查看可用命令。";
const BOOT_WELCOME_EN = "Operator, link established. I'm MVP-7, your onchain copilot. Type /help for available commands.";
const BOOT_Q_ZH = "操作员，链上信号已同步。输入 /portfolio 查看资产，/signals 查看雷达。";
const BOOT_Q_EN = "Operator, onchain signals synced. Type /portfolio for assets, /signals for the radar.";

/** 开机标记持久化（sessionStorage）：同一标签页内刷新也视为回访，新标签/新会话才算从头进入 */
const BOOT_FLAG_KEY = "bitmvp.workstation.booted";

/** 答题界面模式持久化（localStorage）：popup=弹窗 / tab=DECODE 标签页 */
const TASK_UI_KEY = "bitmvp.taskui";

/** 入门视频已观看标记（localStorage）：/intro 弹窗打开过即记，控制欢迎提示行与命令提示轮换 */
const INTRO_SEEN_KEY = "bitmvp.intro.seen";
const readBootFlag = () => {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(BOOT_FLAG_KEY) === "1";
  } catch {
    return false;
  }
};

export const useWorkstation = create<WorkstationState>((set) => ({
  terminalLines: [
    {
      id: nextId(),
      kind: "system",
      text: "BITMVP OS v1.0 — ONCHAIN WORKSTATION ONLINE",
      // 开机最后压轴：横幅(7800)之后逐行乱码显现（配合电传打印音效）
      bootDelay: 8600,
    },
    {
      id: nextId(),
      kind: "q",
      text: BOOT_WELCOME_ZH,
      bootDelay: 9400,
    },
  ],
  pendingInput: "",
  commandHistory: [],
  historyIndex: -1,
  showCompletion: false,
  completionFilter: "",

  qState: "idle",
  qLine: BOOT_Q_ZH,

  countdownState: "idle",
  countdownRemaining: 0,
  countdownTotal: 0,

  activePopup: null,
  popupAnswers: [],

  /* AGENT Lv / STREAK / $HACK / ACC 由 hydrateProgress 用真实数据填充
   * （本地经验/打卡 + 云端 profiles/daily_checkins/attempts）；未登录 $HACK 从 0 起算 */
  level: 1,
  accuracy: null,
  accCount: 0,
  points: 0,
  streakDays: 0,
  multiplier: 1.0,
  chatUnlocked: true,

  hasBooted: readBootFlag(),
  terminalTab: "MAIN SHELL",
  taskUi: "tab",
  decodePreroll: false,
  terminalFocusTick: 0,
  drillRunTick: 0,
  terminalHold: false,
  pendingTerminalLines: [],
  queueSeq: 0,
  lastQueueAt: 0,
  bootSeqEndsAt: 0,
  adminLoginOpen: false,
  introVideoOpen: false,
  introSeen: false,
  drillOpen: false,
  passOpen: false,
  missions: {},
  missionsBadge: false,

  markBooted: () => {
    try {
      window.sessionStorage.setItem(BOOT_FLAG_KEY, "1");
    } catch {
      /* 忽略 */
    }
    set({ hasBooted: true });
  },

  setTerminalTab: (t) => set({ terminalTab: t }),

  setAdminLoginOpen: (open) => set({ adminLoginOpen: open }),

  setDrillOpen: (open) => set(open ? { drillOpen: true, terminalHold: true } : { drillOpen: false }),

  setPassOpen: (open) => set({ passOpen: open }),

  setIntroVideoOpen: (open) => {
    set({ introVideoOpen: open });
    // 打开即记已观看（宽容判定，不强迫看完）：控制欢迎提示行与命令提示轮换
    if (open) useWorkstation.getState().markIntroSeen();
  },

  markIntroSeen: () => {
    try {
      window.localStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      /* 忽略 */
    }
    set({ introSeen: true });
  },

  /** 挂载后从 localStorage 回填（SSR 首帧默认未看，避免水合不一致） */
  hydrateMissions: () => {
    let saved: Record<string, boolean> = {};
    let allDone = false;
    try {
      const raw = window.sessionStorage.getItem(MISSIONS_KEY);
      if (raw) {
        saved = JSON.parse(raw) as Record<string, boolean>;
        allDone = MISSION_KEYS.every((k) => saved[k]);
      }
    } catch {
      /* 忽略 */
    }
    set({ missions: saved, missionsBadge: allDone });
  },

  completeMission: (key) => {
    const s = useWorkstation.getState();
    if (s.missions[key]) return;
    const next = { ...s.missions, [key]: true };
    try {
      window.sessionStorage.setItem(MISSIONS_KEY, JSON.stringify(next));
    } catch {
      /* 忽略 */
    }
    const all = MISSION_KEYS.every((k) => next[k]);
    set({ missions: next });
    if (all && !s.missionsBadge) {
      set({ missionsBadge: true });
      s.pushLine("warning", t_(
        "▊ MISSION COMPLETE › CERTIFIED OPERATOR —— 六项基础操作全部上手，终端交给你了。",
        "▊ MISSION COMPLETE › CERTIFIED OPERATOR — all six basics mastered. The terminal is yours.",
      ));
    }
  },

  hydrateIntroSeen: () => {
    if (useWorkstation.getState().introSeen) return;
    let seen = false;
    try {
      seen = window.localStorage.getItem(INTRO_SEEN_KEY) === "1";
    } catch {
      /* 忽略 */
    }
    set({ introSeen: seen });
  },

  setTaskUi: (m) => {
    try {
      window.localStorage.setItem(TASK_UI_KEY, m);
    } catch {
      /* 忽略 */
    }
    set({ taskUi: m });
  },

  /** 挂载后恢复持久化的答题界面模式（默认 tab：DECODE 标签内嵌答题）。
   *  移动端强制 popup 居中弹窗（2026-09-28 定案：DECODE 标签在移动端不展示，弹窗更适配触屏） */
  initTaskUi: () => {
    if (isMobileLike()) {
      set({ taskUi: "popup" });
      return;
    }
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(TASK_UI_KEY);
    } catch {
      /* 忽略 */
    }
    if (saved === "popup" || saved === "tab") set({ taskUi: saved });
  },

  startDecodePreroll: () => set({ decodePreroll: true }),
  endDecodePreroll: () => set({ decodePreroll: false }),

  requestTerminalFocus: () => set((s) => ({ terminalFocusTick: s.terminalFocusTick + 1 })),

  startDrillRun: () => set((s) => ({ drillRunTick: s.drillRunTick + 1, terminalHold: true })),

  resetDrillRun: () => set({ drillRunTick: 0 }),

  setTerminalHold: (on) => set({ terminalHold: on }),

  queueLine: (kind, text) => {
    if (useWorkstation.getState().terminalHold) {
      set((s) => ({ pendingTerminalLines: [...s.pendingTerminalLines, { kind, text }] }));
    } else {
      /* 直落也盖 bootDelay：终端只对带 bootDelay 的行走打字机动画，否则瞬间静态铺出
       * （老玩家水合台词直接糊一屏的根因）。3s 内连续推送视作同批，逐行 +620ms 错峰。
       * 开机序列未播完时先补上时间轴剩余等待——ScrambleText 的 delay 从各行自身
       * 挂载起算，异步装载后到的台词若只给 260ms，会抢在 8.6s/9.4s 的开机行之前
       * 打出（归队简报顺序倒挂的根因），故统一排到开机序列末尾再错峰 */
      const s = useWorkstation.getState();
      const now = Date.now();
      const bootWait = Math.max(0, s.bootSeqEndsAt - now);
      const seq = now - s.lastQueueAt < 3000 ? s.queueSeq + 1 : 0;
      set((st) => ({
        terminalLines: [
          ...st.terminalLines,
          { id: nextId(), kind, text, bootDelay: bootWait + 260 + seq * 620 },
        ].slice(-200),
        queueSeq: seq,
        lastQueueAt: now,
      }));
    }
  },

  flushTerminalQueue: () => {
    const pending = useWorkstation.getState().pendingTerminalLines;
    set((s) => ({
      terminalHold: false,
      pendingTerminalLines: [],
      terminalLines: pending.length
        ? [
            ...s.terminalLines,
            ...pending.map((l, i) => ({ id: nextId(), kind: l.kind, text: l.text, bootDelay: 300 + i * 600 })),
          ].slice(-200)
        : s.terminalLines,
    }));
  },

  pushLine: (kind, text, progress, bootDelay) =>
    set((s) => ({
      terminalLines: [
        ...s.terminalLines,
        { id: nextId(), kind, text, progress, bootDelay },
      ].slice(-200),
    })),

  appendLine: (kind, text) => {
    const id = nextId();
    set((s) => ({
      terminalLines: [...s.terminalLines, { id, kind, text }].slice(-200),
    }));
    return id;
  },

  appendToLine: (id, text) =>
    set((s) => ({
      terminalLines: s.terminalLines.map((l) =>
        l.id === id ? { ...l, text: l.text + text } : l,
      ),
    })),

  setInput: (val) => set({ pendingInput: val }),

  commitCommand: (cmd) => {
    const trimmed = cmd.trim();
    if (!trimmed) return;
    set((s) => ({
      commandHistory: [...s.commandHistory, trimmed],
      historyIndex: -1,
    }));
  },

  setQState: (s) => set({ qState: s }),
  setQLine: (t) => set({ qLine: t }),

  setCountdown: (state, remaining, total) =>
    set({ countdownState: state, countdownRemaining: remaining, countdownTotal: total }),

  openPopup: (p) => set({ activePopup: p, popupAnswers: [] }),
  closePopup: () => set({ activePopup: null }),

  setPopupAnswers: (a) => set({ popupAnswers: a }),

  setCompletion: (show, filter = "") =>
    set({ showCompletion: show, completionFilter: filter }),

  clearTerminal: () =>
    set(() => ({
      terminalLines: [
        { id: nextId(), kind: "system", text: "BITMVP OS v1.0 — ONCHAIN WORKSTATION ONLINE" },
        { id: nextId(), kind: "q", text: t_("操作员，终端已清空。输入 /help 查看可用命令。", "Terminal cleared, Operator. Type /help for available commands.") },
      ],
    })),

  localizeBootCopy: () => {
    if (langNow() !== "en") return;
    set((s) => ({
      terminalLines: s.terminalLines.map((l) =>
        l.text === BOOT_WELCOME_ZH ? { ...l, text: BOOT_WELCOME_EN } : l,
      ),
      qLine: s.qLine === BOOT_Q_ZH ? BOOT_Q_EN : s.qLine,
    }));
  },
}));