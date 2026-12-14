import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readFileSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, realpath, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

interface LockOwner {
  pid: number;
  startTime: string;
  port: number;
}

function hasCode(error: unknown, code: string) {
  return (error as NodeJS.ErrnoException).code === code;
}

function processStartTime(pid: number): string | undefined {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (hasCode(error, 'ESRCH')) return;
    if (!hasCode(error, 'EPERM')) throw error;
  }
  if (process.platform === 'linux') {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (fields[0] === 'Z' || fields[0] === 'X') return;
      return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() + ':' + fields[19];
    } catch (error) {
      if (hasCode(error, 'ENOENT')) return;
      throw error;
    }
  }
  try {
    return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' },
    }).trim() || undefined;
  } catch (error) {
    if ((error as { status?: number }).status === 1) return;
    throw error;
  }
}

function parseOwner(content: string): LockOwner | undefined {
  try {
    const owner: LockOwner = JSON.parse(content);
    if (Number.isSafeInteger(owner?.pid) && owner.pid > 0 &&
        typeof owner.startTime === 'string' && owner.startTime &&
        Number.isInteger(owner.port)) return owner;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
}

function liveOwner(content: string) {
  const owner = parseOwner(content);
  return owner && processStartTime(owner.pid) === owner.startTime ? owner : undefined;
}

/**
 * Serialize the short inspect/unlink/create transaction. A symlink publishes its owner
 * atomically. Reaping a dead guard uses a separate guard so competing reapers cannot
 * remove a successor's guard after inspecting the same stale one.
 */
async function withStartupGuard<T>(guard: string, owner: string, action: () => T): Promise<T> {
  for (;;) {
    try {
      symlinkSync(owner, guard);
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error;
      let existing: string;
      try {
        existing = readlinkSync(guard);
      } catch (readError) {
        if (hasCode(readError, 'ENOENT')) continue;
        throw readError;
      }
      if (liveOwner(existing)) {
        await delay(25);
      } else {
        await withStartupGuard(guard + '.reap', owner, () => {
          try {
            if (!liveOwner(readlinkSync(guard))) unlinkSync(guard);
          } catch (reapError) {
            if (!hasCode(reapError, 'ENOENT')) throw reapError;
          }
        });
      }
      continue;
    }
    try {
      return action();
    } finally {
      unlinkSync(guard);
    }
  }
}

export async function acquireServerLock(
  port: number,
  studioHome = process.env.STUDIO_HOME || path.join(homedir(), '.studio'),
): Promise<() => void> {
  await mkdir(studioHome, { recursive: true });
  const home = await realpath(studioHome);
  const lockPath = path.join(home, 'server.lock');
  const startTime = processStartTime(process.pid);
  if (!startTime) throw new Error('Could not determine the Studio server process start time');
  const owner = JSON.stringify({ pid: process.pid, startTime, port } satisfies LockOwner);

  await withStartupGuard(lockPath + '.guard', owner, () => {
    try {
      const current = liveOwner(readFileSync(lockPath, 'utf8'));
      if (current) {
        throw new Error(`A Studio server already holds ${lockPath} (PID ${current.pid}, port ${current.port})`);
      }
      unlinkSync(lockPath);
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) throw error;
    }
    const file = openSync(lockPath, 'wx', 0o600);
    try {
      writeFileSync(file, owner);
    } catch (error) {
      unlinkSync(lockPath);
      throw error;
    } finally {
      closeSync(file);
    }
  });

  let released = false;
  const int = () => process.exit(130);
  const term = () => process.exit(143);
  const hup = () => process.exit(129);
  const release = () => {
    if (released) return;
    released = true;
    process.off('exit', release);
    process.off('SIGINT', int);
    process.off('SIGTERM', term);
    process.off('SIGHUP', hup);
    try {
      unlinkSync(lockPath);
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) throw error;
    }
  };
  process.once('exit', release);
  process.once('SIGINT', int);
  process.once('SIGTERM', term);
  process.once('SIGHUP', hup);
  try {
    for (const entry of await readdir(home, { withFileTypes: true })) {
      if (entry.isFile() && /^projects-index\.json\..+\.tmp$/.test(entry.name)) {
        await unlink(path.join(home, entry.name));
      }
    }
  } catch (error) {
    release();
    throw error;
  }
  return release;
}
