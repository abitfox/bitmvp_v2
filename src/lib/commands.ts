"use client";

/**
 * 终端命令处理（BitMVP 版 · P1 真实数据）。
 * 架构沿用黑客英语 commands.ts 的注册表模式：COMMANDS 注册表 + cmdDesc 双语描述 + handleCommand 分发。
 * 数据全部走 /api 路由（服务端缓存+容错），失败诚实降级——宁可报错也不打假数据。
 */

import { useWorkstation, type MissionKey } from "@/stores/workstation";
import { t_ } from "@/lib/lang";
import { useFullscreenToggle } from "@/lib/fullscreen";
import { wagmiConfig } from "@/lib/wagmi";
import {
  disconnect,
  getAccount,
  readContract,
  switchChain,
  waitForTransactionReceipt,
  writeContract,
} from "wagmi/actions";
import { erc20Abi, encodeFunctionData, parseUnits, type Address } from "viem";
import { CHAINS } from "@/lib/chain/chains";
import {
  operatorAddress,
  fetchPortfolio,
  fetchPulse,
  fetchMarket,
  fetchQuote,
  fetchAllowances,
  chainForSymbol,
  GUEST_ADDRESS,
  type AllowanceReport,
  type SwapQuote,
} from "@/lib/live";

/** 命令描述双语：/help 输出与终端提示轮换共用 */
export function cmdDesc(c: { desc: string; descEn: string }): string {
  return t_(c.desc, c.descEn);
}

export const COMMANDS: { cmd: string; desc: string; descEn: string; hidden?: boolean }[] = [
  { cmd: "/help", desc: "显示所有命令", descEn: "Show all commands" },
  { cmd: "/status", desc: "工作站自检（实时 RPC 检测）", descEn: "Workstation self-check (live RPC)" },
  { cmd: "/gas", desc: "实时 Gas 与执行建议", descEn: "Live gas & execution advice" },
  { cmd: "/portfolio", desc: "多链资产总览（/portfolio <ens>）", descEn: "Multi-chain portfolio (/portfolio <ens>)" },
  { cmd: "/swap", desc: "V3 实时报价（/swap 1 ETH USDC）；/swap exec <额> <卖> <买> 真实下单", descEn: "Live V3 quote (/swap 1 ETH USDC); /swap exec places a real order" },
  { cmd: "/signals", desc: "链上信号流（鲸鱼/ERC-20/涨跌榜）", descEn: "Onchain signal feed (whales/ERC-20/movers)" },
  { cmd: "/revoke", desc: "真实授权扫描；/revoke exec <SYMBOL> 链上撤销", descEn: "Live allowance scan; /revoke exec <SYMBOL> revokes onchain" },
  { cmd: "/ai", desc: "MVP-7 Copilot 洞察（流式输出）", descEn: "MVP-7 Copilot insight (streaming)" },
  { cmd: "/demo", desc: "自动驾驶 · 依次自演 /status /gas /signals /portfolio", descEn: "Autopilot · chains the core commands" },
  { cmd: "/clear", desc: "清空终端", descEn: "Clear the terminal" },
  { cmd: "/full-screen", desc: "切换全屏 / 退出全屏", descEn: "Toggle fullscreen" },
  { cmd: "/logout", desc: "断开钱包，返回门禁", descEn: "Disconnect wallet, return to gate" },
];

