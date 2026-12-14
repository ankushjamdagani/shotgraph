import { appendFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';

const LOG_FILE = /^server-(\d{4}-\d{2}-\d{2})\.log$/;
const RETENTION_DAYS = 7;

export function createServerLogStream({
  studioHome = process.env.STUDIO_HOME || path.join(homedir(), '.studio'),
  now = () => new Date(),
}: { studioHome?: string; now?: () => Date } = {}) {
  const dir = path.join(studioHome, 'logs');
  let writtenDate: string | undefined;
  return new Writable({
    write(chunk, _encoding, callback) {
      const date = now().toISOString().slice(0, 10);
      void (async () => {
        if (date !== writtenDate) await mkdir(dir, { recursive: true, mode: 0o700 });
        await appendFile(path.join(dir, `server-${date}.log`), chunk, { mode: 0o600 });
        if (date === writtenDate) return;
        const cutoff = new Date(Date.parse(date) - (RETENTION_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
        const entries = await readdir(dir, { withFileTypes: true });
        await Promise.all(entries.map(async entry => {
          const day = LOG_FILE.exec(entry.name)?.[1];
          if (entry.isFile() && day && day < cutoff) {
            await unlink(path.join(dir, entry.name)).catch(error => {
              if (error.code !== 'ENOENT') throw error;
            });
          }
        }));
        writtenDate = date;
      })().then(() => callback(), callback);
    },
  });
}
