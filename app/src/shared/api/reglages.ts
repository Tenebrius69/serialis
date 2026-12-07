import { get, post, del } from "./client";
import type { SourceInfo, ApiKey, Settings, AuthStatus } from "./types";

export const apiReglages = {
  authStatus: () => get<AuthStatus>("/api/auth/status"),
  login: (password: string) => post("/api/auth/login", { password }),
  logout: () => post("/api/auth/logout"),
  logoutAll: () => post("/api/auth/logout-all"),
  setup: (password: string, code?: string) => post("/api/auth/setup", code ? { password, code } : { password }),
  changePassword: (current: string, next: string) => post("/api/auth/password", { current, next }),
  sources: () => get<SourceInfo[]>("/api/sources"),
  keys: () => get<ApiKey[]>("/api/keys"),
  saveKey: (service: string, api_key?: string, secret_key?: string) => post("/api/keys", { service, api_key, secret_key }),
  deleteKey: (service: string) => del(`/api/keys/${encodeURIComponent(service)}`),
  settings: () => get<Settings>("/api/settings"),
  saveSettings: (s: Settings) => post("/api/settings", s),
};
