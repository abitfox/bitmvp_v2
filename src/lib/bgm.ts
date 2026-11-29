"use client";

/* 背景音乐引擎 —— 播放 public/Granius.m4a（循环），供启动页/摸底页/终端 AUDIO 组件共用。
 *
 * 设计要点：
 * - HTMLAudioElement 单例，loop 循环，音量独立于音效主总线
 * - 浏览器自动播放限制：play() 被拒时挂全局手势兜底，首次点击即续上
 * - 每次进入页面默认开启；底部 Music On/Off 切换仅当前会话生效（不持久化，
 *   刷新/重进后恢复默认开启）
 * - 对外接口（requestBgm/useBgm/isBgmPlaying）与旧合成引擎一致，组件无感切换
 */

import { useEffect, useSyncExternalStore } from "react";

const MUSIC_SRC = "/Granius.m4a";
/** 音乐音量（音乐母带响度大，压得比音效低） */
const MUSIC_VOLUME = 0.28;

let audio: HTMLAudioElement | null = null;
let playing = false;
let gestureHooked = false;
/** 临时挂起（视频弹窗等场景）：挂起期间手势兜底不得重启，恢复后按挂起前状态续播 */
let suspended = false;
let wasPlayingBeforeSuspend = false;
const listeners = new Set<() => void>();

function notify() {
  for (const l of Array.from(listeners)) l();
}

export function subscribeBgm(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function isBgmPlaying(): boolean {
  return playing;
}

function getAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!audio) {
    audio = new Audio(MUSIC_SRC);
    audio.loop = true;
    audio.volume = MUSIC_VOLUME;
    audio.preload = "auto";
  }
  return audio;
}

/** 自动播放策略兜底：play() 被拒后挂全局手势监听，默认开启，首次任意点击重试 */
function hookGesture() {
  if (gestureHooked || typeof window === "undefined") return;
  gestureHooked = true;
  const kick = () => {
    if (!playing && !suspended) void start();
  };
  window.addEventListener("pointerdown", kick);
  window.addEventListener("keydown", kick);
}

async function start() {
  const a = getAudio();
  if (!a) return;
  try {
    await a.play();
    if (!playing) {
      playing = true;
      notify();
    }
  } catch {
    hookGesture();
  }
}

function pause() {
  const a = getAudio();
  if (a) a.pause();
  if (playing) {
    playing = false;
    notify();
  }
}

/** 用户操作入口：切换开关（仅当前会话生效，不持久化——每次进入默认开启） */
export function requestBgm(on: boolean) {
  if (on) void start();
  else pause();
}

/** 页面加载后自动开启（幂等；被浏览器拦截时静默挂起，等待兜底手势） */
export function autoStartBgm() {
  if (!playing && !suspended) void start();
}

/** 临时挂起（不改动持久化偏好）：视频弹窗等需要独占音轨的场景调用 */
export function suspendBgm() {
  suspended = true;
  wasPlayingBeforeSuspend = playing;
  if (playing) pause();
}

/** 解除挂起：仅挂起前正在播放才续上（用户主动关掉的不复活） */
export function resumeBgm() {
  suspended = false;
  if (wasPlayingBeforeSuspend && !playing) void start();
  wasPlayingBeforeSuspend = false;
}

/** React hook：当前是否播放中（跨组件同步）+ 首挂载按偏好自动恢复 */
export function useBgm(): boolean {
  const playing = useSyncExternalStore(subscribeBgm, isBgmPlaying, () => false);
  useEffect(() => {
    autoStartBgm();
  }, []);
  return playing;
}
