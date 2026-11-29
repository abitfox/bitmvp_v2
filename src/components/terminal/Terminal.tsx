"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import { useWorkstation } from "@/stores/workstation";
import { COMMANDS, handleCommand, cmdDesc } from "@/lib/commands";
import { isDesktopViewport } from "@/lib/platform";
import { useT, t_ } from "@/lib/lang";
import { ScrambleText } from "@/components/edex/scramble-text";
import { playTerminalPrint } from "@/lib/sfx";
import { usePulse, usePortfolio } from "@/lib/live";

/** 横幅乱码显现时刻：全工作站内容全部就绪后最后压轴 */
const BANNER_DELAY = 7800;

/** 终端提示符：~/.agent/{特工代号大写} > （未设置时回落 AGENT） */
function PromptTag({ tag }: { tag: string }) {
  return (
    <span className="text-[var(--edex-fg-dim)]">
      ~/.agent/<b className="text-[var(--edex-fg)]">{tag}</b> &gt;{" "}
    </span>
  );
}

const LINE_COLOR: Record<string, string> = {
  user: "var(--edex-fg-bright)",
  q: "var(--edex-acc)",
  system: "var(--edex-fg-dim)",
  success: "#8fe3a8",
  error: "#ff6b6b",
  warning: "#ffcc77",
  progress: "var(--edex-acc)",
};

/** 去掉句尾省略号（等待后缀组件会接替它动态跳动） */
const stripDots = (s: string) => s.replace(/\.{3,}$/u, "").replace(/…+$/u, "");

/**
 * 等待后缀：异步命令执行期间挂在输出行尾——
 * 跳点 . .. ... + 迷你进度条 + 百分比渐爬（封顶 92%，把 100% 留给真实完成）。
 * tick 即时钟：360ms 一跳，点与百分比共用同一节拍。
 */
function PendingSuffix() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((v) => v + 1), 360);
    return () => window.clearInterval(id);
  }, []);
  const dots = [".", "..", "..."][tick % 3];
  const pct = Math.min(92, 6 + Math.round(tick * 2.6));
  const filled = Math.round((pct / 100) * 8);
  return (
    <span className="ml-1 inline-flex items-center gap-1.5 whitespace-pre align-baseline">
      <span className="text-[var(--edex-acc)]">{dots}</span>
      <span className="text-[10px] leading-none text-[var(--edex-fg-dim)]">
        <span className="text-[var(--edex-acc)]">{"■".repeat(filled)}</span>
        {"□".repeat(8 - filled)}
      </span>
      <span className="proc-running tabular-nums text-[10px] leading-none text-[var(--edex-acc)]">
        {pct}%
      </span>
    </span>
  );
}

