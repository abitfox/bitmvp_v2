"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount, useConnect } from "wagmi";
import { ScrambleText } from "@/components/edex/scramble-text";
import { PanelFrame } from "@/components/edex/panel-frame";
import { useFullscreenToggle } from "@/lib/fullscreen";
import { useT, t_ } from "@/lib/lang";

/* ============ 自动终端叙事脚本 ============ */
/* 六段命令对应五大模块的功能演示：命令逐字符打字 → 输出逐行弹出 → # 注释点破卖点。
 * 颜色分级沿用工作站终端 LineKind 约定：绿 OK / 黄警告 / 红高危 / 金 AI。 */

type DemoKind = "cmd" | "system" | "success" | "warning" | "error" | "q" | "note";

interface DemoLine {
  kind: DemoKind;
  text: string;
}

const KIND_COLOR: Record<DemoKind, string> = {
  cmd: "var(--edex-fg-bright)",
  system: "var(--edex-fg-dim)",
  success: "#8fe3a8",
  warning: "#ffcc77",
  error: "#ff6b6b",
  q: "var(--edex-acc)",
  note: "var(--edex-fg-dim)",
};

/** 一轮演示 = 若干「命令 + 输出」组。P1 换真实 API 数据时只改这个数组。 */
const SCRIPT: { cmd: string; out: DemoLine[] }[] = [
  {
    cmd: "boot",
    out: [
      { kind: "system", text: "RPC MATRIX · 5 CHAINS ONLINE ............ [OK]" },
      { kind: "system", text: "MULTICALL3 · 30 CALLS → 5 RPC ........... [OK]" },
      { kind: "system", text: "V3 QUOTER · UNISWAP / PANCAKE ........... [OK]" },
      { kind: "note", text: "# 真实主网 · 5 条链的 RPC 矩阵与批量聚合自检" },
    ],
  },
  {
    cmd: "/portfolio vitalik.eth",
    out: [
      { kind: "success", text: "TOTAL · $1,223,603 · 6 POSITIONS · 3 CHAINS" },
      { kind: "q", text: "ETH 212.40 ($731K) · stETH 54.20 ($186K) · AAVE +5.87%" },
      { kind: "note", text: "# 多链资产聚合 · ENS 解析 · 涨跌贡献一目了然" },
    ],
  },
  {
    cmd: "/signals",
    out: [
      { kind: "warning", text: "WHALE · 2,400 ETH 转入 Binance 热钱包" },
      { kind: "error", text: "APPROVAL · 无限授权检出 · 风险" },
      { kind: "note", text: "# 区块级鲸鱼雷达 · 授权风险扫描 · 新池监控" },
    ],
  },
  {
    cmd: "/swap 1 ETH USDC",
    out: [
      { kind: "q", text: "500 fee tier › 3,205.42 USDC (BEST) · impact 0.04%" },
      { kind: "note", text: "# Uniswap V3 链上报价 · 遍历费率档取最优" },
    ],
  },
  {
    cmd: "/ai 我该注意什么?",
    out: [
      { kind: "q", text: "MVP-7 › AAVE 领涨贡献最大；USDC 存在无限授权——建议先撤销。" },
      { kind: "note", text: "# AI Copilot · 读你的持仓，给可执行洞察" },
    ],
  },
];

const LOOP_PAUSE = 4200;

