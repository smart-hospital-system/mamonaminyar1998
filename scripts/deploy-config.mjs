import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";


const DEMO_ACCOUNT_IDS = [
  "usr_admin", "usr_arash", "usr_evelyn", "usr_yusuf", "usr_laila",
  "usr_zahra", "usr_samir", "usr_nadia", "usr_reza",
];
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

 /**
  * Refuse a non-loopback bind while any published synthetic demo account remains active.
  * The database is opened read-only; this check never changes hospital records.
  */
export function assertSafeNetworkBinding(host, databasePath) {
  const normalizedHost = String(host ?? "").trim().toLowerCase();
  if (LOOPBACK_HOSTS.has(normalizedHost)) return;

  let db;
  try {
    db = new DatabaseSync(databasePath, { readOnly: true });
    const userTable = db.prepare(
      "SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name='hms_users'"
    ).get();
    if (!userTable) {
      throw new Error("LAN access refused: the hospital user table is not initialized. Start locally and review the accounts first.");
    }

    const placeholders = DEMO_ACCOUNT_IDS.map(() => "?").join(",");
    const activeDemo = db.prepare(
      `SELECT 1 AS active FROM hms_users WHERE id IN (${placeholders}) AND active = 1 LIMIT 1`
    ).get(...DEMO_ACCOUNT_IDS);
    if (activeDemo) {
      throw new Error("LAN access refused: published demo accounts are still active. Deactivate every demo account and create real staff accounts before enabling LAN access.");
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("LAN access refused:")) throw error;
    throw new Error("LAN access refused: the hospital account database could not be inspected safely. Use loopback and review the database first.");
  } finally {
    db?.close();
  }
}

export function deploymentConfig(root, env, version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error("Node 22.13 or newer is required for node:sqlite.");
  const port = env.PORT ?? "3000";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error("PORT must be between 1 and 65535.");
  if (env.SLOTLY_DB_PATH !== undefined && !env.SLOTLY_DB_PATH.trim()) throw new Error("SLOTLY_DB_PATH cannot be empty.");
  const host = env.AYBEK_HOST ?? "127.0.0.1";
  if (!host.trim()) throw new Error("AYBEK_HOST cannot be empty.");
  return { port, host, dbPath: path.resolve(root, env.SLOTLY_DB_PATH || "data/slotly.db") };
}

/** Timestamp check intentionally excludes databases, caches and runtime exports. */
export function needsBuild(root) {
  const marker = path.join(root, ".next", "BUILD_ID");
  if (!fs.existsSync(marker)) return true;
  const built = fs.statSync(marker).mtimeMs;
  const newer = (file) => {
    if (!fs.existsSync(file)) return false;
    const info = fs.statSync(file);
    if (info.isDirectory()) return info.mtimeMs > built || fs.readdirSync(file).some((name) => newer(path.join(file, name)));
    return info.mtimeMs > built;
  };
  return ["app", "components", "lib", "public", "frontend", "package.json", "package-lock.json", "next.config.ts", "postcss.config.mjs", "tsconfig.json", "middleware.ts", ".env", ".env.local", ".env.production", ".env.production.local"]
    .some((name) => newer(path.join(root, name)));
}
