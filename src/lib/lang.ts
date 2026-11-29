"use client";

/* 语言切换 —— 就地双语方案的运行时（lib/fullscreen 同款轻量发布订阅，与 fx.ts/bgm.ts 同模式）。
 *
 * 设计要点：
 * - 就地双语：字符串永远写在使用位置（t("中文", "English")），禁止 key 化语言包（2026-10-03 定案）；
 * - 优先级链：localStorage 手动选择 > 浏览器语言探测（zh* → 中文，其余 → 英文）> 默认中文；
 * - SSR 安全：服务端快照恒为 "zh"，挂载后 useSyncExternalStore 自动用客户端快照校正，
 *   规避 hydration mismatch（与 useIsDesktop 同手法）；
 * - useT()（组件内）与 t_()（非 React 代码）共用同一状态源；
 * - localStorage 异常（隐私模式等）静默降级为仅会话内生效。
 */

import { useSyncExternalStore } from "react";

export type Lang = "zh" | "en";

const KEY = "he.lang";

let lang: Lang = "zh";
let hydrated = false;
const listeners = new Set<() => void>();

function ensureHydrated() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    /* 隐私模式等：走探测 */
  }
  if (stored === "zh" || stored === "en") {
    lang = stored;
  } else {
    // 无历史选择：按浏览器语言环境探测（只区分中/英两语言，其余一律英文）
    try {
      const nav = (navigator.languages?.[0] ?? navigator.language ?? "")
        .toLowerCase();
      lang = nav.startsWith("zh") ? "zh" : "en";
    } catch {
      lang = "zh";
    }
  }
}

function notify() {
  for (const l of Array.from(listeners)) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function getLang(): Lang {
  ensureHydrated();
  return lang;
}

/** 用户操作入口：切换语言并持久化 */
export function requestLang(v: Lang) {
  ensureHydrated();
  if (lang === v) return;
  lang = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* 仅会话内生效 */
  }
  notify();
}

/** React hook：当前语言（服务端快照恒 zh，挂载后按探测/记忆校正） */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, () => "zh" as Lang);
}

/** React hook：就地双语翻译函数，用法 t("进入系统", "Enter System") */
export function useT() {
  const l = useLang();
  return (zh: string, en: string): string => (l === "zh" ? zh : en);
}

/** 非 React 代码用（命令输出、store 校验提示等）：t_("已保存", "Saved") */
export function t_(zh: string, en: string): string {
  ensureHydrated();
  return lang === "zh" ? zh : en;
}

/** 非 React 代码取当前语言（localize 类一次性改写用） */
export function langNow(): Lang {
  ensureHydrated();
  return lang;
}
