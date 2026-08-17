import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

type LockMetadata = {
  holder: string;
  pid: number;
  createdAt: string;
};

const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;
const WAIT_INTERVAL_MS = 250;
const LOCK_DIR = path.join(os.tmpdir(), "bead-count-native-manual-mutation.lock");
const METADATA_PATH = path.join(LOCK_DIR, "owner.json");

const sleep = (ms: number) => {
  const buffer = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(buffer), 0, 0, ms);
};

const isProcessAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const readMetadata = (): LockMetadata | null => {
  try {
    return JSON.parse(readFileSync(METADATA_PATH, "utf8")) as LockMetadata;
  } catch {
    return null;
  }
};

const removeStaleLock = () => {
  const metadata = readMetadata();
  if (metadata && isProcessAlive(metadata.pid)) {
    return false;
  }

  if (!metadata) {
    const ageMs = existsSync(LOCK_DIR) ? Date.now() - statSync(LOCK_DIR).mtimeMs : 0;
    if (ageMs < 30_000) {
      return false;
    }
  }

  try {
    rmSync(LOCK_DIR, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
};

export const acquireNativeManualMutationLock = (holder: string, timeoutMs = DEFAULT_TIMEOUT_MS) => {
  const startedAt = Date.now();

  while (true) {
    try {
      mkdirSync(LOCK_DIR);
      const metadata: LockMetadata = {
        holder,
        pid: process.pid,
        createdAt: new Date().toISOString(),
      };
      writeFileSync(METADATA_PATH, `${JSON.stringify(metadata, null, 2)}\n`);

      let released = false;
      const release = () => {
        if (released) {
          return;
        }
        released = true;

        const currentMetadata = readMetadata();
        if (!currentMetadata || currentMetadata.pid !== process.pid || currentMetadata.holder !== holder) {
          return;
        }

        rmSync(LOCK_DIR, { recursive: true, force: true });
      };

      process.once("exit", release);
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, () => {
          release();
          process.exit(signal === "SIGINT" ? 130 : 143);
        });
      }

      return release;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw error;
      }

      removeStaleLock();
      if (Date.now() - startedAt > timeoutMs) {
        const metadata = readMetadata();
        const ageMs = existsSync(LOCK_DIR) ? Date.now() - statSync(LOCK_DIR).mtimeMs : null;
        throw new Error(
          `Timed out waiting for native/manual mutation lock held by ${metadata?.holder ?? "unknown"} ` +
            `(pid=${metadata?.pid ?? "unknown"}, ageMs=${ageMs ?? "unknown"})`,
        );
      }

      sleep(WAIT_INTERVAL_MS);
    }
  }
};