export function Terminal() {
  const router = useRouter();
  const t = useT();
  const lines = useWorkstation((s) => s.terminalLines);
  const pendingInput = useWorkstation((s) => s.pendingInput);
  const setInput = useWorkstation((s) => s.setInput);
  const commitCommand = useWorkstation((s) => s.commitCommand);
  const history = useWorkstation((s) => s.commandHistory);
  const showCompletion = useWorkstation((s) => s.showCompletion);
  const setCompletion = useWorkstation((s) => s.setCompletion);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [historyIndex, setHistoryIndex] = useState(-1);

  /* 异步命令执行中：最后一行输出挂等待后缀（跳点+进度），让「正在干活」看得见 */
  const thinking = useWorkstation((s) => s.qState === "thinking");
  /* 记住执行期间最后一行的 id：完成后该行仍保持去点文本（避免文本回变触发二次乱码） */
  const pendingIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (thinking && lines.length) {
      const last = lines[lines.length - 1];
      if (last.kind !== "user" && last.kind !== "progress") {
        pendingIdRef.current = last.id;
      }
    }
  }, [thinking, lines]);

  /* 回访判定：本会话开机序列已走过（sessionStorage 持久，同标签页刷新也快进）。
   * store 初始化在 SSR 与客户端可能不同，故挂载后在 effect 内判定，避免水合不一致 */
  const [returning, setReturning] = useState(false);
  /* 回访挂载瞬间已存在的行 = 历史行：静态直出，不逐条打字（挂载后新增行照常打字机） */
  const [historyIds] = useState(() => new Set<number>());

  /* 操作员标识：已连钱包取地址前缀，否则 GUEST（客户端挂载后回填，避免水合不一致） */
  const { address } = useAccount();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const agentTag = mounted ? (address ? address.slice(2, 8).toUpperCase() : "GUEST") : "MVP";

  /* 命令提示轮换：每 60 秒随机轮换非隐藏命令 */
  const [rotateCmd, setRotateCmd] = useState<{ cmd: string; desc: string; descEn: string } | null>(null);
  useEffect(() => {
    const pool = COMMANDS.filter((c) => !c.hidden);
    const pick = (avoid?: string) => {
      const candidates = pool.filter((c) => c.cmd !== avoid);
      return candidates[Math.floor(Math.random() * candidates.length)];
    };
    setRotateCmd(pick());
    const id = window.setInterval(() => setRotateCmd((cur) => pick(cur?.cmd)), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const inputPlaceholder = rotateCmd
    ? `${rotateCmd.cmd} ${cmdDesc(rotateCmd)}`
    : t("输入 /help 查看命令", "Type /help for commands");

  /* 移动端快捷命令条：点按即执行（不经输入框，不激活键盘） */
  const quickCmds = ["/help", "/portfolio", "/signals", "/gas", "/swap"];

  /* 自动聚焦：仅桌面端（移动端只有用户点输入框才激活键盘，否则弹键盘打断体验） */
  useEffect(() => {
    if (isDesktopViewport()) inputRef.current?.focus();
  }, []);

  /* 弹窗关闭（true→false）后，焦点交还终端输入区（仅桌面端） */
  const overlayOpen = useWorkstation((s) => !!s.activePopup);
  const prevOverlayRef = useRef(false);
  useEffect(() => {
    if (prevOverlayRef.current && !overlayOpen) {
      // 等弹窗卸载完成后聚焦
      const t = window.setTimeout(() => {
        if (isDesktopViewport()) inputRef.current?.focus();
      }, 60);
      prevOverlayRef.current = overlayOpen;
      return () => window.clearTimeout(t);
    }
    prevOverlayRef.current = overlayOpen;
  }, [overlayOpen]);

  /* Esc 从 DRILL/DECODE 等标签回 MAIN SHELL：焦点交还终端输入区（仅桌面端，同上防弹键盘） */
  const focusTick = useWorkstation((s) => s.terminalFocusTick);
  useEffect(() => {
    if (focusTick === 0) return;
    // 等标签切换渲染完成（输入框重新可见）后再聚焦
    const t = window.setTimeout(() => {
      if (isDesktopViewport()) inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusTick]);

  // 开机压轴：欢迎语逐行乱码显现的同时播放电传打字机音效（回访时整段跳过）
  useEffect(() => {
    const wsBoot = useWorkstation.getState();
    wsBoot.terminalLines.forEach((l) => historyIds.add(l.id));
    const isReturning = wsBoot.hasBooted;
    setReturning(isReturning);
    const timers: number[] = [];
    if (isReturning) {
      // 回访：历史行全部转静态直出（清残留 bootDelay），不排逐行打印音
      if (wsBoot.terminalLines.some((l) => l.bootDelay !== undefined)) {
        useWorkstation.setState({
          terminalLines: wsBoot.terminalLines.map((l) =>
            l.bootDelay !== undefined ? { ...l, bootDelay: undefined } : l,
          ),
        });
      }
    } else {
      /* 开机前已推入的动态行（如 mint 选角时 setRole 推的"角色已激活"）
       * 补排到开机序列末尾，与其他行一起乱码显现——否则其打字动效在挂载
       * 瞬间就跑完，面板淡入时它已是静止文本 */
      if (wsBoot.terminalLines.some((l) => l.bootDelay === undefined)) {
        let t = Math.max(
          BANNER_DELAY,
          ...wsBoot.terminalLines.map((l) => l.bootDelay ?? 0),
        );
        useWorkstation.setState({
          terminalLines: wsBoot.terminalLines.map((l) =>
            l.bootDelay === undefined ? { ...l, bootDelay: (t += 800) } : l,
          ),
        });
      }
      const printAt = [
        BANNER_DELAY,
        ...useWorkstation
          .getState()
          .terminalLines.filter((l) => l.bootDelay !== undefined)
          .map((l) => l.bootDelay as number),
      ];
      printAt.forEach((t) => timers.push(window.setTimeout(() => playTerminalPrint(), t)));
    }

    /* 首次使用提示行（BitMVP：无视频邮件，给一条入口指引） */
    const ENTRY_HINT = t_(
      "输入 /portfolio 查看多链资产，/signals 打开信号雷达。",
      "Type /portfolio for multi-chain assets, /signals for the radar feed.",
    );
    if (!isReturning) {
      const cur = useWorkstation.getState().terminalLines;
      const hintLine = cur.find((l) => l.text === ENTRY_HINT);
      if (!hintLine) {
        const lastDelay = Math.max(BANNER_DELAY, ...cur.map((l) => l.bootDelay ?? 0));
        useWorkstation.getState().pushLine("q", ENTRY_HINT, undefined, lastDelay + 800);
        // 提示行在 printAt 计算之后推入，打印音需单独补排
        timers.push(window.setTimeout(() => playTerminalPrint(), lastDelay + 800));
      }
    }

    /* 开机（非回访）时记录时间轴终点（绝对时刻，含 intro 提示行的 lastDelay+800）：
     * queueLine 依据它把异步装载后到的台词（归队简报等）排到开机序列之后——
     * ScrambleText 的 delay 从各行自身挂载起算，不补这段等待就会顺序倒挂 */
    if (!isReturning) {
      const all = useWorkstation.getState().terminalLines;
      const maxDelay = Math.max(BANNER_DELAY, ...all.map((l) => l.bootDelay ?? 0));
      useWorkstation.setState({ bootSeqEndsAt: Date.now() + maxDelay + 800 });
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* 动态新行（命令输出 / Q 台词）：行出现即播放打印音，文字以乱码打字机解码 */
  const seenRef = useRef<Set<number>>(new Set(lines.map((l) => l.id)));
  useEffect(() => {
    const fresh = lines.filter((l) => !seenRef.current.has(l.id));
    if (fresh.length === 0) return;
    fresh.forEach((l) => seenRef.current.add(l.id));
    if (fresh.some((l) => l.bootDelay === undefined)) playTerminalPrint();
  }, [lines]);

  // 自动滚动到底
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  const filteredCommands = COMMANDS.filter((c) => !c.hidden && c.cmd.startsWith(pendingInput));

  /* ============ 空闲提示（引导层 4）：三级递进，数据驱动 + 知识贴士 + 自动驾驶邀请 ============ */
  const pulse = usePulse("ethereum");
  const pf = usePortfolio(); // 共享轮询流（与 AGENT 面板同源，不重复打 API）
  const lastActivityRef = useRef(Date.now());
  const nudgedLevelRef = useRef(-1); // 已推送到的提醒级别
  const tipIdxRef = useRef(0);
  const genericIdxRef = useRef(0);

  /* 任意键/点击 = 活动信号：重置空闲计时与提醒级别 */
  useEffect(() => {
    const mark = () => {
      lastActivityRef.current = Date.now();
      nudgedLevelRef.current = -1;
    };
    window.addEventListener("keydown", mark);
    window.addEventListener("pointerdown", mark);
    return () => {
      window.removeEventListener("keydown", mark);
      window.removeEventListener("pointerdown", mark);
    };
  }, []);

  useEffect(() => {
    /* 三级阈值：30s 轻钩子 → 75s 知识贴士 → 130s 自动驾驶邀请 */
    const IDLE_TIERS = [30_000, 75_000, 130_000];

    /* L1 通用建议池（无数据钩子时轮换） */
    const GENERIC = [
      t_("试试 /signals —— 实时鲸鱼雷达与涨跌榜，一条命令看完当前链上动向。", "Try /signals — live whale radar & movers in one command."),
      t_("试试 /revoke —— 扫描你的授权风险，无限授权是最大隐患。", "Try /revoke — scan your approvals; unlimited ones are the top risk."),
      t_("试试 /gas —— 拥堵时大额执行最好等等；空闲时 SLOW 档省钱。", "Try /gas — defer large orders when congested; SLOW tier saves gas when quiet."),
      t_("试试 /ai —— 让 MVP-7 读你的持仓，给两条可执行建议。", "Try /ai — let MVP-7 read your holdings and suggest two actions."),
    ];

    /* L2 知识贴士池：闲置时间拿来讲 Web3 干货，画面活着且有营养 */
    const TIPS = [
      t_("TIP › 无限授权是资产最大隐患——不用的 DEX 路由授权，定期 /revoke 清掉。", "TIP › Unlimited approvals are the #1 risk — revoke unused router allowances regularly."),
      t_("TIP › EIP-1559 后 gas = baseFee + tip；块满度低时 baseFee 自动回落，大单等一等能省钱。", "TIP › Post-EIP-1559 gas = baseFee + tip; when blocks are empty baseFee drops — wait for large orders."),
      t_("TIP › ENS 名字（xxx.eth）是链上 DNS——转账用名字比手输 0x 地址更不容易错。", "TIP › ENS names (xxx.eth) are onchain DNS — safer than hand-typing 0x addresses."),
      t_("TIP › Multicall 把 N 次读链压成 1 次——你看的 5 链资产，其实只打了约 10 个请求。", "TIP › Multicall compresses N reads into one — your 5-chain portfolio is ~10 RPC calls."),
      t_("TIP › 滑点保护防价格变动，防不了三明治夹子；小额交易把滑点收紧些更安全。", "TIP › Slippage guards price moves, not sandwiches; tighten it on small trades."),
      t_("TIP › permit 离线签名钓鱼是近年最大盗币手法——签名前永远看清你在签什么。", "TIP › Permit-signature phishing is the top drain vector — always read what you're signing."),
      t_("TIP › L2（Base/Arbitrum）转账费常低于 $0.01——小额高频操作放 L2 更划算。", "TIP › L2 transfers often cost <$0.01 — keep small frequent funds on Base/Arbitrum."),
    ];

    /* L3 自动驾驶邀请 */
    const AUTOPILOT = [
      t_("AUTOPILOT? › 试试 /demo —— 终端接管键盘，依次自演 /status /gas /signals /portfolio。", "AUTOPILOT? › Try /demo — the terminal takes the keyboard and chains the core commands."),
      t_("AUTOPILOT? › 挂机看戏模式：输入 /demo，MVP-7 替你跑一遍全套体检。", "AUTOPILOT? › Sit-back mode: type /demo and MVP-7 runs the full checkup for you."),
    ];

    const id = window.setInterval(() => {
      const st = useWorkstation.getState();
      if (st.qState !== "idle" || st.activePopup || st.terminalTab !== "MAIN SHELL") return;
      if (st.bootSeqEndsAt && Date.now() < st.bootSeqEndsAt) return; // 开机序列未播完不打扰

      const idleMs = Date.now() - lastActivityRef.current;
      const tier = IDLE_TIERS.reduce((acc, t, i) => (idleMs >= t ? i : acc), -1);
      if (tier < 0 || tier <= nudgedLevelRef.current) return; // 该级别已推过，等更深级别
      nudgedLevelRef.current = tier;

      let text: string;
      if (tier === 0) {
        /* L1 数据钩子优先级：持仓异动 > 鲸鱼转账 > 通用建议 */
        const mover = (pf.snap?.holdings ?? [])
          .filter((h) => h.valueUsd != null && h.valueUsd > 50 && h.change24h != null && Math.abs(h.change24h) >= 3)
          .sort((a, b) => Math.abs(b.change24h!) - Math.abs(a.change24h!))[0];
        const erc = pulse?.erc20Whales?.[0];
        const whale = pulse?.whaleTxs?.[0];
        if (mover) {
          text = t_(
            `IDLE › 你的 ${mover.symbol} 24h ${mover.change24h! >= 0 ? "+" : ""}${mover.change24h!.toFixed(1)}%（持仓 $${Math.round(mover.valueUsd!).toLocaleString("en-US")}）——/portfolio 看看全貌。`,
            `IDLE › Your ${mover.symbol} is ${mover.change24h! >= 0 ? "+" : ""}${mover.change24h!.toFixed(1)}% in 24h ($${Math.round(mover.valueUsd!).toLocaleString("en-US")} held) — /portfolio for the full picture.`,
          );
        } else if (erc) {
          const usd = erc.usdValue != null ? ` ($${Math.round(erc.usdValue).toLocaleString("en-US")})` : "";
          text = t_(
            `IDLE › 刚有一笔 ${erc.tokenSymbol} ${erc.amount.toLocaleString("en-US", { maximumFractionDigits: 1 })}${usd} 大额转账——试试 /signals 看完整信号流。`,
            `IDLE › A ${erc.tokenSymbol} ${erc.amount.toLocaleString("en-US", { maximumFractionDigits: 1 })}${usd} transfer just landed — try /signals for the full feed.`,
          );
        } else if (whale && pulse) {
          text = t_(
            `IDLE › 刚有一笔 ${whale.valueNative.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${pulse.nativeSymbol} 大额转账——试试 /signals。`,
            `IDLE › A ${whale.valueNative.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${pulse.nativeSymbol} transfer just landed — try /signals.`,
          );
        } else {
          text = GENERIC[genericIdxRef.current % GENERIC.length];
          genericIdxRef.current += 1;
        }
      } else if (tier === 1) {
        text = TIPS[tipIdxRef.current % TIPS.length];
        tipIdxRef.current += 1;
      } else {
        text = AUTOPILOT[Math.floor(Math.random() * AUTOPILOT.length)];
      }
      st.pushLine("warning", text);
    }, 5000);
    return () => window.clearInterval(id);
  }, [pulse, pf, t]);

  const execute = (cmd: string) => {
    if (!cmd.trim()) return;
    setCompletion(false);
    commitCommand(cmd);
    handleCommand(cmd);
    setInput("");
    setHistoryIndex(-1);
  };

  const onSubmit = () => execute(pendingInput);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // 入门视频弹窗打开：键盘交还弹窗（Esc 由弹窗监听关闭），终端不响应防背后误触
    if (useWorkstation.getState().introVideoOpen) return;
    // Enter 提交命令
    if (e.key === "Enter") {
      e.preventDefault();
      onSubmit();
      return;
    }
    // Tab 补全
    if (e.key === "Tab") {
      e.preventDefault();
      if (pendingInput.startsWith("/")) {
        const match = COMMANDS.find((c) => !c.hidden && c.cmd.startsWith(pendingInput));
        if (match) setInput(match.cmd);
      }
      return;
    }
    // 上下键历史
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (history.length === 0) return;
      const ni = historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(ni);
      setInput(history[ni]);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIndex === -1) return;
      const ni = historyIndex + 1;
      if (ni >= history.length) {
        setHistoryIndex(-1);
        setInput("");
      } else {
        setHistoryIndex(ni);
        setInput(history[ni]);
      }
      return;
    }
  };

  return (
    <div
      className="edex-scroll flex h-full flex-col px-3 py-2"
      onClick={() => {
        /* 仅桌面端：点终端任意处回焦输入框；移动端点了就弹键盘，只允许点输入框本身激活 */
        if (isDesktopViewport()) inputRef.current?.focus();
      }}
    >
      {/* 输出区 */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pb-1 text-[12px] leading-relaxed [overflow-anchor:none]">
        {/* 横幅：首次进入=开机压轴乱码显现；回访=静态直出 */}
        <div className="text-[var(--edex-fg-bright)] edex-glow">
          {returning ? (
            <span>{t("BITMVP OS v1.0 — 链上工作站已接管", "BITMVP OS v1.0 — Onchain Workstation Online")}</span>
          ) : (
            <ScrambleText
              text={t("BITMVP OS v1.0 — 链上工作站已接管", "BITMVP OS v1.0 — Onchain Workstation Online")}
              delay={BANNER_DELAY}
              speed={22}
            />
          )}
        </div>
        {lines.map((l) => {
          if (l.kind === "progress" && l.progress !== undefined) {
            const filled = Math.round((l.progress / 100) * 10);
            return (
              <div key={l.id} className="text-[var(--edex-acc)]">
                {l.text} <span className="whitespace-pre">{filled > 0 ? "■".repeat(filled) : ""}{"□".repeat(10 - filled)}</span> {l.progress}%
              </div>
            );
          }
          /* 异步执行期的活动行：去句尾省略号 + 挂跳点/进度后缀；完成后保持去点文本 */
          const wasPending = l.id === pendingIdRef.current;
          const isPending = wasPending && thinking;
          const displayText = wasPending ? stripDots(l.text) : l.text;
          return (
            <div
              key={l.id}
              style={{ color: LINE_COLOR[l.kind] ?? "var(--edex-fg-dim)" }}
              className={`break-words ${l.kind === "q" ? "border-l-2 border-[var(--edex-acc)] bg-[rgba(170,200,205,0.045)] py-0.5 pl-2.5" : ""}`}
            >
              {l.kind === "user" ? (
                <span>
                  <PromptTag tag={agentTag} />
                  {l.text}
                </span>
              ) : returning && historyIds.has(l.id) ? (
                /* 回访历史行：静态直出，干脆利落 */
                <span>{l.text}</span>
              ) : l.bootDelay !== undefined ? (
                <ScrambleText text={l.text} delay={l.bootDelay} speed={22} />
              ) : (
                <>
                  {/* 动态新行：乱码打字机解码（打印音已随行出现触发） */}
                  <ScrambleText text={displayText} speed={16} />
                  {isPending && <PendingSuffix />}
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* 移动端快捷命令条：点按直接执行命令（不经输入框回车、不激活键盘） */}
      <div className="mt-1 flex shrink-0 gap-1.5 overflow-x-auto pb-0.5 lg:hidden">
        {quickCmds.map(
          (cmd) => (
            <button
              key={cmd}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execute(cmd)}
              className="shrink-0 border border-[var(--edex-line)] bg-[rgba(170,200,205,0.04)] px-2 py-1 text-[10px] tracking-wider text-[var(--edex-acc)] active:bg-[rgba(170,200,205,0.15)]"
            >
              {cmd}
            </button>
          ),
        )}
      </div>

      {/* 输入行 */}
      <div className="relative mt-1 flex items-center border-t border-[var(--edex-line)] pt-1.5">
        <span className="mr-1.5 text-[var(--edex-fg-bright)]">
          <PromptTag tag={agentTag} />
        </span>
        <input
          ref={inputRef}
          value={pendingInput}
          onChange={(e) => {
            setInput(e.target.value);
            setCompletion(true);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setCompletion(false)}
          onFocus={() => setCompletion(true)}
          spellCheck={false}
          autoComplete="off"
          className="flex-1 bg-transparent text-[12px] text-[var(--edex-fg-bright)] outline-none caret-[var(--edex-acc)] placeholder:text-[var(--edex-fg-dim)] disabled:cursor-not-allowed disabled:opacity-60"
          placeholder={inputPlaceholder}
        />
        <span className="edex-cursor ml-1 inline-block h-3.5 w-2 bg-[var(--edex-fg-bright)]" />
      </div>

      {/* 命令补全下拉 */}
      {showCompletion && pendingInput.startsWith("/") && filteredCommands.length > 0 && (
        <div className="absolute bottom-[calc(100%-4px)] left-0 z-20 w-full max-w-xs border border-[var(--edex-line-strong)] bg-[var(--edex-bg)] p-1.5 text-[11px]">
          {filteredCommands.map((c) => (
            <div
              key={c.cmd}
              className="cursor-pointer px-1.5 py-0.5 hover:bg-[rgba(170,200,205,0.1)]"
              onMouseDown={(e) => {
                e.preventDefault();
                setInput(c.cmd);
              }}
            >
              <span className="text-[var(--edex-acc)]">{c.cmd}</span>
              <span className="ml-2 text-[var(--edex-fg-dim)]">{cmdDesc(c)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}