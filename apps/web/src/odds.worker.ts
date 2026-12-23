// Runs the odds maths off the main thread so the screen never freezes.
import { calculateOdds, seededRng, type OddsInput } from "@poker/core";

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage: (data: unknown) => void };
ctx.onmessage = (e: MessageEvent) => {
  const { id, input } = e.data as { id: number; input: Omit<OddsInput, "rng"> };
  try {
    ctx.postMessage({ id, result: calculateOdds({ ...input, rng: seededRng((Date.now() ^ (id * 2654435761)) >>> 0) }) });
  } catch (err) {
    ctx.postMessage({ id, error: (err as Error).message });
  }
};