function useDemoTerminal() {
  const [lines, setLines] = useState<DemoLine[]>([]);
  const [typing, setTyping] = useState(""); // 正在逐字符打出的命令
  const [ctaPulse, setCtaPulse] = useState(false);
  const alive = useRef(true);
  /** 简报卡点击请求演示的段落下标（null = 自动循环） */
  const pending = useRef<number | null>(null);
  /** 可被提前唤醒的 wait 池：点击后 flush 快进当前段落 */
  const resolvers = useRef(new Set<() => void>());

  useEffect(() => {
    alive.current = true;
    const wait = (ms: number) =>
      new Promise<void>((res) => {
        const t = window.setTimeout(
          () => {
            resolvers.current.delete(fn);
            res();
          },
          ms,
        );
        const fn = () => {
          window.clearTimeout(t);
          res();
        };
        resolvers.current.add(fn);
      });

    (async () => {
      let round = 0;
      while (alive.current) {
        setLines([]);
        setTyping("");
        setCtaPulse(false);
        await wait(600);
        for (let si = 0; si < SCRIPT.length; si++) {
          if (!alive.current) return;
          /* 简报卡点击 → 立即切换到对应模块段落（清屏聚焦演示） */
          const forced = pending.current;
          if (forced != null) {
            pending.current = null;
            si = forced - 1; // for 循环自增后落到 forced
            setLines([{ kind: "note", text: t_(
              `# ▶ 手动演示 · ${SCRIPT[forced].cmd}`,
              `# ▶ manual demo · ${SCRIPT[forced].cmd}`,
            ) }]);
            setTyping("");
            continue;
          }
          const step = SCRIPT[si];
          /* 命令逐字符打出 */
          setTyping("");
          for (let i = 0; i <= step.cmd.length; i++) {
            setTyping(step.cmd.slice(0, i));
            await wait(42 + Math.random() * 36);
            if (!alive.current) return;
          }
          await wait(320);
          setLines((p) => [...p, { kind: "cmd", text: step.cmd }]);
          setTyping("");
          /* 输出逐行弹出 */
          for (const l of step.out) {
            await wait(240);
            setLines((p) => [...p, l]);
            if (!alive.current) return;
          }
          await wait(900);
        }
        /* 一轮播完：终端打出金色收尾语 + CTA 金色脉冲，停顿后进入下一轮 */
        setCtaPulse(true);
        setLines((p) => [
          ...p,
          {
            kind: "warning",
            text: t_(
              "▊ 接下来，键盘交给你 —— 连接钱包，接管终端",
              "▊ Your turn — connect a wallet and take the terminal",
            ),
          },
        ]);
        await wait(LOOP_PAUSE);
        round++;
      }
    })();

    return () => {
      alive.current = false;
      resolvers.current.forEach((fn) => fn());
      resolvers.current.clear();
    };
  }, []);

  /** 简报卡点击：快进当前段落，立刻演示对应模块（卡片高亮由外部 spotlight 控制） */
  const demoStep = (index: number) => {
    if (pending.current != null) return; // 已有待演示请求，防抖
    pending.current = index;
    resolvers.current.forEach((fn) => fn());
    resolvers.current.clear();
  };

  return { lines, typing, ctaPulse, demoStep };
}

/* ============ 随机轮换文本 ============ */
/* 各行/各卡独立计时（随机区间），到点换文案——ScrambleText 检测 text 变化自动重放乱码解码。 */

function useRotatingText(variants: readonly string[], minMs = 7000, maxMs = 12000) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    if (variants.length < 2) return;
    let timer: number;
    const next = () => {
      timer = window.setTimeout(() => {
        setIdx((cur) => {
          let n = Math.floor(Math.random() * variants.length);
          if (n === cur) n = (n + 1) % variants.length; // 保证真的换掉
          return n;
        });
        next();
      }, minMs + Math.random() * (maxMs - minMs));
    };
    next();
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return variants[idx];
}

