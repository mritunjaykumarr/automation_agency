import { readFileSync } from 'fs';

/**
 * How full the container's memory is, from 0 to 1, or null when it cannot be read.
 * Render runs services in a cgroup, so the headless browser's processes count too
 * (process.memoryUsage() only sees Node itself).
 */
export function containerMemoryUse(): number | null {
  const read = (path: string) => {
    try {
      return readFileSync(path, 'utf8').trim();
    } catch {
      return null;
    }
  };
  // cgroup v2, then v1.
  const used = read('/sys/fs/cgroup/memory.current') ?? read('/sys/fs/cgroup/memory/memory.usage_in_bytes');
  const rawLimit = read('/sys/fs/cgroup/memory.max') ?? read('/sys/fs/cgroup/memory/memory.limit_in_bytes');
  const envLimitMb = Number(process.env.MEMORY_LIMIT_MB) || 0;
  let limit = rawLimit && rawLimit !== 'max' ? Number(rawLimit) : 0;
  // v1 reports a huge number when there is no limit.
  if (!limit || limit > 2 ** 50) limit = envLimitMb * 1024 * 1024;
  if (!used || !limit) return null;
  const share = Number(used) / limit;
  return Number.isFinite(share) ? share : null;
}

/** A small counting lock: at most `size` holders at once. */
export class Semaphore {
  private waiting: (() => void)[] = [];
  private held = 0;
  constructor(private readonly size: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.held >= this.size) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.held++;
    try {
      return await work();
    } finally {
      this.held--;
      this.waiting.shift()?.();
    }
  }
}