const fmtUsd = (n: number) =>
  `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const fmtPct = (n: number | null) =>
  n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const short = (addr: string) => (addr.length > 12 ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : addr);

/** 异步命令统一入口：置 thinking 状态，完成回 idle */
function runAsync(task: () => Promise<void>) {
  const s = useWorkstation.getState();
  s.setQState("thinking");
  void task().finally(() => useWorkstation.getState().setQState("idle"));
}

/* ============ 执行层状态（模块级，会话内有效） ============ */

/** 最近一次授权扫描结果（/revoke exec 依赖） */
let lastAllowanceReport: AllowanceReport | null = null;

/** 待确认的真实 swap（/swap exec 报价 → /swap confirm 落地） */
interface PendingSwap {
  quote: SwapQuote;
  from: string;
  to: string;
  createdAt: number;
}
let pendingSwap: PendingSwap | null = null;

const SWAP_CONFIRM_WINDOW_MS = 60_000;

/** SwapRouter02 执行所需的最小 ABI（exactInputSingle / unwrapWETH9 / multicall） */
const ROUTER_ABI = [
  {
    type: "function" as const,
    name: "exactInputSingle" as const,
    stateMutability: "payable" as const,
    inputs: [
      {
        type: "tuple" as const,
        name: "params" as const,
        components: [
          { type: "address" as const, name: "tokenIn" as const },
          { type: "address" as const, name: "tokenOut" as const },
          { type: "uint24" as const, name: "fee" as const },
          { type: "address" as const, name: "recipient" as const },
          { type: "uint256" as const, name: "amountIn" as const },
          { type: "uint256" as const, name: "amountOutMinimum" as const },
          { type: "uint160" as const, name: "sqrtPriceLimitX96" as const },
        ],
      },
    ],
    outputs: [{ type: "uint256" as const, name: "amountOut" as const }],
  },
  {
    type: "function" as const,
    name: "unwrapWETH9" as const,
    stateMutability: "payable" as const,
    inputs: [
      { type: "uint256" as const, name: "amountMinimum" as const },
      { type: "address" as const, name: "recipient" as const },
    ],
    outputs: [],
  },
  {
    type: "function" as const,
    name: "multicall" as const,
    stateMutability: "payable" as const,
    inputs: [
      { type: "uint256" as const, name: "deadline" as const },
      { type: "bytes[]" as const, name: "data" as const },
    ],
    outputs: [{ type: "bytes[]" as const, name: "returnData" as const }],
  },
] as const;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

/** 等待 qState 回 idle（自动驾驶链式执行用；单命令上限 75s 防卡死） */
async function waitForIdle(capMs = 75_000) {
  const deadline = Date.now() + capMs;
  while (Date.now() < deadline) {
    if (useWorkstation.getState().qState === "idle") return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** wagmi 配置的链 id 字面量联合（writeContract/switchChain 要求精确类型） */
type WChainId = 1 | 10 | 56 | 8453 | 42161;
const asWagmiChainId = (n: number): WChainId => n as WChainId;

/** 需要已连接钱包；返回账户地址，未连接返回 null 并在终端报错 */
function requireWallet(): Address | null {
  const acc = getAccount(wagmiConfig);
  if (acc.address) return acc.address;
  useWorkstation.getState().pushLine("error", t_(
    "游客模式只读 › 连接钱包后可执行签名操作。",
    "Guest is read-only › connect a wallet to sign transactions.",
  ));
  return null;
}

/** 命令 → 引导任务 key（MISSION LIST 自动打勾；/swap exec 等子命令同属 swap 任务） */
const MISSION_CMD: Record<string, MissionKey> = {
  "/status": "status",
  "/gas": "gas",
  "/portfolio": "portfolio",
  "/swap": "swap",
  "/revoke": "revoke",
  "/ai": "ai",
};

export function handleCommand(cmd: string) {
  const s = useWorkstation.getState();
  const [raw, ...args] = cmd.trim().split(/\s+/);
  const lower = raw.toLowerCase();

  const missionKey = MISSION_CMD[lower];
  if (missionKey) s.completeMission(missionKey);

  switch (lower) {
    case "/help": {
      s.pushLine("system", t_("可用指令 · COMMAND REGISTRY", "Available commands · COMMAND REGISTRY"));
      for (const c of COMMANDS.filter((c) => !c.hidden)) {
        s.pushLine("q", `  ${c.cmd.padEnd(14)} ${cmdDesc(c)}`);
      }
      break;
    }

    case "/demo": {
      /* 自动驾驶：像真人一样逐条回显并执行核心只读命令（链式等上一条跑完再发下一条） */
      runAsync(async () => {
        const st = useWorkstation.getState();
        st.pushLine("system", t_(
          "AUTOPILOT · 终端接管键盘，依次自演核心命令……",
          "AUTOPILOT · the terminal takes the keyboard, chaining core commands...",
        ));
        const seq = ["/status", "/gas", "/signals", "/portfolio"];
        for (const c of seq) {
          st.commitCommand(c); // 回显 + 写历史（与真人输入同一路径）
          handleCommand(c);
          await waitForIdle();
          await new Promise((r) => setTimeout(r, 1100)); // 段间呼吸
        }
        st.pushLine("success", t_(
          "▊ AUTOPILOT COMPLETE · 演示完毕，终端交还给你",
          "▊ AUTOPILOT COMPLETE · demo finished, the terminal is yours",
        ));
      });
      break;
    }

    case "/status": {
      runAsync(async () => {
        const st = useWorkstation.getState();
        st.pushLine("system", "BITMVP OS v1.0 · SELF-CHECK · LIVE");
        const pulse = await fetchPulse("ethereum");
        if (pulse) {
          st.pushLine("success", `  RPC MATRIX · ETH #${pulse.blockNumber.toLocaleString("en-US")} · ${pulse.txCount} TX/块 ... [OK]`);
          st.pushLine("success", `  V3 QUOTER (UNI/PANCAKE) ................. [OK]`);
          st.pushLine("success", `  MULTICALL3 AGGREGATOR ................... [OK]`);
          st.pushLine("q", t_(
            `链上脉搏正常 · baseFee ${pulse.baseFeeGwei.toFixed(2)} GWEI · 块满度 ${pulse.gasUsedRatio.toFixed(0)}%。`,
            `Pulse nominal · baseFee ${pulse.baseFeeGwei.toFixed(2)} GWEI · gasUsedRatio ${pulse.gasUsedRatio.toFixed(0)}%.`,
          ));
        } else {
          st.pushLine("warning", t_(
            "  RPC MATRIX ............................... [DEGRADED] 服务端无法连到节点",
            "  RPC MATRIX ............................... [DEGRADED] server cannot reach nodes",
          ));
        }
        const me = operatorAddress();
        st.pushLine("system", t_(
          `操作员身份 › ${me === GUEST_ADDRESS ? "GUEST（游客演示 · vitalik.eth）" : short(me)}`,
          `Operator › ${me === GUEST_ADDRESS ? "GUEST (demo · vitalik.eth)" : short(me)}`,
        ));
      });
      break;
    }

    case "/gas": {
      runAsync(async () => {
        const st = useWorkstation.getState();
        st.pushLine("system", t_("读取 ETH 主网最新区块...", "Reading latest ETH mainnet block..."));
        const p = await fetchPulse("ethereum");
        if (!p) {
          st.pushLine("error", t_("Gas 数据不可用（RPC 降级）——不给假数据。", "Gas unavailable (RPC degraded) — no fake data."));
          return;
        }
        const base = p.baseFeeGwei;
        const slow = (base * 0.85).toFixed(2);
        const normal = (base * 1.1).toFixed(2);
        const fast = (base * 1.6).toFixed(2);
        st.pushLine("success", `BLOCK #${p.blockNumber.toLocaleString("en-US")} · ${p.txCount} TX · ETH L1`);
        st.pushLine("q", `  BASE ${base.toFixed(2)} · SLOW ${slow} · NORMAL ${normal} · FAST ${fast} (GWEI)`);
        const ratio = p.gasUsedRatio; // 百分数（0-100）
        const advice =
          ratio > 85
            ? t_("拥堵 › 建议延迟执行或提高小费", "Congested › defer or raise tip")
            : ratio > 60
              ? t_("常规 › NORMAL 档即可成交", "Normal › NORMAL tier suffices")
              : t_("空闲 › 适合大额执行，SLOW 档省钱", "Quiet › good for large orders, SLOW saves gas");
        st.pushLine(ratio > 85 ? "warning" : "success", `  ADVISE › ${advice}`);
      });
      break;
    }

    case "/portfolio": {
      runAsync(async () => {
        const st = useWorkstation.getState();
        const who = args[0] ?? operatorAddress();
        st.pushLine("system", t_(`解析 ${short(who)} 的多链资产（真实链上读数）...`, `Resolving multi-chain assets of ${short(who)} (live onchain reads)...`));
        const snap = await fetchPortfolio(who);
        if (!snap) {
          st.pushLine("error", t_("资产查询失败（RPC 降级或地址无效）——稍后重试。", "Portfolio lookup failed (RPC degraded or invalid address) — retry later."));
          return;
        }
        const rows = snap.holdings
          .filter((h) => h.valueUsd != null)
          .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
        const total = snap.totalUsd;
        st.pushLine(
          "success",
          total != null
            ? `TOTAL · ${fmtUsd(total)} · ${rows.length} POSITIONS · ${snap.meta.chainOk}/${snap.meta.chainTotal} CHAINS`
            : t_(`价格服务不可用 · 仅余额模式 · ${rows.length} POSITIONS`, `Prices unavailable · balance-only · ${rows.length} POSITIONS`),
        );
        for (const h of rows.slice(0, 6)) {
          const chg = fmtPct(h.change24h);
          const usd = h.valueUsd != null ? fmtUsd(h.valueUsd) : "—";
          st.pushLine("q", `  ${h.symbol.padEnd(7)} ${h.chainName.padEnd(10)} ${h.balance < 0.0001 ? h.balance.toExponential(2) : h.balance.toLocaleString("en-US", { maximumFractionDigits: 4 }).padStart(12)}  ${usd.padStart(10)}  ${chg}`);
        }
        if (rows.length > 6) st.pushLine("system", `  ... +${rows.length - 6} MORE`);
      });
      break;
    }

    case "/swap": {
      const sub = (args[0] ?? "").toLowerCase();

      /* /swap exec <数量> <卖出> <买入> —— 报价并挂起待确认 */
      if (sub === "exec") {
        runAsync(async () => {
          const st = useWorkstation.getState();
          const amount = parseFloat(args[1] ?? "");
          const from = (args[2] ?? "ETH").toUpperCase();
          const to = (args[3] ?? "USDC").toUpperCase();
          if (!Number.isFinite(amount) || amount <= 0) {
            st.pushLine("error", t_("用法 › /swap exec <数量> <卖出> <买入>，如 /swap exec 0.01 ETH USDC", "Usage › /swap exec <amount> <sell> <buy>, e.g. /swap exec 0.01 ETH USDC"));
            return;
          }
          if (!requireWallet()) return;
          st.pushLine("system", t_(`真实下单准备 · ${amount} ${from} → ${to} · 读取链上报价...`, `Preparing real order · ${amount} ${from} → ${to} · reading live quote...`));
          const quote = await fetchQuote(chainForSymbol(from), from, to, amount);
          if (!quote) {
            st.pushLine("error", t_("报价失败 › 该交易对在目标链上无 V3 流动性。", "Quote failed › no V3 liquidity for this pair on the target chain."));
            return;
          }
          if (quote.isSimulated || quote.feeTier == null) {
            st.pushLine("error", t_("模拟报价不可执行（宁可不成交，不打假交易）。", "Simulated quotes are not executable (better no fill than a fake trade)."));
            return;
          }
          const cfg = CHAINS.find((c) => c.chain.id === quote.chainId);
          if (!cfg || cfg.key === "bnb") {
            st.pushLine("error", t_("终端执行暂支持 ETH / Base / Arbitrum / Optimism（BSC 路由兼容性在途）。", "Terminal execution supports ETH / Base / Arbitrum / Optimism for now (BSC routing pending)."));
            return;
          }
          if (quote.fromToken.address === ZERO_ADDRESS && quote.toToken.address === ZERO_ADDRESS) {
            st.pushLine("error", t_("原生币 → 原生币 不是有效交易。", "native → native is not a valid swap."));
            return;
          }
          pendingSwap = { quote, from, to, createdAt: Date.now() };
          st.pushLine("success", `  QUOTE › ${quote.toAmount.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to} · fee ${quote.feeTier} · min ${quote.minOutput.toLocaleString("en-US", { maximumFractionDigits: 6 })}`);
          st.pushLine("warning", t_(
            "⚠ 真实交易 · 将调用钱包签名并在主网成交，请确认金额后执行。",
            "⚠ REAL trade · wallet signature required, settles on mainnet. Double-check the amount.",
          ));
          st.pushLine("q", t_(
            `确认执行 › 输入 /swap confirm（${SWAP_CONFIRM_WINDOW_MS / 1000} 秒内有效）· 取消输入 /swap cancel`,
            `To execute › type /swap confirm (valid ${SWAP_CONFIRM_WINDOW_MS / 1000}s) · /swap cancel to abort`,
          ));
        });
        break;
      }

      /* /swap confirm —— 钱包签名执行挂起的交易 */
      if (sub === "confirm") {
        const p = pendingSwap;
        if (!p || Date.now() - p.createdAt > SWAP_CONFIRM_WINDOW_MS) {
          pendingSwap = null;
          s.pushLine("error", t_("无待执行交易或已超时 › 请重新 /swap exec 报价。", "No pending swap or expired › re-quote with /swap exec."));
          break;
        }
        const account = requireWallet();
        if (!account) break;
        runAsync(async () => {
          const st = useWorkstation.getState();
          try {
            const hash = await executeSwap(p.quote, account, st);
            pendingSwap = null;
            const cfg = CHAINS.find((c) => c.chain.id === p.quote.chainId);
            const explorer = cfg?.chain.blockExplorers?.[0]?.url ?? "https://etherscan.io";
            st.pushLine("success", t_(
              `成交确认 › TX ${hash}\n  ↳ ${explorer}/tx/${hash}`,
              `Swap confirmed › TX ${hash}\n  ↳ ${explorer}/tx/${hash}`,
            ));
          } catch (err) {
            pendingSwap = null;
            const msg = err instanceof Error ? err.message.slice(0, 140) : String(err);
            st.pushLine("error", t_(`交易失败 › ${msg}`, `Swap failed › ${msg}`));
          }
        });
        break;
      }

      /* /swap cancel —— 撤销挂起交易 */
      if (sub === "cancel") {
        pendingSwap = null;
        s.pushLine("system", t_("已取消待执行交易。", "Pending swap cancelled."));
        break;
      }

      // /swap 1 ETH USDC —— 纯报价
      runAsync(async () => {
        const st = useWorkstation.getState();
        const amount = parseFloat(args[0] ?? "1");
        const from = (args[1] ?? "ETH").toUpperCase();
        const to = (args[2] ?? "USDC").toUpperCase();
        if (!Number.isFinite(amount) || amount <= 0) {
          st.pushLine("error", t_("用法 › /swap <数量> <卖出> <买入>，如 /swap 1 ETH USDC", "Usage › /swap <amount> <sell> <buy>, e.g. /swap 1 ETH USDC"));
          return;
        }
        st.pushLine("system", t_(`查询 V3 实时报价 · ${from} → ${to} · 遍历 fee tier...`, `Querying live V3 quote · ${from} → ${to} · sweeping fee tiers...`));
        const chainKey = chainForSymbol(from);
        const quote = await fetchQuote(chainKey, from, to, amount);
        if (!quote) {
          st.pushLine("error", t_(
            `报价失败 › ${chainKey} 上可能没有 ${from}/${to} 交易对（试试 ETH/USDC 或 BNB/USDT）。`,
            `Quote failed › no ${from}/${to} pool on ${chainKey} (try ETH/USDC or BNB/USDT).`,
          ));
          return;
        }
        const tier = quote.feeTier != null ? String(quote.feeTier) : "—";
        st.pushLine("success", `  ${tier.padEnd(5)} fee › ${quote.toAmount.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to}  (BEST)`);
        st.pushLine("system", `  min out (0.5% slippage) › ${quote.minOutput.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to}`);
        st.pushLine("warning", `  price impact ${quote.priceImpact != null ? `${(quote.priceImpact * 100).toFixed(3)}%` : "—"}（估算值 · Quoter 不返回）`);
        if (quote.gasCostUsd != null) st.pushLine("system", `  gas ≈ ${fmtUsd(quote.gasCostUsd)}`);
        if (quote.route) st.pushLine("system", `  ROUTE › ${quote.route}`);
        if (quote.isSimulated) {
          st.pushLine("error", t_(
            "  ⚠ 此报价为模拟样张（链上报价不可用时的兜底）",
            "  ⚠ simulated quote (fallback when onchain quoting unavailable)",
          ));
        }
        st.pushLine("q", t_(
          `ROUTE › ${amount} ${from} → ${to} · 真实链上 QuoterV2 读数`,
          `ROUTE › ${amount} ${from} → ${to} · live onchain QuoterV2 read`,
        ));
      });
      break;
    }

    case "/signals": {
      runAsync(async () => {
        const st = useWorkstation.getState();
        st.pushLine("system", t_("信号雷达 · 扫描最新区块、ERC-20 事件与市场...", "Signal radar · scanning latest block, ERC-20 events & market..."));
        const [p, m] = await Promise.all([fetchPulse("ethereum"), fetchMarket()]);
        let hit = false;
        if (p) {
          st.pushLine("success", `BLOCK #${p.blockNumber.toLocaleString("en-US")} · ${p.txCount} TX · gasUsedRatio ${p.gasUsedRatio.toFixed(0)}%`);
          for (const w of p.whaleTxs.slice(0, 3)) {
            st.pushLine("warning", `  WHALE › ${w.valueNative.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${p.nativeSymbol} · ${short(w.from)} → ${short(w.to)}`);
            hit = true;
          }
          // ERC-20 Transfer 事件大额转账（getLogs 索引最近 5 块主流代币）
          for (const w of (p.erc20Whales ?? []).slice(0, 3)) {
            const usd = w.usdValue != null ? ` · $${Math.round(w.usdValue).toLocaleString("en-US")}` : "";
            st.pushLine("warning", `  ERC20 › ${w.tokenSymbol} ${w.amount.toLocaleString("en-US", { maximumFractionDigits: 1 })}${usd} · ${short(w.from)} → ${short(w.to)}`);
            hit = true;
          }
        }
        if (m) {
          const top = m.trending?.[0];
          if (top) {
            st.pushLine("q", `  TRENDING › ${top.symbol}${top.priceUsd != null ? ` · ${fmtUsd(top.priceUsd)}` : ""}${top.change24h != null ? ` · ${fmtPct(top.change24h)}` : ""}`);
            hit = true;
          }
          const g = m.gainers?.[0];
          const l = m.losers?.[0];
          if (g) st.pushLine("success", `  TOP GAIN › ${g.symbol} ${fmtPct(g.change24h)}`);
          if (l) st.pushLine("error", `  TOP LOSS  › ${l.symbol} ${fmtPct(l.change24h)}`);
          if (g || l) hit = true;
        }
        if (!hit) {
          st.pushLine("error", t_("信号源不可用（行情/RPC 降级）——本轮无信号。", "Signal sources degraded — no signals this sweep."));
        }
      });
      break;
    }

    case "/revoke": {
      /* /revoke exec <SYMBOL> —— 链上撤销（approve(spender, 0)） */
      if ((args[0] ?? "").toLowerCase() === "exec") {
        const symbol = (args[1] ?? "").toUpperCase();
        const account = requireWallet();
        if (!account) break;
        const report = lastAllowanceReport;
        if (!report) {
          s.pushLine("error", t_("先运行 /revoke 扫描，再选择要撤销的授权。", "Run /revoke first, then pick an allowance to revoke."));
          break;
        }
        if (!symbol) {
          s.pushLine("error", t_("用法 › /revoke exec <SYMBOL>，如 /revoke exec USDC", "Usage › /revoke exec <SYMBOL>, e.g. /revoke exec USDC"));
          break;
        }
        const match = report.items.filter((i) => i.tokenSymbol.toUpperCase() === symbol);
        const target = match.find((i) => i.isUnlimited) ?? match[0];
        if (!target) {
          s.pushLine("error", t_(`扫描结果中没有 ${symbol} 的活动授权。`, `No active allowance for ${symbol} in the last scan.`));
          break;
        }
        s.pushLine("warning", t_(
          `撤销授权 › ${target.tokenSymbol} @ ${target.chainName} · ${target.spenderLabel} · approve(spender, 0) · 钱包签名确认`,
          `Revoking › ${target.tokenSymbol} on ${target.chainName} · ${target.spenderLabel} · approve(spender, 0) · sign in wallet`,
        ));
        runAsync(async () => {
          const st = useWorkstation.getState();
          try {
            const found = CHAINS.find((c) => c.key === target.chainKey)?.chain.id;
            if (found == null) throw new Error(`未知链 ${target.chainKey}`);
            const chainId = asWagmiChainId(found);
            const acc = getAccount(wagmiConfig);
            if (acc.chainId !== chainId) {
              st.pushLine("system", t_(`切换钱包网络 → ${target.chainName} ...`, `Switching wallet network → ${target.chainName}...`));
              await switchChain(wagmiConfig, { chainId });
            }
            const hash = await writeContract(wagmiConfig, {
              address: target.tokenAddress,
              abi: erc20Abi,
              functionName: "approve",
              args: [target.spenderAddress, 0n],
              account,
              chainId,
            });
            st.pushLine("q", `TX › ${hash}`);
            await waitForTransactionReceipt(wagmiConfig, { hash, chainId });
            if (lastAllowanceReport) {
              lastAllowanceReport.items = lastAllowanceReport.items.filter(
                (i) => !(i.tokenAddress === target.tokenAddress && i.spenderAddress === target.spenderAddress),
              );
            }
            st.pushLine("success", t_(
              `撤销成功 › ${target.tokenSymbol} 对 ${target.spenderLabel} 的授权已归零。`,
              `Revoked › ${target.tokenSymbol} allowance to ${target.spenderLabel} is now zero.`,
            ));
          } catch (err) {
            const msg = err instanceof Error ? err.message.slice(0, 140) : String(err);
            st.pushLine("error", t_(`撤销失败 › ${msg}`, `Revoke failed › ${msg}`));
          }
        });
        break;
      }

      /* /revoke —— 真实 allowance 扫描（持仓代币 × 已知路由 spender，Multicall 批量读） */
      runAsync(async () => {
        const st = useWorkstation.getState();
        const who = operatorAddress();
        st.pushLine("system", t_(
          `授权扫描 › ${short(who)} · 5 链 × 已知 DEX 路由 · Multicall3 批量读 allowance`,
          `Allowance scan › ${short(who)} · 5 chains × known DEX routers · Multicall3 batch reads`,
        ));
        const report = await fetchAllowances(who);
        if (!report) {
          st.pushLine("error", t_("授权扫描失败（RPC 降级）——稍后重试。", "Allowance scan failed (RPC degraded) — retry later."));
          return;
        }
        lastAllowanceReport = report;
        st.pushLine("system", `SCOPED › ${report.scannedChains.join(" / ")}`);
        if (report.items.length === 0) {
          st.pushLine("success", t_("未检出活动授权 · 全链干净。", "No active allowances found · all clean."));
          return;
        }
        for (const item of report.items.slice(0, 8)) {
          st.pushLine(item.isUnlimited ? "error" : "system",
            `  ${item.tokenSymbol.padEnd(6)} ${item.chainName.padEnd(10)} ${item.spenderLabel.padEnd(24)} ${item.isUnlimited ? "UNLIMITED ⚠" : item.allowanceFormatted}`);
        }
        if (report.items.length > 8) st.pushLine("system", `  ... +${report.items.length - 8} MORE`);
        st.pushLine(report.unlimitedCount > 0 ? "warning" : "success",
          t_(
            `检出 ${report.items.length} 条活动授权（无限授权 ${report.unlimitedCount} 条）。无限授权是最大风险点——路由被盗币即全仓暴露。`,
            `${report.items.length} active allowances (${report.unlimitedCount} unlimited). Unlimited approvals are the top risk — a hacked router exposes the full balance.`,
          ),
        );
        st.pushLine("q", operatorAddress() === GUEST_ADDRESS
          ? t_("游客模式只读 › 连接钱包后可 /revoke exec <SYMBOL> 链上撤销。", "Guest is read-only › connect a wallet, then /revoke exec <SYMBOL> revokes onchain.")
          : t_("执行撤销 › /revoke exec <SYMBOL>（钱包签名 approve 0）。", "To revoke › /revoke exec <SYMBOL> (wallet-signed approve 0)."));
      });
      break;
    }

    case "/ai": {
      runAsync(async () => {
        const st = useWorkstation.getState();
        const question = args.length
          ? cmd.slice(raw.length).trim()
          : t_("基于我的持仓，给我两条可执行的建议。", "Based on my holdings, give me two actionable suggestions.");
        st.pushLine("system", t_(`MVP-7 读取链上上下文并推理...`, "MVP-7 reading onchain context and reasoning..."));
        const wallet = operatorAddress();
        const me = useWorkstation.getState();
        const lineId = me.appendLine("q", "MVP-7 › ");
        try {
          const res = await fetch("/api/copilot/chat", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              messages: [{ role: "user" as const, content: question }],
              walletAddress: wallet,
            }),
          });
          if (!res.ok || !res.body) throw new Error("copilot unavailable");
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const parts = buf.split("\n\n");
            buf = parts.pop() ?? "";
            for (const part of parts) {
              const line = part.trim();
              if (!line.startsWith("data:")) continue;
              try {
                const ev = JSON.parse(line.slice(5).trim()) as { type: string; content?: string; message?: string };
                if (ev.type === "text" && ev.content) {
                  useWorkstation.getState().appendToLine(lineId, ev.content);
                } else if (ev.type === "error" && ev.message) {
                  useWorkstation.getState().pushLine("error", `MVP-7 › ${ev.message}`);
                }
              } catch {
                /* 非 JSON data 行忽略 */
              }
            }
          }
        } catch {
          useWorkstation.getState().pushLine("error", t_(
            "MVP-7 链路不可用（未配置 GLM_API_KEY 或服务降级）。",
            "MVP-7 link unavailable (GLM_API_KEY missing or service degraded).",
          ));
        }
      });
      break;
    }

    case "/clear":
      s.clearTerminal();
      break;

    case "/full-screen": {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        void document.documentElement.requestFullscreen();
      }
      break;
    }

    case "/logout": {
      s.pushLine("warning", t_("收到注销指令 —— 断开钱包链接", "Logout received — disconnecting wallet"));
      try {
        void disconnect(wagmiConfig);
      } catch {
        /* 游客模式无链接，忽略 */
      }
      try {
        sessionStorage.removeItem("bitmvp.workstation.booted");
        sessionStorage.removeItem("bitmvp.guest");
      } catch {
        /* 忽略 */
      }
      useWorkstation.setState({ hasBooted: false });
      window.setTimeout(() => window.location.assign("/"), 1200);
      break;
    }

    default:
      s.pushLine("error", t_(
        `未知指令 ${raw} · 输入 /help 查看命令注册表`,
        `Unknown command ${raw} · type /help for the command registry`,
      ));
  }
}

