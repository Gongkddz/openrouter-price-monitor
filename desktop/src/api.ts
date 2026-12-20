declare global {
  interface Window {
    __CONSOLE_TOKEN__?: string;
    __CONSOLE_BOOT__?: { version: string; repo: string };
  }
}

function token() {
  return window.__CONSOLE_TOKEN__ || "";
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set("X-Console-Token", token());
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new Error("无法连接本地服务，请重新打开应用。");
  }
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(payload?.detail || `请求失败（${response.status}）`);
  }
  return payload as T;
}

export const get = <T = any>(path: string) => api<T>(path);
export const post = <T = any>(path: string, body?: any) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const patch = <T = any>(path: string, body: any) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const put = <T = any>(path: string, body: any) =>
  api<T>(path, { method: "PUT", body: JSON.stringify(body) });
export const del = <T = any>(path: string) => api<T>(path, { method: "DELETE" });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runJob(
  kind: string,
  options: { expected_version?: number; onProgress?: (job: any) => void } = {},
): Promise<any> {
  const started = await post("/api/jobs", { kind, expected_version: options.expected_version });
  for (let i = 0; i < 3600; i += 1) {
    const job = await get(`/api/jobs/${started.id}`);
    options.onProgress?.(job);
    if (job.status === "succeeded") return job;
    if (job.status === "failed") throw new Error(job.error || job.message || "任务失败");
    await sleep(i < 10 ? 250 : 650);
  }
  throw new Error("任务等待超时，请稍后刷新查看结果。");
}

export async function openUrl(url: string) {
  return post("/api/system/open-url", { url });
}
