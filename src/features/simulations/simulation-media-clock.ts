/** Observed media positions only; this guard never estimates a future video timestamp. */
export function actualMediaMs(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Chưa đọc được vị trí video thực tế.');
  return Math.floor(seconds * 1000);
}
/** Native tracks can contain a short tail beyond the bank's integer duration.
 * Cap that observed tail; never advance an earlier reaction or invent elapsed time. */
export function simulationMediaMs(seconds: number, durationMs: number): number {
  const observed = actualMediaMs(seconds);
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || observed > durationMs + 1000)
    throw new Error('Thời lượng video không khớp tình huống. Vui lòng tải lại.');
  return Math.min(observed, durationMs);
}
export function completedSimulationMediaMs(seconds: number, nativeDuration: number, durationMs: number): number {
  const observed = actualMediaMs(seconds), nativeEnd = actualMediaMs(nativeDuration);
  if (nativeEnd <= 0 || Math.abs(nativeEnd - durationMs) > 2500 || observed < nativeEnd - 250 || observed < durationMs - 1000)
    throw new Error('Chưa xác nhận được video đã phát hết. Vui lòng tải lại.');
  return simulationMediaMs(seconds, durationMs);
}
export function simulationEndPauseDelay(seconds: number, nativeDuration: number): number {
  // iOS can stop before it delivers playToEnd. Still require that event to complete.
  return Number.isFinite(seconds) && Number.isFinite(nativeDuration) && nativeDuration > 0 && Math.abs(seconds - nativeDuration) <= 0.5 ? 1500 : 300;
}
export class SimulationMediaClock {
  private previous: { ms: number; at: number } | null = null;
  start(ms: number, at: number) { this.previous = { ms, at }; }
  observe(ms: number, at: number): boolean {
    const before = this.previous;
    if (!Number.isSafeInteger(ms) || ms < 0 || !Number.isFinite(at)) return false;
    if (before && (ms < before.ms - 250 || ms - before.ms > Math.max(0, at - before.at) + 1500)) return false;
    this.previous = { ms, at }; return true;
  }
  clear() { this.previous = null; }
}