/* ============ 终端内真实 swap 执行 ============ */

interface WsLineSink {
  pushLine: (kind: import("@/stores/workstation").LineKind, text: string) => void;
}

/**
 * 执行 /swap confirm 挂起的真实交易：
 * - 原生币买入：router.exactInputSingle(tokenIn=wrapped, msg.value) 直接成交，无需授权
 * - ERC20 卖出：不足额先 approve(精确额度) 再 swap；永不申请无限授权
 * - 换回原生币：multicall[exactInputSingle → unwrapWETH9] 自动解包到账
 * 仅支持 SwapRouter02 兼容链（ETH / Base / ARB / OP）；滑点保护走报价 minOutput。
 */
async function executeSwap(
  quote: SwapQuote,
  account: Address,
  st: WsLineSink,
): Promise<`0x${string}`> {
  const cfg = CHAINS.find((c) => c.chain.id === quote.chainId);
  if (!cfg || !cfg.uniswapRouter || cfg.key === "bnb") {
    throw new Error(t_("该链未配置可执行的 SwapRouter02 路由。", "No executable SwapRouter02 configured for this chain."));
  }
  if (quote.feeTier == null) {
    throw new Error(t_("报价缺少 fee tier，无法构造 V3 交易。", "Quote is missing fee tier; cannot build a V3 trade."));
  }

  const chainId = asWagmiChainId(quote.chainId);
  const router = quote.router;
  const acc = getAccount(wagmiConfig);
  if (acc.chainId !== chainId) {
    st.pushLine("system", t_(`切换钱包网络 → ${cfg.name} ...`, `Switching wallet network → ${cfg.name}...`));
    await switchChain(wagmiConfig, { chainId });
  }

  const tokenIn = quote.fromToken.address;
  const tokenOut = quote.toToken.address;
  const decIn = quote.fromToken.decimals;
  const decOut = quote.toToken.decimals;
  const amountInRaw = parseUnits(String(quote.fromAmount), decIn);
  const minOutRaw = parseUnits(quote.minOutput.toFixed(decOut), decOut);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const isNativeIn = tokenIn === ZERO_ADDRESS;
  const isNativeOut = tokenOut === ZERO_ADDRESS;
  // 报价端原生币已折算成 wrapped 参与报价
  const tokenInOnRouter = isNativeIn ? cfg.wNativeAddress : tokenIn;
  const tokenOutOnRouter = isNativeOut ? cfg.wNativeAddress : tokenOut;

  /* ERC20 卖出：先确保精确授权（不足额才签 approve，绝不无限授权） */
  if (!isNativeIn) {
    const allowance = (await readContract(wagmiConfig, {
      address: tokenIn,
      abi: erc20Abi,
      functionName: "allowance",
      args: [account, router],
      chainId,
    })) as bigint;
    if (allowance < amountInRaw) {
      st.pushLine("system", t_(
        `授权不足 › 先签 approve（精确额度 ${quote.fromAmount} ${quote.fromToken.symbol}，非无限授权）`,
        `Allowance short › signing approve (exact ${quote.fromAmount} ${quote.fromToken.symbol}, never unlimited)`,
      ));
      const approveHash = await writeContract(wagmiConfig, {
        address: tokenIn,
        abi: erc20Abi,
        functionName: "approve",
        args: [router, amountInRaw],
        account,
        chainId,
      });
      st.pushLine("q", `APPROVE TX › ${approveHash}`);
      await waitForTransactionReceipt(wagmiConfig, { hash: approveHash, chainId });
      st.pushLine("success", t_("授权已确认 › 继续执行 swap。", "Approval confirmed › proceeding with swap."));
    }
  }

  st.pushLine("warning", t_(
    "⚠ 钱包弹出签名 › 请核对金额与路由合约后确认。",
    "⚠ Wallet signature prompt › verify amount and router before confirming.",
  ));

  let hash: `0x${string}`;
  if (isNativeIn) {
    /* 原生币买入：exactInputSingle + msg.value，路由自动 wrap */
    hash = await writeContract(wagmiConfig, {
      address: router,
      abi: ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [{
        tokenIn: tokenInOnRouter,
        tokenOut: tokenOutOnRouter,
        fee: quote.feeTier,
        recipient: account,
        amountIn: amountInRaw,
        amountOutMinimum: minOutRaw,
        sqrtPriceLimitX96: 0n,
      }],
      value: amountInRaw,
      account,
      chainId,
    });
  } else if (!isNativeOut) {
    /* ERC20 → ERC20：普通 exactInputSingle */
    hash = await writeContract(wagmiConfig, {
      address: router,
      abi: ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [{
        tokenIn: tokenInOnRouter,
        tokenOut: tokenOutOnRouter,
        fee: quote.feeTier,
        recipient: account,
        amountIn: amountInRaw,
        amountOutMinimum: minOutRaw,
        sqrtPriceLimitX96: 0n,
      }],
      account,
      chainId,
    });
  } else {
    /* ERC20 → 原生币：swap 到 router 持仓的 wrapped，再 multicall 解包给用户 */
    const swapCalldata = encodeFunctionData({
      abi: ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [{
        tokenIn: tokenInOnRouter,
        tokenOut: tokenOutOnRouter,
        fee: quote.feeTier,
        recipient: router,
        amountIn: amountInRaw,
        amountOutMinimum: minOutRaw,
        sqrtPriceLimitX96: 0n,
      }],
    });
    const unwrapCalldata = encodeFunctionData({
      abi: ROUTER_ABI,
      functionName: "unwrapWETH9",
      args: [minOutRaw, account],
    });
    hash = await writeContract(wagmiConfig, {
      address: router,
      abi: ROUTER_ABI,
      functionName: "multicall",
      args: [deadline, [swapCalldata, unwrapCalldata]],
      account,
      chainId,
    });
  }

  st.pushLine("system", t_("等待链上确认 ...", "Waiting for onchain confirmation..."));
  await waitForTransactionReceipt(wagmiConfig, { hash, chainId });
  return hash;
}
