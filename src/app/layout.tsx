import type { Metadata, Viewport } from "next";
import { Share_Tech_Mono } from "next/font/google";
import ShaderBackground from "@/components/shader-background";
import AudioUnlock from "@/components/audio-unlock";
import { Providers } from "./providers";
import "./globals.css";

const shareTechMono = Share_Tech_Mono({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-mono-terminal",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BitMVP OS — Onchain Workstation",
  description:
    "BitMVP 链上资产智能工作台：多链资产聚合、V3 报价执行、区块信号雷达与 AI Copilot，黑客工作站形态。",
};

/** 移动端视口：禁双指缩放（终端应用形态，防输入聚焦自动放大）、刘海屏延伸 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#070d10",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className={shareTechMono.variable}>
      <body className="antialiased">
        <ShaderBackground />
        <AudioUnlock />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