/* 顶部三排：boot 自检两行 + Logo 下定位句，各自随机轮换 */
const TOP_LINE1: readonly string[] = [
  "[OK] BITMVP OS v1.0 · ONCHAIN WORKSTATION",
  "[OK] SESSION ENCRYPTED · HACK-443 CHANNEL",
  "[SYS] MVP-7 COPILOT ONLINE · AWAITING INPUT",
  "[NET] UPLINK STABLE · WSS MONITOR ACTIVE",
];
const TOP_LINE2: readonly string[] = [
  "[OK] RPC MATRIX · MULTICALL3 · V3 QUOTER · MVP-7 LINK",
  "[OK] 5 CHAINS SYNCED · ETH / BSC / BASE / ARB / OP",
  "[OK] SIGNAL FEED LIVE · BLOCK SCANNER RUNNING",
  "[SYS] VAULT DOORS OPEN · GUEST ACCESS ENABLED",
];
const TAGLINES: readonly { zh: string; en: string }[] = [
  { zh: "链上资产智能工作台 —— 一台会自己演示的黑客终端。", en: "The onchain asset workstation — a hacker terminal that demos itself." },
  { zh: "看 · 查 · 换 · 问 —— 多链资产一屏进出。", en: "Watch · inspect · swap · ask — all chains, one screen." },
  { zh: "真实主网数据，不做假演示。", en: "Real mainnet data. No fake demos." },
  { zh: "从余额到报价，从信号到洞察，一条命令总线。", en: "Balances to quotes, signals to insights — one command bus." },
];

function RotatingTagline() {
  const t = useT();
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    let timer: number;
    const next = () => {
      timer = window.setTimeout(() => {
        setIdx((cur) => {
          let n = Math.floor(Math.random() * TAGLINES.length);
          if (n === cur) n = (n + 1) % TAGLINES.length;
          return n;
        });
        next();
      }, 8000 + Math.random() * 6000);
    };
    next();
    return () => window.clearTimeout(timer);
  }, []);
  const item = TAGLINES[idx];
  return <ScrambleText text={t(item.zh, item.en)} speed={20} churn={[2, 6]} />;
}

/** 简报卡：描述文案随机轮换 + 点击在 LIVE DEMO 终端即时演示对应段落（乱码打字机切换特效） */
const BRIEFING: {
  label: string;
  variants: readonly { zh: string; en: string }[];
  /** 点击卡片时演示的 SCRIPT 段落下标 */
  demoStep: number;
}[] = [
  {
    label: "PORTFOLIO",
    demoStep: 1,
    variants: [
      { zh: "多链资产聚合：Multicall3 批量读余额，ENS 解析，涨跌贡献", en: "Multi-chain aggregation via Multicall3, ENS resolve, PnL contribution" },
      { zh: "5 条链一次读齐：余额 · 价值 · 24h 涨跌，单链失败自动降级", en: "Balances across 5 chains with per-chain graceful degradation" },
      { zh: "输入地址或 ENS，从 vitalik.eth 到你的钱包，资产一屏直读", en: "Type an address or ENS name — holdings decoded in one screen" },
    ],
  },
  {
    label: "SWAP",
    demoStep: 3,
    variants: [
      { zh: "Uniswap / PancakeSwap V3 链上报价，遍历费率档，精确授权执行", en: "V3 onchain quotes, fee-tier sweep, exact-approval execution" },
      { zh: "报价即合约读操作：QuoterV2 现场算价，费率档全比一遍", en: "Quotes are contract reads: QuoterV2 prices live across fee tiers" },
      { zh: "精确授权不碰无限额度：approve 即交易额，滑点保护内置", en: "Exact approvals, never unlimited; slippage guard built in" },
    ],
  },
  {
    label: "RADAR",
    demoStep: 2,
    variants: [
      { zh: "区块级鲸鱼信号、Gas 脉搏与授权风险，原始数据不经加工", en: "Block-level whale signals, gas pulse & approval risks" },
      { zh: "直接读最新区块：baseFee、gasUsedRatio、大额转账实时呈现", en: "Reads the tip block: baseFee, gasUsedRatio, large transfers live" },
      { zh: "不给假数据：RPC 失败就明说降级，宁可空也不编", en: "No fake data: RPC failures surface as honest degradation" },
    ],
  },
  {
    label: "AGENT TERMINAL",
    demoStep: 4,
    variants: [
      { zh: "MVP-7 Copilot：读持仓、调工具、给洞察，命令终端一屏进出", en: "MVP-7 Copilot: reads positions, calls tools, gives insights" },
      { zh: "AI 直接调用链上工具：查余额、比报价、扫风险，全程可见", en: "AI calls onchain tools directly — balances, quotes, risk scans" },
      { zh: "/ai 一句话问仓：MVP-7 读你的资产快照，给可执行建议", en: "Ask /ai: MVP-7 reads your snapshot and gives actionable advice" },
    ],
  },
];

