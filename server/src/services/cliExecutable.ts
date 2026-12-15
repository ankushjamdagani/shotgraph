import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';

/** Returns true if `command` is an executable file (absolute path or found on `PATH`). */
export async function commandExists(command: string, envPath = process.env.PATH ?? ''): Promise<boolean> {
  if (!command) return false;
  if (isAbsolute(command)) {
    return access(command, constants.X_OK).then(() => true, () => false);
  }
  const dirs = envPath.split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, command);
    if (await access(candidate, constants.X_OK).then(() => true, () => false)) {
      return true;
    }
  }
  return false;
}
