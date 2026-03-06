import { useSyncExternalStore } from "react";

const TICK_MS = 1000;

let now = Date.now();
let timerId: number | null = null;
const listeners = new Set<() => void>();

const startClock = () => {
  if (timerId !== null) return;

  timerId = window.setInterval(() => {
    now = Date.now();
    listeners.forEach((listener) => listener());
  }, TICK_MS);
};

const stopClock = () => {
  if (timerId === null || listeners.size > 0) return;
  window.clearInterval(timerId);
  timerId = null;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  startClock();

  return () => {
    listeners.delete(listener);
    stopClock();
  };
};

const getSnapshot = () => now;
const subscribeDisabled = () => () => {};

export function useSecondTick(enabled = true) {
  const tick = useSyncExternalStore(enabled ? subscribe : subscribeDisabled, getSnapshot, getSnapshot);
  return enabled ? tick : now;
}
