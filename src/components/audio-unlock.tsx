"use client";

import { useEffect } from "react";
import { unlockBootAudio } from "@/lib/sfx";

/**
 * 全站音频手势解锁：根布局挂载，任意 pointerdown/keydown 尽早恢复
 * AudioContext（浏览器自动播放策略要求用户手势后才能出声）。
 * unlockBootAudio 幂等，重复触发无副作用；各页面无需各自解锁。
 */
export default function AudioUnlock() {
  useEffect(() => {
    const unlock = () => unlockBootAudio();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  return null;
}
