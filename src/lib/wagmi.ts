"use client";

import { createConfig, http } from "wagmi";
import { mainnet, base, arbitrum, optimism, bsc } from "wagmi/chains";
import { injected } from "wagmi/connectors";

/**
 * wagmi 配置（移植自 site/app/providers.tsx，与 BitMVP site 同款技术栈）。
 * ssr: true —— Next.js App Router 下必须开启，否则 SSR 读 localStorage 报错。
 */
export const wagmiConfig = createConfig({
  chains: [mainnet, base, arbitrum, optimism, bsc],
  connectors: [injected()],
  transports: {
    [mainnet.id]: http(),
    [base.id]: http(),
    [arbitrum.id]: http(),
    [optimism.id]: http(),
    [bsc.id]: http(),
  },
  ssr: true,
});
