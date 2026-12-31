import type { ExtractedSheerIdInput } from "./sheerid-types";

const HEX24_EXACT = /^[a-fA-F0-9]{24}$/;
const VERIFY_PATH_RE = /\/verify\/([a-fA-F0-9]{24})(?:\/|\?|$|#)/i;
const PROGRAM_PATH_RE = /\/program\/([a-fA-F0-9]{24})(?:\/|\?|$|#)/i;
const VERIFICATION_PATH_RE = /\/verification\/([a-fA-F0-9]{24})(?:\/|\?|$|#)/i;

function extractFromUrlObject(
  urlObj: URL,
  depth = 0
): { verificationId: string | null; programId: string | null; orgSearchUrl: string | null } {
  if (depth > 3) {
    return { verificationId: null, programId: null, orgSearchUrl: null };
  }

  let verificationId: string | null = null;
  let programId: string | null = null;
  let orgSearchUrl: string | null = null;

  if (
    urlObj.hostname.toLowerCase() === "orgsearch.sheerid.net" &&
    urlObj.pathname.includes("/organization/search")
  ) {
    orgSearchUrl = urlObj.toString();
  }

  // Check path patterns
  const verifyMatch = urlObj.pathname.match(VERIFY_PATH_RE);
  if (verifyMatch) programId = verifyMatch[1];

  const programMatch = urlObj.pathname.match(PROGRAM_PATH_RE);
  if (programMatch && !programId) programId = programMatch[1];

  const verificationMatch = urlObj.pathname.match(VERIFICATION_PATH_RE);
  if (verificationMatch) verificationId = verificationMatch[1];

  // Check query params (case-insensitive)
  for (const [key, value] of urlObj.searchParams.entries()) {
    const lowerKey = key.toLowerCase();
    const trimmedVal = value.trim();

    if (
      (lowerKey === "verificationid" || lowerKey === "verification_id" || lowerKey === "vid") &&
      HEX24_EXACT.test(trimmedVal)
    ) {
      verificationId = trimmedVal;
    } else if (
      (lowerKey === "programid" || lowerKey === "program_id" || lowerKey === "pid") &&
      HEX24_EXACT.test(trimmedVal)
    ) {
      programId = trimmedVal;
    } else if (trimmedVal.includes("orgsearch.sheerid.net")) {
      try {
        const nestedOrg = new URL(trimmedVal);
        if (nestedOrg.hostname.toLowerCase() === "orgsearch.sheerid.net") {
          orgSearchUrl = nestedOrg.toString();
        }
      } catch {
        // ignore invalid nested URL
      }
    } else if (
      trimmedVal.startsWith("http://") ||
      trimmedVal.startsWith("https://") ||
      trimmedVal.includes("sheerid.com") ||
      trimmedVal.includes("verificationId")
    ) {
      // Unwrap nested merchant redirect params (e.g. Google One continue/url/redirect)
      try {
        const nested = new URL(trimmedVal);
        const nestedResult = extractFromUrlObject(nested, depth + 1);
        if (!verificationId && nestedResult.verificationId) {
          verificationId = nestedResult.verificationId;
        }
        if (!programId && nestedResult.programId) {
          programId = nestedResult.programId;
        }
        if (!orgSearchUrl && nestedResult.orgSearchUrl) {
          orgSearchUrl = nestedResult.orgSearchUrl;
        }
      } catch {
        // try extracting from raw param string via regex
        const vMatch = trimmedVal.match(/verificationId=([a-fA-F0-9]{24})/i);
        if (!verificationId && vMatch) verificationId = vMatch[1];
        const pMatch =
          trimmedVal.match(/\/verify\/([a-fA-F0-9]{24})/i) ||
          trimmedVal.match(/programId=([a-fA-F0-9]{24})/i);
        if (!programId && pMatch) programId = pMatch[1];
      }
    }
  }

  // Check hash fragment (#verificationId=... or #/verify/...)
  if (urlObj.hash && urlObj.hash.length > 1) {
    const hashStr = urlObj.hash.slice(1);
    const hashQueryIndex = hashStr.indexOf("?");
    const hashQueryPart = hashQueryIndex >= 0 ? hashStr.slice(hashQueryIndex + 1) : hashStr;
    const hashParams = new URLSearchParams(hashQueryPart);

    for (const [key, value] of hashParams.entries()) {
      const lowerKey = key.toLowerCase();
      const trimmedVal = value.trim();
      if (
        !verificationId &&
        (lowerKey === "verificationid" || lowerKey === "verification_id") &&
        HEX24_EXACT.test(trimmedVal)
      ) {
        verificationId = trimmedVal;
      }
      if (
        !programId &&
        (lowerKey === "programid" || lowerKey === "program_id") &&
        HEX24_EXACT.test(trimmedVal)
      ) {
        programId = trimmedVal;
      }
    }

    if (!programId) {
      const hashProgramMatch = hashStr.match(VERIFY_PATH_RE) || hashStr.match(PROGRAM_PATH_RE);
      if (hashProgramMatch) programId = hashProgramMatch[1];
    }
    if (!verificationId) {
      const hashVerMatch = hashStr.match(/verificationId=([a-fA-F0-9]{24})/i);
      if (hashVerMatch) verificationId = hashVerMatch[1];
    }
  }

  return { verificationId, programId, orgSearchUrl };
}

/**
 * Extracts verificationId (24-hex), programId (24-hex), and/or orgSearchUrl
 * from arbitrary user-pasted text or URLs.
 */
export function parseSheerIdInput(rawInput: string): ExtractedSheerIdInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      raw: rawInput,
      verificationId: null,
      programId: null,
      orgSearchUrl: null,
      sourceUrl: null,
    };
  }

  // Direct 24-char hex ID
  if (HEX24_EXACT.test(trimmed)) {
    return {
      raw: trimmed,
      verificationId: trimmed,
      programId: null,
      orgSearchUrl: null,
      sourceUrl: null,
    };
  }

  // Try parsing embedded URL(s)
  const urlCandidateMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  const urlString = urlCandidateMatch ? urlCandidateMatch[0] : trimmed;

  let verificationId: string | null = null;
  let programId: string | null = null;
  let orgSearchUrl: string | null = null;
  let sourceUrl: string | null = null;

  try {
    const normalizedUrl = urlString.startsWith("http") ? urlString : `https://${urlString}`;
    const parsed = new URL(normalizedUrl);
    if (urlCandidateMatch || trimmed.includes(".") || trimmed.includes("/")) {
      const extracted = extractFromUrlObject(parsed);
      verificationId = extracted.verificationId;
      programId = extracted.programId;
      orgSearchUrl = extracted.orgSearchUrl;
      if (urlCandidateMatch) {
        sourceUrl = parsed.toString();
      }
    }
  } catch {
    // Fall back to regex extraction below
  }

  // Fallback regex scanning for partial strings / decoded URLs
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    // keep raw
  }

  if (!verificationId) {
    const vMatch =
      decoded.match(/verificationId[=:/\s]+([a-fA-F0-9]{24})/i) ||
      decoded.match(/\/verification\/([a-fA-F0-9]{24})/i);
    if (vMatch) verificationId = vMatch[1];
  }

  if (!programId) {
    const pMatch =
      decoded.match(/\/verify\/([a-fA-F0-9]{24})/i) ||
      decoded.match(/programId[=:/\s]+([a-fA-F0-9]{24})/i) ||
      decoded.match(/\/program\/([a-fA-F0-9]{24})/i);
    if (pMatch) programId = pMatch[1];
  }

  // If still no verificationId and there's a standalone 24-hex token not equal to programId
  if (!verificationId) {
    const allHex = decoded.match(/\b[a-fA-F0-9]{24}\b/g) ?? [];
    const candidate = allHex.find((h) => h.toLowerCase() !== programId?.toLowerCase());
    if (candidate) verificationId = candidate;
  }

  return {
    raw: trimmed,
    verificationId,
    programId,
    orgSearchUrl,
    sourceUrl,
  };
}

/**
 * Parses multi-line batch input (one link or ID per line), deduplicating by verificationId.
 */
export function parseBatchSheerIdInput(multiline: string): ExtractedSheerIdInput[] {
  const lines = multiline
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const results: ExtractedSheerIdInput[] = [];

  for (const line of lines) {
    const parsed = parseSheerIdInput(line);
    const dedupeKey = parsed.verificationId?.toLowerCase() ?? `raw:${line}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      results.push(parsed);
    }
  }

  return results;
}

export function isValidHex24(value: string | null | undefined): value is string {
  return typeof value === "string" && HEX24_EXACT.test(value.trim());
}

/**
 * Extracts city/region hint from SheerID organization name when explicit city/state are absent.
 * Example: "Harvard University (Cambridge, MA)" -> "Cambridge, MA"
 */
export function extractLocationFromOrg(org: {
  name: string;
  city?: string | null;
  state?: string | null;
}): string {
  const parts = [org.city?.trim(), org.state?.trim()].filter(Boolean);
  if (parts.length > 0) {
    return parts.join(", ");
  }
  const parenMatch = org.name.match(/\(([^()]+)\)\s*$/);
  if (parenMatch) {
    return parenMatch[1].trim();
  }
  return "—";
}
