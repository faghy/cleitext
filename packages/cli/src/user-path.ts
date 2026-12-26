import { realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * The folder the command was typed in, as the shell sees it. Node's
 * `process.cwd()` is the real folder: in `/var/www/site/cleitext`, a link
 * to `releases/0.147.1`, it is `/var/www/site/releases/0.147.1`, so
 * `../backups/x.tar.gz` would point into `releases/`. The shell's `PWD`
 * keeps the link, and is used when it is the same folder.
 */
export function shellCwd(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
  real: (p: string) => string = realpathSync,
): string {
  const pwd = env.PWD;
  if (!pwd || !path.isAbsolute(pwd) || pwd === cwd) return cwd;
  try {
    return real(pwd) === real(cwd) ? path.normalize(pwd) : cwd;
  } catch {
    return cwd;
  }
}

/** A file or folder given on the command line, as an absolute path (as the shell would read it). */
export function userPath(file: string, base: string = shellCwd()): string {
  return path.resolve(base, file);
}

/** `userPath` for optional values: none stays none. */
export function userPathOf(file: string | undefined): string | undefined {
  return file === undefined || file === '' ? file : userPath(file);
}
