// Host-side bridge to the bundled OR Console runtime. No Harness client
// packages are imported here; only Node built-ins are used.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(HERE, "..");
export const RELEASE_URL = "https://github.com/Gongkddz/openrouter-price-monitor/releases";
export const MAX_PROVIDERS_LIMIT = 500;
export const DEFAULT_MAX_PROVIDERS = 5;
const IS_WINDOWS = process.platform === "win32";

function expand(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (text === "~" || text.startsWith("~/") || text.startsWith("~\\")) {
    return path.resolve(os.homedir(), text.replace(/^~[\\/]?/, ""));
  }
  return path.resolve(text);
}

function isFile(candidate) {
  try {
    return Boolean(candidate) && fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function hasConfig(dir) {
  return Boolean(dir) && isFile(path.join(dir, "config.json"));
}

export function fallbackHome(env = process.env) {
  const base = env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share");
  return path.join(base, "or-console-dsh");
}

/** Decide which OR Console data directory this plugin should use. */
export function resolveHome(env = process.env) {
  const override = expand(env.OR_CONSOLE_HOME);
  if (override) return override;
  const candidates = [
    PACKAGE_ROOT, // linked checkout: the repository root owns the real config.json
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "OR-Console"),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs", "OR-Console"),
    env.USERPROFILE && path.join(env.USERPROFILE, "OR-Console"),
    fallbackHome(env),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (hasConfig(candidate)) return path.resolve(candidate);
  }
  return path.resolve(fallbackHome(env));
}

export function ensureHome(env = process.env) {
  const home = resolveHome(env);
  fs.mkdirSync(home, { recursive: true });
  const target = path.join(home, "config.json");
  if (!isFile(target)) {
    const source = [path.join(PACKAGE_ROOT, "config.example.json"), path.join(PACKAGE_ROOT, "config.json")].find(isFile);
    if (!source) throw new Error("找不到 OR Console 配置模板 config.example.json。");
    fs.copyFileSync(source, target);
  }
  return home;
}

export function resolveExecutable(home, env = process.env) {
  const names = IS_WINDOWS ? ["OR-Console.exe"] : ["OR-Console"];
  const candidates = [
    expand(env.OR_CONSOLE_EXE),
    ...names.map((name) => path.join(home, name)),
    ...names.map((name) => path.join(home, "OR-Console", name)),
    ...names.map((name) => path.join(PACKAGE_ROOT, "runtime", "OR-Console", name)),
    ...names.map((name) => path.join(PACKAGE_ROOT, "dist", "OR-Console", name)),
    env.LOCALAPPDATA && names.map((name) => path.join(env.LOCALAPPDATA, "OR-Console", name)),
    env.LOCALAPPDATA && names.map((name) => path.join(env.LOCALAPPDATA, "Programs", "OR-Console", name)),
    env.USERPROFILE && names.map((name) => path.join(env.USERPROFILE, "OR-Console", name)),
  ].flat().filter(Boolean);
  for (const candidate of candidates) {
    if (isFile(candidate)) return path.resolve(candidate);
  }
  return "";
}

export function runtimeInfo(env = process.env) {
  let homeDir = "";
  let homeError = "";
  try {
    homeDir = ensureHome(env);
  } catch (error) {
    homeError = String(error?.message || error);
    homeDir = resolveHome(env);
  }
  const exePath = homeDir ? resolveExecutable(homeDir, env) : "";
  const relative = exePath && exePath.startsWith(PACKAGE_ROOT + path.sep);
  return {
    platform: process.platform,
    windows: IS_WINDOWS,
    homeDir,
    homeError,
    exePath,
    exeFound: Boolean(exePath),
    bundled: Boolean(relative),
    releaseUrl: RELEASE_URL,
    packageRoot: PACKAGE_ROOT,
  };
}

export function readConfig(homeDir) {
  const target = path.join(homeDir, "config.json");
  const text = fs.readFileSync(target, "utf8").replace(/^\uFEFF/, "");
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("config.json 的顶层必须是对象。");
  return value;
}

export function normalizeMaxProviders(value) {
  if (typeof value === "boolean" || value === null || value === undefined) return DEFAULT_MAX_PROVIDERS;
  if (typeof value === "string" && value.trim() === "") return DEFAULT_MAX_PROVIDERS;
  const number = Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(number) || number < 0) return DEFAULT_MAX_PROVIDERS;
  return number;
}

function numberOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function summarizeConfig(cfg) {
  const p = cfg.policy && typeof cfg.policy === "object" ? cfg.policy : {};
  return {
    model: String(cfg.model || ""),
    familyPrefix: String(cfg.familyPrefix || ""),
    officialTag: String(cfg.officialTag || ""),
    presetSlug: String(cfg.preset?.slug || ""),
    policy: {
      days: numberOr(p.days, 7),
      max_providers: normalizeMaxProviders(p.max_providers),
      min_improvement: numberOr(p.min_improvement, 0.1),
      max_writes_per_day: numberOr(p.max_writes_per_day, 2),
      min_write_interval_hours: numberOr(p.min_write_interval_hours, 6),
    },
  };
}

