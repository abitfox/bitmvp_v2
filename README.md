# BitMVP OS — Onchain Workstation

> 链上指挥中心：一个以「黑客工作站」为交互形态的 Web3 多链资产终端。
> 游客打开即可看 AI 自动演示，连接钱包后接管终端——查资产、看信号、扫授权、真实下单，一条命令一个动作。

**线上地址**：[www.bitmvp.com](https://www.bitmvp.com)（部署于 Vercel）

---

## 它是什么

BitMVP OS 把多链资产管理做成一台「终端机」：eDEX-UI 风格的全屏工作站，CRT 扫描线、机械键盘音效、开机引导序列、乱码打字机——但每一个数字都是真实链上读数，不打假数据。

| 模块 | 能力 |
|---|---|
| **PORTFOLIO** | 5 链资产聚合：Multicall3 批量读余额（10 次 RPC 替代 150 次），ENS 反解析，USD 估值与链上分布 |
| **SWAP** | Uniswap V3 实时报价（QuoterV2 全 fee tier 择优）；终端内 `/swap exec` 两段式确认真实下单，精确授权、永不无限 approve |
| **RADAR** | 链上信号流：原生币鲸鱼转账 + ERC-20 Transfer 事件扫描（eth_getLogs）+ 涨跌榜；CoinGecko 主源 + Gate.io 兜底 |
| **SECURITY** | `/revoke` 真实授权扫描：持仓代币 × 已知路由 spender，allowance ≥ 2²⁰⁰ 判 UNLIMITED；一键链上撤销 |
| **AGENT** | MVP-7 AI Copilot（GLM）：SSE 流式输出 + 只读工具循环，读你的持仓给可执行建议 |
| **MISSION LIST** | 上手任务清单：点击即执行，跑完 6 条命令获得 CERTIFIED OPERATOR 徽章 |

## 终端命令

```
/status /gas /portfolio /swap /signals /revoke /ai /demo /help /clear /full-screen /logout
```

完整手册见 [`docs/10_工作站终端命令手册.md`](docs/10_工作站终端命令手册.md)；
架构与调用链路讲解见 [`docs/11_命令调用链路与系统架构.md`](docs/11_命令调用链路与系统架构.md)。

## 技术栈

- **Next.js（App Router）+ TypeScript**：页面与 API 路由一体
- **Tailwind CSS v3 + zustand + framer-motion**：eDEX 风格 UI 与状态管理
- **wagmi v3 + viem**：钱包连接（injected）与合约读写；顶层动作全部走 `wagmi/actions`
- **GLM API**：Copilot 的 LLM 后端（Edge Runtime，SSE 流式）
- **Multicall3 / ENS / eth_getLogs**：链上数据读取的三件套

### 架构一图

```
终端 UI → commands.ts（注册表+分发） → live.ts（fetch 封装） → /api/* 路由
                                                              → lib/chain/*（缓存/多链/价格）
签名通道：commands.ts → wagmi/actions → 浏览器钱包 → 链（swap / approve 只此一路）
```

设计原则：**诚实降级**（数据源挂了明说，不打假数据）、**单链失败不拖全局**（`Promise.allSettled`）、**只读与签名分离**（游客可体验全部只读功能）。

## 本地运行

```bash
npm install

# .env.local（必需）
GLM_API_KEY=你的智谱 API Key

# 可选：覆盖公共 RPC（生产建议 Alchemy）
# RPC_ETHEREUM=https://...
# RPC_BASE=https://...

npm run dev   # http://localhost:3000
```

## 部署（Vercel）

1. 仓库推送到 GitHub 后，Vercel 导入即可（Next.js 零配置）
2. 环境变量设置：`GLM_API_KEY`
3. 绑定域名：`www.bitmvp.com`（Vercel Domains → 添加 → 按提示在域名服务商加 CNAME）
4. Copilot 路由使用 Edge Runtime（`maxDuration 30s`），Vercel 免费档可用

## 安全边界

- 游客模式全程只读；所有写链操作（swap 执行 / 授权撤销）必须浏览器钱包当场签名
- AI 工具白名单且全部只读——即使被 prompt 注入也无法发出交易
- API Key 仅存服务端环境变量，前端不可见
- `.env*` 已在 `.gitignore` 中，密钥不入库

## License

MIT
