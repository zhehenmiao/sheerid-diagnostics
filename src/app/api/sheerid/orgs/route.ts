import { NextRequest, NextResponse } from "next/server";
import { isValidHex24 } from "@/lib/sheerid-parser";
import {
  assertAllowedSheerIdUrl,
  extractProgramThemeMeta,
  fetchSheerId,
  WhitelistError,
} from "@/lib/sheerid-proxy";
import type { OrgsProxyResponse, SheerIdOrganization } from "@/lib/sheerid-types";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "CDN-Cache-Control": "no-store",
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const name = searchParams.get("name")?.trim() ?? "";
  const countryOverride = searchParams.get("country")?.trim().toUpperCase() ?? "";
  const typeParam = searchParams.get("type")?.trim() ?? "";
  const rawOrgSearchUrl = searchParams.get("orgSearchUrl")?.trim() ?? "";
  const rawProgramId = searchParams.get("programId")?.trim() ?? "";
  const fetchedAt = new Date().toISOString();

  const isProgramMode = Boolean(rawOrgSearchUrl || rawProgramId);
  const mode: "global" | "program" = isProgramMode ? "program" : "global";

  try {
    let targetUrl: URL;

    if (rawOrgSearchUrl) {
      // Strictly validate orgSearchUrl against whitelist (must be orgsearch.sheerid.net)
      targetUrl = assertAllowedSheerIdUrl(rawOrgSearchUrl);
      if (targetUrl.hostname.toLowerCase() !== "orgsearch.sheerid.net") {
        throw new WhitelistError("orgSearchUrl 必须指向 orgsearch.sheerid.net");
      }
      targetUrl.searchParams.set("name", name);
      if (countryOverride && /^[A-Z]{2}$/.test(countryOverride)) {
        targetUrl.searchParams.set("country", countryOverride);
      }
    } else if (rawProgramId) {
      if (!isValidHex24(rawProgramId)) {
        const body: OrgsProxyResponse = {
          ok: false,
          httpStatus: 400,
          fetchedAt,
          upstreamUrl: "",
          mode,
          organizations: [],
          appliedParams: { name, country: [], type: [], tags: [], accountId: null },
          errorType: "INVALID_INPUT",
          errorMessage: "programId 格式无效，应为 24 位十六进制字符串。",
        };
        return NextResponse.json(body, { status: 400, headers: NO_CACHE_HEADERS });
      }

      const themeUrl = `https://services.sheerid.com/rest/v2/program/${encodeURIComponent(
        rawProgramId
      )}/theme`;
      const themeRes = await fetchSheerId(themeUrl, { timeoutMs: 10000 });
      if (!themeRes.ok || !themeRes.json || typeof themeRes.json !== "object") {
        const body: OrgsProxyResponse = {
          ok: false,
          httpStatus: themeRes.status,
          fetchedAt,
          upstreamUrl: themeRes.url,
          mode,
          organizations: [],
          appliedParams: { name, country: [], type: [], tags: [], accountId: null },
          errorType: themeRes.status === 429 ? "RATE_LIMITED" : "UPSTREAM_ERROR",
          errorMessage:
            themeRes.status === 404
              ? "未找到该活动配置，无法解析专属 orgSearchUrl。"
              : `解析活动配置失败（HTTP ${themeRes.status}）。`,
        };
        return NextResponse.json(body, { status: themeRes.status, headers: NO_CACHE_HEADERS });
      }

      const meta = extractProgramThemeMeta(
        rawProgramId,
        themeRes.json as Record<string, unknown>
      );

      if (meta.orgSearchUrl) {
        targetUrl = assertAllowedSheerIdUrl(meta.orgSearchUrl);
        targetUrl.searchParams.set("name", name);
        if (countryOverride && /^[A-Z]{2}$/.test(countryOverride)) {
          targetUrl.searchParams.set("country", countryOverride);
        }
      } else {
        // Fallback: construct orgsearch URL using countries from program theme
        targetUrl = new URL("https://orgsearch.sheerid.net/rest/organization/search");
        targetUrl.searchParams.set("name", name);
        if (countryOverride && /^[A-Z]{2}$/.test(countryOverride)) {
          targetUrl.searchParams.set("country", countryOverride);
        } else if (meta.countries.length > 0) {
          targetUrl.searchParams.set("country", meta.countries.join(","));
        }
        targetUrl.searchParams.set("type", typeParam || "UNIVERSITY,POST_SECONDARY");
      }
    } else {
      // Mode A: Global SheerID organization directory
      targetUrl = new URL("https://orgsearch.sheerid.net/rest/organization/search");
      targetUrl.searchParams.set("name", name);
      if (countryOverride && /^[A-Z]{2}(,[A-Z]{2})*$/.test(countryOverride)) {
        targetUrl.searchParams.set("country", countryOverride);
      }
      if (typeParam) {
        // SheerID orgsearch accepts comma-separated types (e.g. UNIVERSITY,POST_SECONDARY)
        const cleanTypes = typeParam
          .split(",")
          .map((t) => t.trim().toUpperCase())
          .filter((t) => /^[A-Z0-9_]+$/.test(t));
        if (cleanTypes.length > 0) {
          targetUrl.searchParams.set("type", cleanTypes.join(","));
        }
      }
    }

    // Re-assert whitelist right before dispatch
    const safeUrl = assertAllowedSheerIdUrl(targetUrl.toString());
    if (safeUrl.hostname.toLowerCase() !== "orgsearch.sheerid.net") {
      throw new WhitelistError("查校接口仅允许代理至 orgsearch.sheerid.net");
    }

    const appliedParams = {
      name: safeUrl.searchParams.get("name") ?? "",
      country: safeUrl.searchParams
        .getAll("country")
        .flatMap((v) => v.split(","))
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
      type: safeUrl.searchParams
        .getAll("type")
        .flatMap((v) => v.split(","))
        .map((s) => s.trim())
        .filter(Boolean),
      tags: safeUrl.searchParams
        .getAll("tags")
        .flatMap((v) => v.split(","))
        .map((s) => s.trim())
        .filter(Boolean),
      accountId: safeUrl.searchParams.get("accountId"),
    };

    const upstreamRes = await fetchSheerId(safeUrl.toString(), { timeoutMs: 12000 });

    if (upstreamRes.status === 429) {
      const body: OrgsProxyResponse = {
        ok: false,
        httpStatus: 429,
        fetchedAt,
        upstreamUrl: upstreamRes.url,
        mode,
        organizations: [],
        appliedParams,
        errorType: "RATE_LIMITED",
        errorMessage: "SheerID 学校搜索接口限流（HTTP 429），请稍后重试。",
      };
      return NextResponse.json(body, { status: 429, headers: NO_CACHE_HEADERS });
    }

    if (!upstreamRes.ok) {
      const body: OrgsProxyResponse = {
        ok: false,
        httpStatus: upstreamRes.status,
        fetchedAt,
        upstreamUrl: upstreamRes.url,
        mode,
        organizations: [],
        appliedParams,
        errorType: "UPSTREAM_ERROR",
        errorMessage: `SheerID 查校接口返回异常状态码 HTTP ${upstreamRes.status}`,
      };
      return NextResponse.json(body, { status: upstreamRes.status, headers: NO_CACHE_HEADERS });
    }

    const organizations: SheerIdOrganization[] = Array.isArray(upstreamRes.json)
      ? (upstreamRes.json as SheerIdOrganization[])
      : [];

    const body: OrgsProxyResponse = {
      ok: true,
      httpStatus: upstreamRes.status,
      fetchedAt,
      upstreamUrl: upstreamRes.url,
      mode,
      organizations,
      appliedParams,
    };
    return NextResponse.json(body, { status: 200, headers: NO_CACHE_HEADERS });
  } catch (error) {
    const isWhitelist = error instanceof WhitelistError;
    const isAbort = error instanceof Error && error.name === "AbortError";
    const status = isWhitelist ? 403 : 502;
    const body: OrgsProxyResponse = {
      ok: false,
      httpStatus: status,
      fetchedAt,
      upstreamUrl: "",
      mode,
      organizations: [],
      appliedParams: { name, country: [], type: [], tags: [], accountId: null },
      errorType: isWhitelist ? "WHITELIST_BLOCKED" : "NETWORK_ERROR",
      errorMessage: isAbort
        ? "查校请求超时（12秒），请稍后重试。"
        : error instanceof Error
        ? error.message
        : "代理请求 SheerID 查校接口失败。",
    };
    return NextResponse.json(body, { status, headers: NO_CACHE_HEADERS });
  }
}