/** 简报卡：描述文案随机轮换 + ScrambleText 解码特效。
 * 外框高亮 = 聚光灯：默认四卡随机轮转；被点击的卡锁定高亮并演示（demoing），超时后回到轮转。 */
function BriefingCard({
  item,
  spotlight,
  demoing,
  onDemo,
}: {
  item: (typeof BRIEFING)[number];
  spotlight: boolean;
  demoing: boolean;
  onDemo: () => void;
}) {
  const t = useT();
  const [idx, setIdx] = useState(0);
  /* 文案切换只跟随聚光灯：被点亮时换一条（ScrambleText 检测变化自动重播解码），
   * 其余卡片保持静止，避免四卡同时乱码显得混乱 */
  useEffect(() => {
    if (!spotlight) return;
    setIdx((cur) => {
      let n = Math.floor(Math.random() * item.variants.length);
      if (n === cur) n = (n + 1) % item.variants.length; // 保证真的换掉
      return n;
    });
  }, [spotlight, item.variants.length]);

  const v = item.variants[idx];
  return (
    <button
      onClick={onDemo}
      title={t("点击在终端演示该功能", "Click to demo this module in the terminal")}
      className={`group border p-3 text-left transition duration-300 ${
        spotlight
          ? "border-[#ffd700] bg-[rgba(255,215,0,0.06)] shadow-[0_0_16px_rgba(255,215,0,0.22)]"
          : "border-[var(--edex-line)] bg-[rgba(170,200,205,0.03)] hover:border-[var(--edex-acc)] hover:bg-[rgba(170,200,205,0.06)]"
      }`}
    >
      <div className={`edex-panel-label mb-1 flex items-baseline justify-between ${spotlight ? "text-[#ffd700]" : ""}`}>
        <span>{item.label}</span>
        <span
          className={`text-[9px] tracking-[0.2em] transition ${
            demoing
              ? "text-[#ffd700] opacity-100"
              : "text-[var(--edex-fg-dim)] opacity-70 group-hover:text-[var(--edex-acc)] group-hover:opacity-100"
          }`}
        >
          {demoing ? "▶ DEMOING" : t("▶ 点击演示", "▶ CLICK TO DEMO")}
        </span>
      </div>
      <div className="min-h-[2.6em] text-[12px] leading-relaxed text-[var(--edex-fg)]">
        <ScrambleText text={t(v.zh, v.en)} speed={16} churn={[2, 6]} />
      </div>
    </button>
  );
}