/** Validate and atomically persist only the provider-count policy field. */
export function saveMaxProviders(homeDir, value) {
  if (typeof value === "boolean" || value === null || value === undefined
      || (typeof value === "string" && value.trim() === "")) {
    throw new Error(`保留供应商数量必须是 0–${MAX_PROVIDERS_LIMIT} 的整数（0 表示不限制）。`);
  }
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > MAX_PROVIDERS_LIMIT) {
    throw new Error(`保留供应商数量必须是 0–${MAX_PROVIDERS_LIMIT} 的整数（0 表示不限制）。`);
  }
  const cfg = readConfig(homeDir);
  if (!cfg.policy || typeof cfg.policy !== "object" || Array.isArray(cfg.policy)) cfg.policy = {};
  cfg.policy.max_providers = number;
  const target = path.join(homeDir, "config.json");
  try {
    const backupDir = path.join(homeDir, "state");
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(target, path.join(backupDir, `config-backup-${stamp}.json`));
  } catch {
    // A backup failure must not prevent saving the validated local setting.
  }
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, target);
  return summarizeConfig(cfg);
}

function runProcess(exe, args, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120_000;
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };
    let child;
    try {
      child = spawn(exe, args, {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      finish({ code: null, stdout: "", stderr: String(error?.message || error), timedOut: false, spawnError: true });
      return;
    }
    child.stdout?.on("data", (chunk) => {
      if (stdout.length < 65_536) stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk) => {
      if (stderr.length < 65_536) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish({ code: null, stdout, stderr: String(error?.message || error), timedOut: false, spawnError: true });
    });
    child.on("close", (code) => {
      finish({ code, stdout, stderr, timedOut: false, spawnError: false });
    });
    timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish({ code: null, stdout, stderr, timedOut: true, spawnError: false });
    }, timeoutMs);
  });
}

function cleanError(text, fallback) {
  const value = String(text || "").trim();
  if (!value) return fallback;
  return value.length > 1600 ? value.slice(-1600) : value;
}

/**
 * Run `OR-Console.exe --cli ... --json-out <tmp>` and parse the single JSON
 * result. The executable is windowed, so stdout is never used as the protocol.
 */
export async function runCli(runtime, args, options = {}) {
  if (!runtime?.exeFound) {
    return {
      ok: false,
      code: "runtime-missing",
      error: "未找到 OR Console 运行时。请安装 OR Console 便携版，或在插件包中保留 runtime/OR-Console。",
    };
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-or-console-"));
  const outPath = path.join(tmpDir, "result.json");
  try {
    const env = { ...process.env, OR_CONSOLE_HOME: runtime.homeDir };
    const result = await runProcess(runtime.exePath, ["--cli", ...args, "--json-out", outPath], {
      cwd: runtime.homeDir,
      env,
      timeoutMs: options.timeoutMs ?? 120_000,
    });
    let payload = null;
    if (isFile(outPath)) {
      try {
        const text = fs.readFileSync(outPath, "utf8").replace(/^\uFEFF/, "");
        if (text.trim()) payload = JSON.parse(text);
      } catch {}
    }
    if (!payload) {
      const detail = result.timedOut
        ? "OR Console 后端运行超时。"
        : cleanError(result.stderr || result.stdout, "OR Console 后端没有返回结构化结果。");
      return { ok: false, code: result.timedOut ? "timeout" : "no-result", error: detail };
    }
    if (result.code !== 0 && payload.ok !== false) {
      payload = { ...payload, ok: false, error: cleanError(result.stderr, "OR Console 后端运行失败。") };
    }
    return payload;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

export async function credentialStatus(runtime, options = {}) {
  if (!runtime?.exeFound) return { configured: false, masked: "", error: "OR Console 运行时不可用。" };
  const result = await runCli(runtime, ["status"], { timeoutMs: 25_000, ...options });
  if (result.ok && result.credential) return { ...result.credential, backendVersion: result.version || "" };
  return { configured: false, masked: "", error: result.error || "无法读取凭据状态。" };
}

export async function runOptimizer(runtime, { apply = false, expectedVersion = null, expectedModel = "", timeoutMs = 180_000 } = {}) {
  const args = ["optimize"];
  if (apply) args.push("--apply");
  if (apply && expectedVersion !== null && expectedVersion !== undefined) {
    args.push("--expect-version", String(expectedVersion));
  }
  if (apply && expectedModel) args.push("--expect-model", String(expectedModel));
  return runCli(runtime, args, { timeoutMs });
}

export async function storeManagementKey(runtime, key) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-or-console-key-"));
  const keyPath = path.join(tmpDir, "management-key.txt");
  try {
    fs.writeFileSync(keyPath, String(key || ""), { encoding: "utf8", mode: 0o600 });
    return await runCli(runtime, ["set-key", "--key-file", keyPath], { timeoutMs: 60_000 });
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

export function openDesktop(runtime) {
  if (!runtime?.exeFound) throw new Error("未找到 OR Console 运行时，无法打开桌面版。");
  const child = spawn(runtime.exePath, [], {
    cwd: runtime.homeDir,
    env: { ...process.env, OR_CONSOLE_HOME: runtime.homeDir },
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();
  return { ok: true };
}
