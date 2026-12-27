import { readFileSync, readdirSync } from 'fs';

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
  const limit = memoryLimitBytes();
  if (!limit) return null;
  // cgroup v2, then v1: counts the browser's processes too (process.memoryUsage() only sees Node).
  const cgroup = read('/sys/fs/cgroup/memory.current') ?? read('/sys/fs/cgroup/memory/memory.usage_in_bytes');
  let used = cgroup ? Number(cgroup) : NaN;
  // Without a cgroup file, add up the memory of every process in the container.
  if (!Number.isFinite(used) || used <= 0) used = processesMemoryBytes();
  if (!used) return null;
  return used / limit;
}

/** The container's memory limit in bytes: cgroup, else MEMORY_LIMIT_MB, else 512 MB on Render. */
export function memoryLimitBytes(): number {
  const read = (path: string) => {
    try {
      return readFileSync(path, 'utf8').trim();
    } catch {
      return null;
    }
  };
  const raw = read('/sys/fs/cgroup/memory.max') ?? read('/sys/fs/cgroup/memory/memory.limit_in_bytes');
  const cgroup = raw && raw !== 'max' ? Number(raw) : 0;
  // v1 reports a huge number when there is no limit.
  if (cgroup > 0 && cgroup < 2 ** 50) return cgroup;
  const envMb = Number(process.env.MEMORY_LIMIT_MB) || (process.env.RENDER ? 512 : 0);
  return envMb * 1024 * 1024;
}

/** Resident memory of all processes we can see (Node plus the headless browser). */
function processesMemoryBytes(): number {
  let total = 0;
  try {
    for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue;
      try {
        const rssPages = Number(readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1]);
        if (Number.isFinite(rssPages)) total += rssPages * 4096;
      } catch {
        // The process ended while we looked.
      }
    }
  } catch {
    return 0;
  }
  return total;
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
