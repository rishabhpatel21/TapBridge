/** Splits an answer into sentences so each can animate in on its own line. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** Next open index when stepping through `count` questions; stays put at the ends. */
export function stepIndex(current: number | null, step: -1 | 1, count: number): number {
  if (count <= 0) return 0;
  const from = current ?? (step === 1 ? -1 : count);
  return Math.min(count - 1, Math.max(0, from + step));
}
