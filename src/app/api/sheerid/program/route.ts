import { NextRequest, NextResponse } from "next/server";
import { isValidHex24 } from "@/lib/sheerid-parser";
import {
  extractProgramThemeMeta,
  fetchSheerId,
  WhitelistError,
} from "@/lib/sheerid-proxy";
import type { ProgramProxyResponse } from "@/lib/sheerid-types";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "CDN-Cache-Control": "no-store",
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const programId = searchParams.get("programId")?.trim() ?? "";
  const fetchedAt = new Date().toISOString();

  if (!isValidHex24(programId)) {
    const body: ProgramProxyResponse = {
      ok: false,
      httpStatus: 400,
      fetchedAt,
      upstreamUrl: "",
      meta: null,
      errorMessage: "programId 格式无效，应为 24 位十六进制字符串。",
    };
    return NextResponse.json(body, { status: 400, headers: NO_CACHE_HEADERS });
  }

  const upstreamUrl = `https://services.sheerid.com/rest/v2/program/${encodeURIComponent(
    programId
  )}/theme`;

  try {
    const res = await fetchSheerId(upstreamUrl, { timeoutMs: 12000 });

    if (!res.ok) {
      const body: ProgramProxyResponse = {
        ok: false,
        httpStatus: res.status,
        fetchedAt,
        upstreamUrl: res.url,
        meta: null,
        errorMessage:
          res.status === 404
            ? "未找到该活动配置（HTTP 404），请确认 programId 是否有效。"
            : res.status === 429
            ? "SheerID 接口触发限流（HTTP 429），请稍后重试。"
            : `获取活动配置失败（HTTP ${res.status}）。`,
      };
      return NextResponse.json(body, { status: res.status, headers: NO_CACHE_HEADERS });
    }

    if (!res.json || typeof res.json !== "object") {
      const body: ProgramProxyResponse = {
        ok: false,
        httpStatus: 502,
        fetchedAt,
        upstreamUrl: res.url,
        meta: null,
        errorMessage: "SheerID 返回的活动主题配置不是有效 JSON。",
      };
      return NextResponse.json(body, { status: 502, headers: NO_CACHE_HEADERS });
    }

    const meta = extractProgramThemeMeta(programId, res.json as Record<string, unknown>);
    const body: ProgramProxyResponse = {
      ok: true,
      httpStatus: res.status,
      fetchedAt,
      upstreamUrl: res.url,
      meta,
    };
    return NextResponse.json(body, { status: 200, headers: NO_CACHE_HEADERS });
  } catch (error) {
    const isWhitelist = error instanceof WhitelistError;
    const status = isWhitelist ? 403 : 502;
    const body: ProgramProxyResponse = {
      ok: false,
      httpStatus: status,
      fetchedAt,
      upstreamUrl,
      meta: null,
      errorMessage:
        error instanceof Error ? error.message : "请求 SheerID 活动配置时发生网络错误。",
    };
    return NextResponse.json(body, { status, headers: NO_CACHE_HEADERS });
  }
}
