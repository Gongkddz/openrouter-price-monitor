// dsh-or-console host entry: exposes OR Console's optimizer and provider-limit
// setting as a native DSH page through a same-origin, admitted HTTP bridge.
import { createBridgeRoutes } from "./bridge.js";
import {
  credentialStatus,
  openDesktop,
  readConfig,
  runOptimizer,
  runtimeInfo,
  saveMaxProviders,
  storeManagementKey,
  summarizeConfig,
} from "./backend.js";

export const name = "dsh-or-console";

let credentialCache = { key: "", value: null };
let lastRun = null;

async function buildState({ refreshCredential = false } = {}) {
  const runtime = runtimeInfo();
  let config = null;
  let configError = "";
  try {
    config = summarizeConfig(readConfig(runtime.homeDir));
  } catch (error) {
    configError = String(error?.message || error);
  }
  let credential;
  const cacheKey = `${runtime.homeDir}|${runtime.exePath}`;
  if (!refreshCredential && credentialCache.key === cacheKey && credentialCache.value) {
    credential = credentialCache.value;
  } else {
    credential = await credentialStatus(runtime);
    credentialCache = { key: cacheKey, value: credential };
  }
  return {
    runtime: {
      platform: runtime.platform,
      windows: runtime.windows,
      homeDir: runtime.homeDir,
      homeError: runtime.homeError,
      exeFound: runtime.exeFound,
      bundled: runtime.bundled,
      releaseUrl: runtime.releaseUrl,
    },
    config,
    configError,
    credential,
    lastRun,
  };
}

function failure(error, extra = {}) {
  return { ok: false, error: String(error?.message || error), ...extra };
}

export function apply(ctx) {
  const logger = ctx.logger ?? { warn() {} };

  const handlers = {
    async state() {
      return { ok: true, state: await buildState() };
    },
    async config(body) {
      const runtime = runtimeInfo();
      if (!runtime.exeFound && runtime.homeError) throw new Error(runtime.homeError);
      saveMaxProviders(runtime.homeDir, body.max_providers);
      lastRun = null;
      return { ok: true, state: await buildState() };
    },
    async simulate() {
      const runtime = runtimeInfo();
      const result = await runOptimizer(runtime, { apply: false });
      if (!result.ok) {
        return failure(result.error || "试算失败。", { state: await buildState({ refreshCredential: true }) });
      }
      lastRun = result;
      return { ok: true, run: result, state: await buildState() };
    },
    async apply(body) {
      const runtime = runtimeInfo();
      if (!lastRun || lastRun.applied || lastRun.same) {
        return failure("请先完成一次只读试算；只有存在待写回变化时才能更新预设。", {
          state: await buildState(),
        });
      }
      if (body.expected_version !== undefined && body.expected_version !== null
          && Number(body.expected_version) !== Number(lastRun.preset_version)) {
        return failure("试算基线版本与当前确认版本不一致，请重新试算后再更新。", {
          state: await buildState(),
        });
      }
      const result = await runOptimizer(runtime, {
        apply: true,
        expectedVersion: lastRun.preset_version,
        expectedModel: lastRun.target_model || "",
      });
      if (!result.ok) {
        return failure(result.error || "更新预设失败。", { state: await buildState({ refreshCredential: true }) });
      }
      lastRun = result;
      return { ok: true, run: result, state: await buildState() };
    },
    async key(body) {
      const runtime = runtimeInfo();
      const result = await storeManagementKey(runtime, body.key);
      if (!result.ok) return failure(result.error || "保存管理 Key 失败。");
      credentialCache = { key: "", value: null };
      lastRun = null;
      return { ok: true, state: await buildState({ refreshCredential: true }) };
    },
    async openDesktop() {
      const runtime = runtimeInfo();
      try {
        return { ok: true, ...openDesktop(runtime) };
      } catch (error) {
        return failure(error);
      }
    },
  };

  ctx.inject(["webServer", "connection"], (sctx) => {
    let connectionContext = sctx;
    if (typeof sctx.inject === "function") {
      sctx.inject(["connection.authentication"], (actx) => {
        connectionContext = actx;
        actx.effect(
          () => () => {
            if (connectionContext === actx) connectionContext = sctx;
          },
          "dsh-or-console: bridge auth context",
        );
      });
    }
    sctx.effect(() => {
      const routes = createBridgeRoutes({
        handlers,
        logger,
        getConnection: () => {
          try {
            return connectionContext.get("connection");
          } catch {
            return undefined;
          }
        },
      });
      for (const route of routes) {
        sctx.effect(() => sctx.get("webServer").register(route), `dsh-or-console: ${route.path}`);
      }
    }, "dsh-or-console: HTTP bridge");
  });
}

export default { name, apply };
