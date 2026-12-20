export type Currency = "USD" | "CNY";

export function symbol(currency: Currency) {
  return currency === "CNY" ? "¥" : "$";
}

export function money(usd: number | null | undefined, currency: Currency, rate: number, digits = 2) {
  if (usd === null || usd === undefined || Number.isNaN(Number(usd))) return "—";
  const value = currency === "CNY" ? Number(usd) * rate : Number(usd);
  return symbol(currency) + new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(value)).replace(/^/, value < 0 ? "-" : "");
}

export function price(usdPerM: number | null | undefined, currency: Currency, rate: number) {
  if (usdPerM === null || usdPerM === undefined) return "—";
  const value = currency === "CNY" ? usdPerM * rate : usdPerM;
  const digits = value >= 10 ? 2 : value >= 1 ? 3 : 4;
  return symbol(currency) + new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(value);
}

export function number(value: number | null | undefined, digits = 0) {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}

export function tokens(value: number | null | undefined) {
  if (!value) return "0";
  if (value >= 1e9) return (value / 1e9).toFixed(2) + "B";
  if (value >= 1e6) return (value / 1e6).toFixed(2) + "M";
  if (value >= 1e3) return (value / 1e3).toFixed(1) + "K";
  return String(Math.round(value));
}

export function pct(value: number | null | undefined, digits = 1) {
  if (value === null || value === undefined) return "—";
  return (value * 100).toFixed(digits) + "%";
}

export function pctDiff(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  if (Math.abs(value) < 0.005) return "持平";
  return (value > 0 ? "低 " : "高 ") + Math.abs(value).toFixed(1) + "%";
}

export function dateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 19).replace("T", " ");
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
}

export function fullDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false,
  }).format(date);
}

export function shortDate(value: string | null | undefined) {
  return value ? String(value).slice(5, 10) : "—";
}

export function bytes(size: number | null | undefined) {
  if (!size) return "—";
  if (size >= 1048576) return (size / 1048576).toFixed(1) + " MB";
  if (size >= 1024) return (size / 1024).toFixed(1) + " KB";
  return size + " B";
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>) {
  const content = "\uFEFF" + rows.map((row) =>
    row.map((cell) => {
      const text = String(cell ?? "");
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(",")
  ).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const eventLabels: Record<string, string> = {
  PRICE: "价格", QUANT: "量化精度", CAP: "能力", STATUS: "状态", NEW: "新增", GONE: "下架",
  NEWMODEL: "新模型", GONEMODEL: "模型下架", MODEL: "模型切换", PRESET: "预设", JOB: "任务",
};

export function cleanError(error: any): string {
  const text = String(error?.message || error || "发生未知错误");
  return text.length > 700 ? text.slice(0, 700) + "…" : text;
}
