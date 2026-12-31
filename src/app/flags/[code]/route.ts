import { NextRequest, NextResponse } from "next/server";
import * as flagSvgs from "country-flag-icons/string/3x2";

const FLAG_MAP = flagSvgs as unknown as Record<string, string>;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const normalized = code.replace(/\.svg$/i, "").trim().toUpperCase();

  if (!/^[A-Z]{2}$/.test(normalized)) {
    return new NextResponse("Invalid country code", { status: 400 });
  }

  const svg = FLAG_MAP[normalized];
  if (!svg) {
    return new NextResponse("Flag not found", { status: 404 });
  }

  return new NextResponse(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
