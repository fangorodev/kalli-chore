import { spawn } from "node:child_process";
import path from "node:path";

export interface CommandResult {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: NodeJS.ErrnoException;
}

export interface CommandOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export type CommandExecutor = (
  command: string,
  args: readonly string[],
  options?: CommandOptions,
) => Promise<CommandResult>;

/** Spawns a child process, captures its output, and honors timeout/abort. */
export const runCommand: CommandExecutor = (command, args, options = {}) => {
  if (options.signal?.aborted === true) {
    return Promise.resolve({
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
    });
  }

  return new Promise((resolve) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }

      options.signal?.removeEventListener("abort", onAbort);
    };

    const finish = (result: CommandResult): void => {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      resolve(result);
    };

    const onAbort = (): void => {
      child.kill("SIGKILL");
    };

    if (options.signal !== undefined) {
      options.signal.addEventListener("abort", onAbort, { once: true });
    }

    if (options.timeoutMs !== undefined) {
      timer = setTimeout(() => {
        child.kill("SIGKILL");
      }, options.timeoutMs);
    }

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({
        exitCode: null,
        signal: null,
        stdout,
        stderr,
        error,
      });
    });
    child.on("close", (code, signal) => {
      finish({
        exitCode: code,
        signal,
        stdout,
        stderr,
      });
    });
  });
};

export function isMissingExecutableError(
  error: NodeJS.ErrnoException | undefined,
): boolean {
  return error?.code === "ENOENT";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Returns the last non-empty stderr line, sanitized for cookie paths. */
export function summarizeProcessError(
  stderr: string,
  cookies?: string,
  fallback?: string,
): string | undefined {
  const sanitized = sanitizeCookiesPath(stderr, cookies);
  const lines = sanitized.replace(/\r\n/g, "\n").split("\n");

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim();

    if (line !== undefined && line !== "") {
      return line;
    }
  }

  if (fallback !== undefined && fallback.trim() !== "") {
    return fallback.trim();
  }

  return undefined;
}

/** Replaces any occurrence of the cookies path with a placeholder. */
export function sanitizeCookiesPath(
  text: string,
  cookies: string | undefined,
): string {
  if (text === "" || cookies === undefined || cookies === "") {
    return text;
  }

  const candidates = new Set<string>([cookies, path.resolve(cookies)]);

  let sanitized = text;

  for (const candidate of candidates) {
    if (candidate !== "") {
      sanitized = sanitized.replaceAll(candidate, "<cookies>");
    }
  }

  return sanitized;
}