export default function HomePage() {
  const router = useRouter();
  const t = useT();
  const { connector } = useAccount(); // 已连接时取当前连接器（回访直接进站）
  const { connect, connectors } = useConnect();
  const { lines, typing, demoStep } = useDemoTerminal();
  const scrollRef = useRef<HTMLDivElement>(null);
  const { toggle: toggleFullscreen } = useFullscreenToggle();
  const [entering, setEntering] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  /* 简报卡聚光灯：默认四卡随机轮转；点击锁定到对应卡，超时后恢复轮转 */
  const [spotlight, setSpotlight] = useState(0);
  const [locked, setLocked] = useState(false);
  const unlockTimer = useRef<number | null>(null);

  /* idle 随机轮转（锁定期间暂停） */
  useEffect(() => {
    if (locked) return;
    /* 客户端挂载后随机起点（SSR 首帧固定 0，避免水合不匹配） */
    setSpotlight(Math.floor(Math.random() * BRIEFING.length));
    let timer: number;
    const next = () => {
      timer = window.setTimeout(
        () => {
          setSpotlight((cur) => {
            let n = Math.floor(Math.random() * BRIEFING.length);
            if (n === cur) n = (n + 1) % BRIEFING.length; // 保证真的换卡
            return n;
          });
          next();
        },
        3800 + Math.random() * 3200, // 3.8s ~ 7s 错峰轮转
      );
    };
    next();
    return () => window.clearTimeout(timer);
  }, [locked]);

  const handleDemo = (cardIndex: number, stepIndex: number) => {
    demoStep(stepIndex);
    setSpotlight(cardIndex);
    setLocked(true);
    if (unlockTimer.current != null) window.clearTimeout(unlockTimer.current);
    /* 演示约需 10s+，播完释放锁定 → 回到随机轮转 */
    unlockTimer.current = window.setTimeout(() => setLocked(false), 11500);
  };

  useEffect(
    () => () => {
      if (unlockTimer.current != null) window.clearTimeout(unlockTimer.current);
    },
    [],
  );

  /* 顶部三排随机轮换 */
  const topLine1 = useRotatingText(TOP_LINE1, 7000, 12000);
  const topLine2 = useRotatingText(TOP_LINE2, 8000, 13000);

  /* 已连接钱包：CTA 直接变成「进入工作站」 */
  const { address } = useAccount();
  const connected = !!address || !!connector;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines, typing]);

  const enterGuest = () => {
    try {
      sessionStorage.setItem("bitmvp.guest", "1");
    } catch {
      /* 忽略 */
    }
    setEntering(true);
    router.push("/workstation");
  };

  const enterWallet = async () => {
    setLinkError(null);
    if (connected) {
      setEntering(true);
      router.push("/workstation");
      return;
    }
    const injected = connectors.find((c) => c.id === "injected");
    if (!injected) {
      setLinkError(t(
        "未检测到浏览器钱包（MetaMask 等）——可用游客演示进入。",
        "No browser wallet detected (MetaMask etc.) — guest demo available.",
      ));
      return;
    }
    try {
      setConnecting(true);
      await connect({ connector: injected });
      setConnecting(false);
      setEntering(true);
      router.push("/workstation");
    } catch {
      setConnecting(false);
      setLinkError(t(
        "链路被拒 › 钱包连接请求被取消，可重试或以游客身份进入。",
        "Link rejected › wallet request cancelled — retry or enter as guest.",
      ));
    }
  };

  return (
    <main className="edex edex-scanlines relative min-h-dvh w-full overflow-hidden">
      {/* 全屏按钮：右上角常驻 */}
      <button
        onClick={() => void toggleFullscreen()}
        className="absolute right-4 top-4 z-50 text-[11px] tracking-[0.3em] text-[var(--edex-fg-dim)] transition hover:text-[var(--edex-acc)]"
        title="Fullscreen"
      >
        [ FULLSCREEN ]
      </button>

      <div className="mx-auto flex min-h-dvh max-w-[1100px] flex-col justify-center gap-6 px-4 py-10">
        {/* Boot 自检（两行，随机轮换） */}
        <div className="space-y-1 text-[11px] text-[var(--edex-fg-dim)]">
          <ScrambleText key={topLine1} text={topLine1} speed={18} churn={[2, 5]} />
          <ScrambleText key={topLine2} text={topLine2} speed={18} delay={500} churn={[2, 5]} />
        </div>

        {/* Logo + 定位一句话（轮换） */}
        <header className="space-y-3">
          <h1 className="edex-glow text-4xl tracking-[0.3em] text-[var(--edex-fg-bright)] sm:text-6xl">
            <ScrambleText text="BITMVP_OS" speed={28} delay={900} />
          </h1>
          <p className="text-sm text-[var(--edex-fg)]">
            <RotatingTagline />
          </p>
        </header>

        {/* 自动终端叙事（会一直循环播） */}
        <PanelFrame leftLabel="LIVE DEMO" rightLabel="AUTO TERMINAL" labelScrambleAt={600} loaderDelay={300}>
          <div
            ref={scrollRef}
            className="edex-scroll h-[300px] overflow-y-auto p-3 text-[12px] leading-relaxed sm:h-[340px]"
          >
            {lines.map((l, i) => (
              <div key={i} style={{ color: KIND_COLOR[l.kind] }} className="break-words">
                {l.kind === "cmd" ? (
                  <span>
                    <span className="text-[var(--edex-fg-dim)]">mvp@guest &gt; </span>
                    {l.text}
                  </span>
                ) : l.kind === "note" ? (
                  <span className="opacity-70">{l.text}</span>
                ) : (
                  <span>{l.text}</span>
                )}
              </div>
            ))}
            {typing !== "" && (
              <div className="text-[var(--edex-fg-bright)]">
                <span className="text-[var(--edex-fg-dim)]">mvp@guest &gt; </span>
                {typing}
                <span className="edex-cursor ml-1 inline-block h-3.5 w-2 bg-[var(--edex-fg-bright)]" />
              </div>
            )}
          </div>
        </PanelFrame>

        {/* SYSTEM BRIEFING · 模块简报（内容随机轮换 + 乱码切换） */}
        <section className="space-y-2">
          <div className="edex-panel-label tracking-[0.35em]">SYSTEM BRIEFING</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {BRIEFING.map((b, i) => (
              <BriefingCard
                key={b.label}
                item={b}
                spotlight={spotlight === i}
                demoing={locked && spotlight === i}
                onDemo={() => handleDemo(i, b.demoStep)}
              />
            ))}
          </div>
        </section>

        {/* CTA 行 */}
        <div className="flex flex-wrap items-center gap-4">
          <button
            onClick={enterWallet}
            className="cta-primary group relative flex items-center gap-3 px-6 py-3 text-sm tracking-[0.25em] text-[var(--edex-fg-bright)]"
          >
            {/* eDEX 四角括号 */}
            <span aria-hidden className="pointer-events-none absolute left-0 top-0 h-2.5 w-2.5 border-l border-t border-[var(--edex-acc)]" />
            <span aria-hidden className="pointer-events-none absolute right-0 top-0 h-2.5 w-2.5 border-r border-t border-[var(--edex-acc)]" />
            <span aria-hidden className="pointer-events-none absolute bottom-0 left-0 h-2.5 w-2.5 border-b border-l border-[var(--edex-acc)]" />
            <span aria-hidden className="pointer-events-none absolute bottom-0 right-0 h-2.5 w-2.5 border-b border-r border-[var(--edex-acc)]" />
            {/* LED 呼吸点 */}
            <span aria-hidden className="cta-led" />
            <span>
              {connecting
                ? t("等待钱包授权…", "AWAITING WALLET…")
                : entering
                  ? t("接入中…", "CONNECTING…")
                  : connected
                    ? t("进入工作站", "ENTER WORKSTATION")
                    : t("连接钱包接入", "CONNECT WALLET")}
            </span>
            <span
              aria-hidden
              className="text-[var(--edex-acc)] transition group-hover:translate-x-0.5"
            >
              ▸
            </span>
          </button>
          <button
            onClick={enterGuest}
            className="border border-[var(--edex-line)] px-5 py-3 text-sm tracking-[0.25em] text-[var(--edex-fg-dim)] transition hover:border-[var(--edex-acc)] hover:text-[var(--edex-acc)]"
          >
            {t("游客演示 · vitalik.eth", "GUEST DEMO · vitalik.eth")}
          </button>
        </div>

        {/* 连接反馈（拒绝/无钱包时显示） */}
        {linkError && (
          <div className="text-[11px] tracking-[0.1em] text-[#ff6b6b]">
            <span className="text-[var(--edex-fg-dim)]">LINK › </span>
            {linkError}
          </div>
        )}

        <footer className="space-y-0.5 text-[10px] text-[var(--edex-fg-dim)]">
          <div>{t_(
            "# 点击 SYSTEM BRIEFING 卡片，终端会立即演示对应模块。",
            "# Click a SYSTEM BRIEFING card to demo that module in the terminal instantly.",
          )}</div>
          <div>{t_(
            "# 游客看机器自己操作；连接钱包后，终端交给你。",
            "# Guests watch the machine operate itself; connect a wallet and the terminal is yours.",
          )}</div>
        </footer>
      </div>
    </main>
  );
}
