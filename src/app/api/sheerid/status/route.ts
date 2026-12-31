import { NextRequest, NextResponse } from "next/server";
import { isValidHex24 } from "@/lib/sheerid-parser";
import {
  extractProgramThemeMeta,
  fetchSheerId,
  WhitelistError,
} from "@/lib/sheerid-proxy";
import type {
  ProgramThemeMeta,
  StatusProxyResponse,
  VerificationRawResponse,
} from "@/lib/sheerid-types";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "CDN-Cache-Control": "no-store",
};

async function fetchProgramThemeSilent(programId: string): Promise<ProgramThemeMeta | null> {
  if (!isValidHex24(programId)) return null;
  try {
    const themeUrl = `https://services.sheerid.com/rest/v2/program/${encodeURIComponent(
      programId
    )}/theme`;
    const res = await fetchSheerId(themeUrl, { timeoutMs: 8000 });
    if (!res.ok || !res.json || typeof res.json !== "object") {
      return null;
    }
    return extractProgramThemeMeta(programId, res.json as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const verificationId = searchParams.get("verificationId")?.trim() ?? "";
  const rawProgramId = searchParams.get("programId")?.trim() ?? "";
  const skipTheme = searchParams.get("skipTheme") === "1";
  const initialProgramId = isValidHex24(rawProgramId) ? rawProgramId : null;
  const fetchedAt = new Date().toISOString();

  if (!isValidHex24(verificationId)) {
    const body: StatusProxyResponse = {
      ok: false,
      httpStatus: 400,
      verificationId,
      programId: initialProgramId,
      fetchedAt,
      upstreamUrl: "",
      data: null,
      theme: null,
      errorType: "INVALID_INPUT",
      errorMessage: "verificationId 格式无效，应为 24 位十六进制字符串。",
    };
    return NextResponse.json(body, { status: 400, headers: NO_CACHE_HEADERS });
  }

  const verificationUrl = `https://services.sheerid.com/rest/v2/verification/${encodeURIComponent(
    verificationId
  )}`;

  try {
    const [verificationRes, initialTheme] = await Promise.all([
      fetchSheerId(verificationUrl, { timeoutMs: 12000 }),
      !skipTheme && initialProgramId
        ? fetchProgramThemeSilent(initialProgramId)
        : Promise.resolve(null),
    ]);

    const rawData =
      verificationRes.json && typeof verificationRes.json === "object"
        ? (verificationRes.json as VerificationRawResponse)
        : null;

    // If programId wasn't provided in URL, see if SheerID returned one inside verification payload
    let resolvedProgramId = initialProgramId;
    let resolvedTheme = initialTheme;

    if (!resolvedProgramId && rawData) {
      const fromPayload =
        (typeof rawData.programId === "string" && isValidHex24(rawData.programId)
          ? rawData.programId
          : null) ??
        (typeof rawData.submissionUrl === "string"
          ? rawData.submissionUrl.match(/\/program\/([a-fA-F0-9]{24})/i)?.[1] ?? null
          : null);

      if (fromPayload) {
        resolvedProgramId = fromPayload;
        if (!skipTheme) {
          resolvedTheme = await fetchProgramThemeSilent(fromPayload);
        }
      }
    }

    if (verificationRes.status === 404) {
      const body: StatusProxyResponse = {
        ok: false,
        httpStatus: 404,
        verificationId,
        programId: resolvedProgramId,
        fetchedAt,
        upstreamUrl: verificationRes.url,
        data: rawData,
        theme: resolvedTheme,
        errorType: "NOT_FOUND",
        errorMessage:
          rawData?.systemErrorMessage ||
          "未找到该验证记录（404），验证链接可能已过期或 ID 无效。",
      };
      return NextResponse.json(body, { status: 404, headers: NO_CACHE_HEADERS });
    }

    if (verificationRes.status === 429) {
      const errorIds = Array.isArray(rawData?.errorIds)
        ? rawData.errorIds.map((e) => String(e))
        : [];
      const isPureRateLimitCode =
        errorIds.length > 0 &&
        errorIds.every((id) => id.toLowerCase() === "apiratelimitexceeded");
      const hasBusinessVerificationPayload = Boolean(
        rawData &&
          (rawData.currentStep || rawData.verificationId) &&
          errorIds.length > 0 &&
          !isPureRateLimitCode
      );

      if (hasBusinessVerificationPayload) {
        const body: StatusProxyResponse = {
          ok: true,
          httpStatus: 429,
          verificationId,
          programId: resolvedProgramId,
          fetchedAt,
          upstreamUrl: verificationRes.url,
          data: rawData,
          theme: resolvedTheme,
        };
        return NextResponse.json(body, { status: 200, headers: NO_CACHE_HEADERS });
      }

      const body: StatusProxyResponse = {
        ok: false,
        httpStatus: 429,
        verificationId,
        programId: resolvedProgramId,
        fetchedAt,
        upstreamUrl: verificationRes.url,
        data: rawData,
        theme: resolvedTheme,
        errorType: "RATE_LIMITED",
        errorMessage: "SheerID 接口触发限流（HTTP 429），请稍后再试。",
      };
      return NextResponse.json(body, { status: 429, headers: NO_CACHE_HEADERS });
    }

    if (!verificationRes.ok) {
      const body: StatusProxyResponse = {
        ok: false,
        httpStatus: verificationRes.status,
        verificationId,
        programId: resolvedProgramId,
        fetchedAt,
        upstreamUrl: verificationRes.url,
        data: rawData,
        theme: resolvedTheme,
        errorType: "UPSTREAM_ERROR",
        errorMessage:
          rawData?.systemErrorMessage ||
          `SheerID 上游返回异常状态码 HTTP ${verificationRes.status}`,
      };
      return NextResponse.json(body, { status: verificationRes.status, headers: NO_CACHE_HEADERS });
    }

    const body: StatusProxyResponse = {
      ok: true,
      httpStatus: verificationRes.status,
      verificationId,
      programId: resolvedProgramId,
      fetchedAt,
      upstreamUrl: verificationRes.url,
      data: rawData,
      theme: resolvedTheme,
    };
    return NextResponse.json(body, { status: 200, headers: NO_CACHE_HEADERS });
  } catch (error) {
    const isWhitelist = error instanceof WhitelistError;
    const isAbort = error instanceof Error && error.name === "AbortError";
    const status = isWhitelist ? 403 : 502;
    const body: StatusProxyResponse = {
      ok: false,
      httpStatus: status,
      verificationId,
      programId: initialProgramId,
      fetchedAt,
      upstreamUrl: verificationUrl,
      data: null,
      theme: null,
      errorType: "NETWORK_ERROR",
      errorMessage: isAbort
        ? "请求 SheerID 上游超时（12秒），请检查网络或稍后重试。"
        : error instanceof Error
        ? error.message
        : "代理请求 SheerID 接口失败",
    };
    return NextResponse.json(body, { status, headers: NO_CACHE_HEADERS });
  }
}
