import type { Currency } from "./format";

export type PageKey = "overview" | "usage" | "prices" | "routing" | "events" | "keys" | "rules" | "settings";
export type Theme = "light" | "dark" | "system";

export interface AppContext {
  status: any;
  keys: any[];
  currency: Currency;
  rate: number;
  scope: string;
  setScope: (scope: string) => void;
  tick: number;
  dark: boolean;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  navigate: (page: PageKey) => void;
  notify: (type: "success" | "error" | "info", text: string) => void;
  reloadStatus: () => Promise<any>;
  refreshKeys: () => Promise<any[]>;
  bump: () => void;
  runTask: (kind: string, options?: { expected_version?: number }) => Promise<any>;
  setCurrency: (currency: Currency) => void;
  jobActive: boolean;
}
