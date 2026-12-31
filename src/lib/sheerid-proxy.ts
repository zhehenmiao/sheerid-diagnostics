import type { ProgramThemeMeta } from "./sheerid-types";

export const ALLOWED_SHEERID_HOSTS = new Set([
  "services.sheerid.com",
  "orgsearch.sheerid.net",
]);

export class WhitelistError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WhitelistError";
  }
}

/**
 * Strictly validates that a target URL uses HTTPS and points ONLY to
 * services.sheerid.com or orgsearch.sheerid.net without custom credentials/ports.
 */
export function assertAllowedSheerIdUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new WhitelistError("目标 URL 格式无效");
  }

  if (parsed.protocol !== "https:") {
    throw new WhitelistError("仅允许 HTTPS 协议访问 SheerID 接口");
  }

  if (parsed.username || parsed.password) {
    throw new WhitelistError("不允许在代理 URL 中携带认证凭据");
  }

  if (parsed.port && parsed.port !== "443") {
    throw new WhitelistError("仅允许标准 443 端口");
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_SHEERID_HOSTS.has(host)) {
    throw new WhitelistError(
      `域名不在白名单内：${host}（仅允许 services.sheerid.com 与 orgsearch.sheerid.net）`
    );
  }

  return parsed;
}

export interface SafeFetchResult {
  status: number;
  ok: boolean;
  url: string;
  text: string;
  json: unknown | null;
  headers: Headers;
}

/**
 * Performs a server-side fetch strictly constrained to the SheerID host whitelist.
 * Disables automatic redirects to prevent SSRF redirect bypasses; if a redirect
 * occurs, validates the Location target against the same whitelist (max 2 hops).
 */
export async function fetchSheerId(
  rawUrl: string,
  options?: { timeoutMs?: number; accept?: string }
): Promise<SafeFetchResult> {
  const timeoutMs = options?.timeoutMs ?? 12000;
  let currentUrl = assertAllowedSheerIdUrl(rawUrl);

  for (let hop = 0; hop <= 2; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          Accept: options?.accept ?? "application/json",
          "User-Agent": "SheerID-Diagnostics-Tool/1.0",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (location && hop < 2) {
          const next = new URL(location, currentUrl);
          currentUrl = assertAllowedSheerIdUrl(next.toString());
          continue;
        }
      }

      const text = await response.text();
      let json: unknown | null = null;
      if (text.trim().length > 0) {
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
      }

      return {
        status: response.status,
        ok: response.ok,
        url: currentUrl.toString(),
        text,
        json,
        headers: response.headers,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("代理重定向次数过多");
}

function findOrgSearchUrlInObject(obj: unknown, depth = 0): string | null {
  if (depth > 8 || obj == null) return null;
  if (typeof obj === "string") {
    const trimmed = obj.trim();
    if (
      trimmed.startsWith("https://orgsearch.sheerid.net/") ||
      trimmed.includes("orgsearch.sheerid.net/rest/organization/search")
    ) {
      try {
        return assertAllowedSheerIdUrl(trimmed).toString();
      } catch {
        return null;
      }
    }
    return null;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findOrgSearchUrlInObject(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof obj === "object") {
    const rec = obj as Record<string, unknown>;
    if (typeof rec.orgSearchUrl === "string") {
      try {
        return assertAllowedSheerIdUrl(rec.orgSearchUrl.trim()).toString();
      } catch {
        // continue scanning
      }
    }
    for (const value of Object.values(rec)) {
      const found = findOrgSearchUrlInObject(value, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function extractStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim());
  }
  if (typeof val === "string" && val.trim().length > 0) {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function parseOrgSearchUrlParams(orgSearchUrl: string) {
  const parsed = assertAllowedSheerIdUrl(orgSearchUrl);
  const accountId = parsed.searchParams.get("accountId");
  const tags = parsed.searchParams
    .getAll("tags")
    .flatMap((v) => v.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  const types = parsed.searchParams
    .getAll("type")
    .flatMap((v) => v.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  const countries = parsed.searchParams
    .getAll("country")
    .flatMap((v) => v.split(","))
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  return {
    accountId,
    tags: Array.from(new Set(tags)),
    types: Array.from(new Set(types)),
    countries: Array.from(new Set(countries)),
  };
}

export function extractProgramThemeMeta(
  programId: string,
  themeJson: Record<string, unknown>
): ProgramThemeMeta {
  const config =
    themeJson.config && typeof themeJson.config === "object"
      ? (themeJson.config as Record<string, unknown>)
      : {};
  const intl =
    themeJson.intl && typeof themeJson.intl === "object"
      ? (themeJson.intl as Record<string, unknown>)
      : {};

  const messages =
    intl.messages && typeof intl.messages === "object"
      ? (intl.messages as Record<string, unknown>)
      : {};

  const possibleNames = [
    config.programName,
    config.name,
    themeJson.programName,
    themeJson.name,
    messages["header.title"],
    messages["verify.title"],
    messages["collectStudentPersonalInfo.title"],
  ];

  const programName =
    possibleNames.find((v): v is string => typeof v === "string" && v.trim().length > 0)?.trim() ??
    null;

  const possibleBrands = [
    config.brandName,
    config.organizationName,
    themeJson.brandName,
    messages["brand.name"],
    messages["footer.brand"],
  ];

  const brandName =
    possibleBrands.find((v): v is string => typeof v === "string" && v.trim().length > 0)?.trim() ??
    null;

  const orgSearchUrl = findOrgSearchUrlInObject(themeJson);
  const orgSearchParams = orgSearchUrl ? parseOrgSearchUrlParams(orgSearchUrl) : null;

  const countryCandidates = new Set<string>([
    ...extractStringArray(config.countries).map((c) => c.toUpperCase()),
    ...extractStringArray(themeJson.countries).map((c) => c.toUpperCase()),
    ...(orgSearchParams?.countries ?? []),
  ]);

  const excludedOrgCount = Array.isArray(config.excludedOrganizationIds)
    ? config.excludedOrganizationIds.length
    : 0;

  return {
    programId,
    programName,
    brandName,
    countries: Array.from(countryCandidates).filter((c) => /^[A-Z]{2}$/.test(c)),
    orgSearchUrl,
    orgSearchParams,
    excludedOrgCount,
    features: {
      ssoEnabled: Boolean(themeJson.ssoEnabled),
      emailLoopEnabled: Boolean(themeJson.emailLoopEnabled),
      docUploadEnabled: Boolean(themeJson.docUploadEnabled),
      captchaEnabled: Boolean(themeJson.captchaEnabled),
      fingerprintEnabled: Boolean(
        themeJson.fingerprintEnabled ||
          themeJson.ipqsDeviceFingerprintEnabled ||
          themeJson.threatMetrixEnabled
      ),
    },
  };
}
