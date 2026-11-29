import {
  createPublicClient,
  http,
  isAddress,
  getAddress,
  formatUnits,
  type Address,
} from "viem";
import { erc20Abi } from "viem";
import { mainnet } from "viem/chains";
import { CHAINS } from "./chains";
import { TOKENS } from "./tokens";
import { cached } from "./cache";

/**
 * 授权安全层 —— 扫描钱包对已知 DEX 路由的 ERC-20 allowance。
 *
 * 原理：链上无法枚举「谁授权过什么」（Approval 事件只能按 spender 反查），
 * 所以与代币清单同理：拿「钱包持仓代币 × 已知路由 spender」做笛卡尔积，
 * Multicall3 一次批量读 allowance + balanceOf，只上报非零授权。
 *
 * 判定规则：
 * - allowance >= 2^200 视为 UNLIMITED（无限授权，真实风险点）
 * - 其余为精确授权（数值上报，通常安全）
 */

export interface KnownSpender {
  label: string;
  address: Address;
}

/** 各链已知 DEX 路由（本工作站 swap 执行也走这些合约） */
const SPENDERS: Record<string, KnownSpender[]> = {
  ethereum: [
    { label: "Uniswap SwapRouter02", address: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45" },
    { label: "Uniswap UniversalRouter", address: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD" },
  ],
  base: [
    { label: "Uniswap SwapRouter02", address: "0x2626664c2603336E57B271c5C0b26F421741e481" },
    { label: "Uniswap UniversalRouter", address: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD" },
  ],
  arbitrum: [
    { label: "Uniswap SwapRouter02", address: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45" },
    { label: "Uniswap UniversalRouter", address: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD" },
  ],
  optimism: [
    { label: "Uniswap SwapRouter02", address: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45" },
    { label: "Uniswap UniversalRouter", address: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD" },
  ],
  bnb: [{ label: "PancakeSwap Smart Router", address: "0x1b81D678ffb9C0263b24A97847620C99d213eB14" }],
};

export interface AllowanceItem {
  chainKey: string;
  chainName: string;
  tokenSymbol: string;
  tokenAddress: Address;
  decimals: number;
  spenderLabel: string;
  spenderAddress: Address;
  /** 已授权数量（格式化） */
  allowanceFormatted: string;
  /** 无限授权（allowance ≥ 2^200） */
  isUnlimited: boolean;
  /** 钱包当前持有数量（格式化；0 表示已清仓但授权仍在） */
  balanceFormatted: number;
}

export interface AllowanceReport {
  /** checksum 地址 */
  address: string;
  /** 非零授权条目（无限授权优先） */
  items: AllowanceItem[];
  unlimitedCount: number;
  scannedChains: string[];
  scannedAt: string;
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

/** ENS/地址归一（与 portfolio 同款逻辑） */
async function resolveAddress(input: string): Promise<Address> {
  const trimmed = input.trim();
  if (isAddress(trimmed)) return getAddress(trimmed);
  if (trimmed.toLowerCase().endsWith(".eth")) {
    const ethCfg = CHAINS.find((c) => c.key === "ethereum");
    if (!ethCfg) throw new Error("Ethereum 链未配置");
    const client = createPublicClient({ chain: mainnet, transport: http(ethCfg.rpcUrl) });
    const resolved = await client.getEnsAddress({ name: trimmed });
    if (!resolved) throw new Error(`ENS 解析失败: ${trimmed}`);
    return resolved;
  }
  throw new Error(`无效的地址或 ENS 名: ${input}`);
}

export async function getAllowanceReport(address: string): Promise<AllowanceReport> {
  const owner = await resolveAddress(address);
  return cached(`allowance:${owner}`, 60_000, async () => {
    const chains = CHAINS.filter((c) => !c.testnet && SPENDERS[c.key]);
    const items: AllowanceItem[] = [];
    const scannedChains: string[] = [];

    await Promise.all(
      chains.map(async (cfg) => {
        try {
          const client = createPublicClient({ chain: cfg.chain, transport: http(cfg.rpcUrl) });
          const tokens = (TOKENS[cfg.key] ?? []).filter((t) => t.address !== ZERO_ADDRESS);
          const spenders = SPENDERS[cfg.key];
          if (tokens.length === 0) return;

          // Multicall 批量读：每代币 balanceOf + 每(token,spender) allowance
          const contracts = tokens.flatMap((t) => [
            {
              address: t.address,
              abi: erc20Abi,
              functionName: "balanceOf" as const,
              args: [owner] as const,
            },
            ...spenders.map((s) => ({
              address: t.address,
              abi: erc20Abi,
              functionName: "allowance" as const,
              args: [owner, s.address] as const,
            })),
          ]);

          const results = await client.multicall({ contracts, allowFailure: true });
          scannedChains.push(cfg.name);

          for (let i = 0; i < tokens.length; i++) {
            const base = i * (1 + spenders.length);
            const balRes = results[base];
            const balanceRaw =
              balRes.status === "success" ? (balRes.result as bigint) : 0n;
            if (balanceRaw === 0n) {
              // 无持仓也检查 allowance：清仓后遗留的无限授权仍是风险点
            }
            const balanceFormatted = Number(formatUnits(balanceRaw, tokens[i].decimals));

            for (let j = 0; j < spenders.length; j++) {
              const r = results[base + 1 + j];
              if (r.status !== "success") continue;
              const allowanceRaw = r.result as bigint;
              if (allowanceRaw === 0n) continue;
              const isUnlimited = allowanceRaw >= 2n ** 200n;
              items.push({
                chainKey: cfg.key,
                chainName: cfg.name,
                tokenSymbol: tokens[i].symbol,
                tokenAddress: tokens[i].address,
                decimals: tokens[i].decimals,
                spenderLabel: spenders[j].label,
                spenderAddress: spenders[j].address,
                allowanceFormatted: isUnlimited
                  ? "UNLIMITED"
                  : Number(formatUnits(allowanceRaw, tokens[i].decimals)).toLocaleString("en-US", { maximumFractionDigits: 4 }),
                isUnlimited,
                balanceFormatted,
              });
            }
          }
        } catch (err) {
          // 单链失败不影响整体（诚实降级：少扫一条链）
          console.warn(`[security] allowance scan failed on ${cfg.key}:`, err);
        }
      }),
    );

    items.sort((a, b) => {
      if (a.isUnlimited !== b.isUnlimited) return a.isUnlimited ? -1 : 1;
      return a.chainKey.localeCompare(b.chainKey) || a.tokenSymbol.localeCompare(b.tokenSymbol);
    });

    return {
      address: owner,
      items,
      unlimitedCount: items.filter((i) => i.isUnlimited).length,
      scannedChains,
      scannedAt: new Date().toISOString(),
    } satisfies AllowanceReport;
  });
}
