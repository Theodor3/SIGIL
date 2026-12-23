import { useSyncExternalStore } from 'react';
import type { Tape } from '../lib/equityTape';

// One verified import per tab. Never persist it or forward prices to the API.
let current: Tape | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getStudyTape() {
  return current;
}
export function setStudyTape(next: Tape | null) {
  if (current === next) return;
  current = next;
  listeners.forEach(listener => listener());
}
export function useSharedTape(): [Tape | null, typeof setStudyTape] {
  return [useSyncExternalStore(subscribe, getStudyTape, () => null), setStudyTape];
}
