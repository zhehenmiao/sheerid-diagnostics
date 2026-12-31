"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  ListChecks,
  RefreshCw,
  School,
  ShieldAlert,
  Timer,
  XCircle,
} from "lucide-react";
import {
  formatCompactDuration,
  inferReviewMode,
} from "@/lib/review-inference";
import {
  formatDurationMs,
  formatReviewTime,
  formatTimestamp,
  getCountryInfo,
  getStepInfo,
  resolveDiagnosticCode,
  TIMELINE_MILESTONES,
} from "@/lib/sheerid-dictionaries";
import { CountryFlag } from "./CountryFlag";
import { ReviewModeBadge } from "./ReviewModeBadge";
import type {
  StatusProxyResponse,
  VerificationTraceState,
} from "@/lib/sheerid-types";

interface DiagnosticCardProps {
  result: StatusProxyResponse;
  firstTrackedAt: number;
  trace?: VerificationTraceState | null;
  sourceUrl?: string | null;
  isRefreshing?: boolean;
  autoPollEnabled?: boolean;
  pollCountdownSec?: number;
  onRefresh?: () => void;
  onToggleAutoPoll?: () => void;
  onJumpToProgramOrgs?: (payload: { programId?: string | null; orgSearchUrl?: string | null }) => void;
  compact?: boolean;
}

function CopyBadgeButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`复制 ${value}`}
      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-xs text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700/80 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
    >
      <span>{label ?? value}</span>
      {copied ? (
        <Check className="h-3 w-3 text-emerald-500" />
      ) : (
        <Copy className="h-3 w-3 text-zinc-400" />
      )}
    </button>
  );
}

function toneBadgeClasses(tone: "info" | "warning" | "success" | "danger" | "neutral") {
  switch (tone) {
    case "success":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300";
    case "warning":
      return "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300";
    case "danger":
      return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300";
    case "info":
      return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300";
    default:
      return "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
  }
}

export function DiagnosticCard({
  result,
  firstTrackedAt,
  trace,
  sourceUrl,
  isRefreshing = false,
  autoPollEnabled = false,
  pollCountdownSec,
  onRefresh,
  onToggleAutoPoll,
  onJumpToProgramOrgs,
  compact = false,
}: DiagnosticCardProps) {
  const [showJson, setShowJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const data = result.data;
  const theme = result.theme;
  const currentStep = data?.currentStep ?? (result.ok ? null : "error");
  const stepInfo = getStepInfo(currentStep);

  const countryInfo = getCountryInfo(data?.country ?? theme?.countries?.[0] ?? null);
  const estimatedText = formatReviewTime(data?.estimatedReviewTime);
  const maxReviewText = formatReviewTime(data?.maxReviewTime);
  const createdFormatted = formatTimestamp(data?.created);
  const updatedFormatted = formatTimestamp(data?.updated);
  const firstTrackedFormatted = formatTimestamp(firstTrackedAt);
  const monitoredDuration = formatDurationMs(nowMs - firstTrackedAt);

  const rounds = trace?.rounds ?? [];
  const snapshots = trace?.snapshots ?? [];

  const overallInference = useMemo(() => {
    if (!data) return null;
    return inferReviewMode(null, data, {
      nowMs,
      snapshots,
      rounds,
      firstTrackedAt,
    });
  }, [data, nowMs, snapshots, rounds, firstTrackedAt]);

  // Normalize rejectionReasons and errorIds
  const diagnosticItems = useMemo(() => {
    const codes: Array<{ source: "rejectionReasons" | "errorIds"; code: string; rawDetail?: string }> = [];

    if (Array.isArray(data?.rejectionReasons)) {
      for (const item of data.rejectionReasons) {
        if (typeof item === "string" && item.trim()) {
          codes.push({ source: "rejectionReasons", code: item.trim() });
        } else if (item && typeof item === "object") {
          const code = item.code || item.reason || item.message;
          if (code) {
            codes.push({
              source: "rejectionReasons",
              code: String(code),
              rawDetail: item.message && item.message !== code ? String(item.message) : undefined,
            });
          }
        }
      }
    }

    if (Array.isArray(data?.errorIds)) {
      for (const err of data.errorIds) {
        if (typeof err === "string" && err.trim()) {
          codes.push({ source: "errorIds", code: err.trim() });
        }
      }
    }

    // Deduplicate by code
    const seen = new Set<string>();
    return codes
      .filter((entry) => {
        const key = `${entry.source}:${entry.code}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((entry) => ({
        ...entry,
        resolved: resolveDiagnosticCode(entry.code),
      }));
  }, [data]);

  const rawJsonText = useMemo(
    () =>
      JSON.stringify(
        {
          httpStatus: result.httpStatus,
          fetchedAt: result.fetchedAt,
          upstreamUrl: result.upstreamUrl,
          verification: result.data,
          programTheme: result.theme
            ? {
                programId: result.theme.programId,
                programName: result.theme.programName,
                brandName: result.theme.brandName,
                countries: result.theme.countries,
                orgSearchUrl: result.theme.orgSearchUrl,
              }
            : null,
        },
        null,
        2
      ),
    [result]
  );

  const verifyPageUrl = useMemo(() => {
    if (typeof data?.redirectUrl === "string" && data.redirectUrl.startsWith("http")) {
      return data.redirectUrl;
    }
    if (result.programId && result.verificationId) {
      return `https://services.sheerid.com/verify/${result.programId}/?verificationId=${result.verificationId}`;
    }
    if (sourceUrl && sourceUrl.startsWith("http")) {
      return sourceUrl;
    }
    return null;
  }, [data?.redirectUrl, result.programId, result.verificationId, sourceUrl]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(rawJsonText);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // ignore
    }
  };

  const activeOrder = stepInfo.order;
  const isErrorState = currentStep === "error" || !result.ok;

  const extraCounts = [
    data?.docUploadRejectionCount !== undefined && data?.docUploadRejectionCount !== null
      ? { label: "材料被拒次数", key: "docUploadRejectionCount", value: String(data.docUploadRejectionCount) }
      : null,
    data?.docUploadRedirectCount !== undefined && data?.docUploadRedirectCount !== null
      ? { label: "补交跳转次数", key: "docUploadRedirectCount", value: String(data.docUploadRedirectCount) }
      : null,
    typeof data?.rewardCode === "string" && data.rewardCode
      ? { label: "优惠码", key: "rewardCode", value: data.rewardCode }
      : null,
  ].filter(Boolean) as Array<{ label: string; key: string; value: string }>;

  return (
    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50/70 px-5 py-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${toneBadgeClasses(
              isErrorState ? "danger" : stepInfo.tone
            )}`}
          >
            {isErrorState ? (
              <XCircle className="h-3.5 w-3.5" />
            ) : stepInfo.tone === "success" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Clock className="h-3.5 w-3.5" />
            )}
            <span>{stepInfo.label}</span>
          </span>

          {currentStep && (
            <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 font-mono text-xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              currentStep: {currentStep}
            </span>
          )}

          <span
            className={`rounded-md px-2 py-0.5 font-mono text-xs font-medium ${
              result.httpStatus >= 200 && result.httpStatus < 300
                ? "bg-emerald-100/80 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                : result.httpStatus === 404
                ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                : "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
            }`}
          >
            HTTP {result.httpStatus}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CopyBadgeButton value={result.verificationId} />

          {onToggleAutoPoll && !compact && (
            <button
              type="button"
              onClick={onToggleAutoPoll}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                autoPollEnabled
                  ? "border-indigo-500/40 bg-indigo-50 text-indigo-700 dark:border-indigo-400/40 dark:bg-indigo-500/15 dark:text-indigo-300"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              <span>
                {autoPollEnabled
                  ? `自动轮询中 (${pollCountdownSec ?? 30}s)`
                  : "开启 30s 自动轮询"}
              </span>
            </button>
          )}

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>刷新</span>
            </button>
          )}
        </div>
      </div>

      <div className="space-y-5 p-5">
        {/* Top-level HTTP / Network error banner when !ok */}
        {!result.ok && result.errorMessage && (
          <div
            className={`flex items-start gap-3 rounded-lg border p-3.5 text-sm ${
              result.errorType === "NOT_FOUND" || result.errorType === "RATE_LIMITED"
                ? "border-amber-200 bg-amber-50/90 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                : "border-rose-200 bg-rose-50/90 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
            }`}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <div className="font-semibold">
                {result.errorType === "NOT_FOUND"
                  ? "验证链接已过期或记录不存在"
                  : result.errorType === "RATE_LIMITED"
                  ? "触发 SheerID 接口限流"
                  : result.errorType === "NETWORK_ERROR"
                  ? "网络 / 代理请求异常"
                  : "上游接口返回错误"}
              </div>
              <p className="text-xs opacity-90">{result.errorMessage}</p>
            </div>
          </div>
        )}

        {/* Step Timeline */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">认证进度条（Step Timeline）</span>
            <span>{stepInfo.description}</span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {TIMELINE_MILESTONES.map((milestone, idx) => {
              const isCompleted = !isErrorState && activeOrder > idx;
              const isCurrent = !isErrorState && activeOrder === idx;
              const isTerminalSuccess = !isErrorState && currentStep === "success" && idx === 4;

              return (
                <div key={milestone.key} className="space-y-1.5">
                  <div
                    className={`h-2 w-full rounded-full transition-colors ${
                      isErrorState
                        ? idx === 0
                          ? "bg-rose-500/80"
                          : "bg-zinc-200 dark:bg-zinc-800"
                        : isTerminalSuccess || isCompleted
                        ? "bg-emerald-500"
                        : isCurrent
                        ? stepInfo.tone === "warning"
                          ? "bg-amber-500"
                          : "bg-indigo-500"
                        : "bg-zinc-200 dark:bg-zinc-800"
                    }`}
                  />
                  <div className="flex items-center gap-1 text-[11px] leading-tight">
                    <span
                      className={`font-medium ${
                        isCurrent
                          ? "text-zinc-900 dark:text-zinc-100"
                          : isCompleted || isTerminalSuccess
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-zinc-400 dark:text-zinc-500"
                      }`}
                    >
                      {idx + 1}. {milestone.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Review Mode Heuristic Summary (Non-official inference) */}
        {overallInference && (
          <ReviewModeBadge inference={overallInference} variant="summary" />
        )}

        {/* Highlighted Rejection Reasons & Error Diagnostics */}
        {(diagnosticItems.length > 0 || data?.systemErrorMessage) && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">
              <ShieldAlert className="h-4 w-4" />
              <span>被拒原因与错误诊断（重点告警）</span>
            </div>

            <div className="space-y-2.5">
              {diagnosticItems.map((item, idx) => {
                const isDanger = item.resolved.severity === "danger";
                return (
                  <div
                    key={`${item.source}-${item.code}-${idx}`}
                    className={`rounded-lg border p-3.5 ${
                      isDanger
                        ? "border-rose-200 bg-rose-50/80 dark:border-rose-500/30 dark:bg-rose-950/30"
                        : "border-amber-200 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-950/30"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        className={`text-sm font-semibold ${
                          isDanger
                            ? "text-rose-800 dark:text-rose-200"
                            : "text-amber-900 dark:text-amber-200"
                        }`}
                      >
                        {item.resolved.title}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-900/70 dark:text-zinc-300">
                          {item.source}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-xs font-semibold ${
                            isDanger
                              ? "bg-rose-200/70 text-rose-900 dark:bg-rose-500/25 dark:text-rose-200"
                              : "bg-amber-200/70 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200"
                          }`}
                        >
                          {item.code}
                        </span>
                      </div>
                    </div>
                    <p
                      className={`mt-1.5 text-xs leading-relaxed ${
                        isDanger
                          ? "text-rose-700/90 dark:text-rose-300/90"
                          : "text-amber-800/90 dark:text-amber-300/90"
                      }`}
                    >
                      排查建议：{item.resolved.advice}
                    </p>
                    {item.rawDetail && (
                      <p className="mt-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                        原始明细：{item.rawDetail}
                      </p>
                    )}
                  </div>
                );
              })}

              {data?.systemErrorMessage && diagnosticItems.length === 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200">
                  <span className="font-mono font-semibold">systemErrorMessage: </span>
                  <span>{data.systemErrorMessage}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Two-column Details Grid: Review Time & Country/Program Metadata */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Review Time & Tracking Duration */}
          <div className="rounded-lg border border-zinc-200/90 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
            <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              <Clock className="h-3.5 w-3.5 text-indigo-500" />
              <span>审核耗时与追踪时间</span>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">预计审核时长</dt>
                <dd className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
                  <span>{estimatedText ?? "接口未返回"}</span>
                  {data?.estimatedReviewTime && (
                    <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                      {String(data.estimatedReviewTime)}
                    </span>
                  )}
                </dd>
              </div>

              {maxReviewText && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">最长审核承诺</dt>
                  <dd className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
                    <span>{maxReviewText}</span>
                    <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                      {String(data?.maxReviewTime)}
                    </span>
                  </dd>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">官方提交时间</dt>
                <dd className="font-mono text-zinc-800 dark:text-zinc-200">
                  {createdFormatted ?? (
                    <span className="font-sans text-zinc-400 dark:text-zinc-500">
                      接口未公开精确提交时间
                    </span>
                  )}
                </dd>
              </div>

              {updatedFormatted && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">最近更新时间</dt>
                  <dd className="font-mono text-zinc-800 dark:text-zinc-200">{updatedFormatted}</dd>
                </div>
              )}

              <div className="border-t border-zinc-200/70 pt-2 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">本地首次追踪时间</dt>
                  <dd className="font-mono text-zinc-700 dark:text-zinc-300">
                    {firstTrackedFormatted ?? "—"}
                  </dd>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">已连续监控时长</dt>
                  <dd className="font-mono font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                    {monitoredDuration}
                  </dd>
                </div>
              </div>
            </dl>
          </div>

          {/* Country, Program & Segment Info */}
          <div className="rounded-lg border border-zinc-200/90 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
            <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              <Globe className="h-3.5 w-3.5 text-emerald-500" />
              <span>国家、活动与核验上下文</span>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">国家 / 地区</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                  {countryInfo ? (
                    <span className="inline-flex items-center gap-1.5">
                      <CountryFlag code={countryInfo.code} title={countryInfo.nameZh} />
                      <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {countryInfo.code}
                      </span>
                      <span>{countryInfo.nameZh}</span>
                    </span>
                  ) : (
                    <span className="text-zinc-400">未返回</span>
                  )}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">人群 / 语言</dt>
                <dd className="flex items-center gap-1.5">
                  <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    segment: {data?.segment ?? "—"}
                  </span>
                  {data?.locale && (
                    <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {data.locale}
                    </span>
                  )}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">活动 programId</dt>
                <dd>
                  {result.programId ? (
                    <CopyBadgeButton value={result.programId} />
                  ) : (
                    <span className="text-zinc-400">未提供（仅凭 verificationId 查询）</span>
                  )}
                </dd>
              </div>

              {(theme?.programName || theme?.brandName) && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">活动 / 品牌</dt>
                  <dd className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                    {[theme.brandName, theme.programName].filter(Boolean).join(" · ")}
                  </dd>
                </div>
              )}

              {data?.organization?.name && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">已关联学校</dt>
                  <dd className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                    {data.organization.name}
                  </dd>
                </div>
              )}

              {extraCounts.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    {item.label}{" "}
                    <span className="font-mono text-[10px] opacity-75">({item.key})</span>
                  </dt>
                  <dd className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                    {item.value}
                  </dd>
                </div>
              ))}

              {theme && theme.countries.length > 0 && (
                <div className="border-t border-zinc-200/70 pt-2 dark:border-zinc-800">
                  <div className="mb-1 text-zinc-500 dark:text-zinc-400">
                    活动支持国家 ({theme.countries.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {theme.countries.slice(0, 14).map((code) => {
                      const info = getCountryInfo(code);
                      return (
                        <span
                          key={code}
                          className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                        >
                          <CountryFlag code={code} title={info?.nameZh ?? code} size="sm" />
                          <span>{code}</span>
                        </span>
                      );
                    })}
                    {theme.countries.length > 14 && (
                      <span className="px-1 text-[10px] text-zinc-400">
                        +{theme.countries.length - 14}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </dl>
          </div>
        </div>

        {/* Round-by-Round Review Timeline */}
        {data && (
          <div className="space-y-2.5 rounded-lg border border-zinc-200/90 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-950/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                <ListChecks className="h-3.5 w-3.5 text-indigo-500" />
                <span>逐轮审核记录</span>
                <span className="rounded-full bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  {rounds.length} 轮
                </span>
              </div>
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                每轮独立基于实时状态流转与耗时进行机审/人工研判
              </span>
            </div>

            {rounds.length === 0 ? (
              <div className="rounded-md border border-dashed border-zinc-200 bg-white/70 px-3.5 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    暂无本地逐轮过程快照（首次粘贴事后链接或尚未进入审核排队）。
                  </span>
                  {overallInference && (
                    <ReviewModeBadge inference={overallInference} variant="pill" />
                  )}
                </div>
                <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                  开启上方「30s 自动轮询」或每次提交补件后刷新一次，即可自动记录每一轮的起止耗时与独立研判结果。
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {rounds.map((round) => {
                  const roundInference = inferReviewMode(round, data, {
                    nowMs,
                    snapshots,
                    rounds,
                    firstTrackedAt,
                  });
                  const elapsed = round.inProgress
                    ? Math.max(0, nowMs - round.startedAt)
                    : round.durationMs;
                  const fromStepInfo = getStepInfo(round.fromStep);
                  const toStepInfo = round.toStep ? getStepInfo(round.toStep) : null;

                  return (
                    <div
                      key={`${round.roundNumber}-${round.startedAt}`}
                      className="rounded-lg border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900/80"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-md bg-zinc-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
                            第 {round.roundNumber} 轮
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-zinc-800 dark:text-zinc-200">
                            <span>{fromStepInfo.shortLabel}</span>
                            <ArrowRight className="h-3 w-3 text-zinc-400" />
                            <span>
                              {round.inProgress
                                ? "审核排队中..."
                                : toStepInfo?.shortLabel ?? round.toStep}
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                            耗时：{formatCompactDuration(elapsed)}
                          </span>
                        </div>

                        <ReviewModeBadge inference={roundInference} variant="round" />
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span>
                          开始：{formatTimestamp(round.startedAt) ?? "—"}
                          {round.startedFromApiTimestamp ? "（接口时间戳）" : "（本地观测）"}
                        </span>
                        <span>
                          结束：
                          {round.inProgress
                            ? "进行中"
                            : formatTimestamp(round.endedAt) ?? "—"}
                        </span>
                      </div>

                      <p className="mt-1.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                        研判依据：{roundInference.reason}
                      </p>

                      {(round.rejectionReasons.length > 0 || round.errorIds.length > 0) && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {[...round.rejectionReasons, ...round.errorIds].map((code, idx) => {
                            const resolved = resolveDiagnosticCode(code);
                            return (
                              <span
                                key={`${code}-${idx}`}
                                className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                              >
                                <span className="font-medium">{resolved.title}</span>
                                <span className="font-mono text-[10px] opacity-80">({code})</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Quick Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3.5 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>查看原始 JSON</span>
              {showJson ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {copiedJson ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedJson ? "已复制 JSON" : "复制 JSON"}</span>
            </button>

            {onJumpToProgramOrgs && (result.programId || theme?.orgSearchUrl) && (
              <button
                type="button"
                onClick={() =>
                  onJumpToProgramOrgs({
                    programId: result.programId,
                    orgSearchUrl: theme?.orgSearchUrl ?? null,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
              >
                <School className="h-3.5 w-3.5" />
                <span>查此活动专属学校池</span>
              </button>
            )}
          </div>

          {verifyPageUrl && (
            <a
              href={verifyPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <span>跳转到原始验证页</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        {/* Collapsible Raw JSON Viewer */}
        {showJson && (
          <div className="overflow-hidden rounded-lg border border-zinc-200 bg-zinc-950 text-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-2 text-[11px] text-zinc-400">
              <span className="truncate font-mono">{result.upstreamUrl || "SheerID JSON Payload"}</span>
              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1 text-zinc-300 hover:text-white"
              >
                {copiedJson ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copiedJson ? "已复制" : "复制"}</span>
              </button>
            </div>
            <pre className="max-h-96 overflow-auto p-3.5 font-mono text-xs leading-relaxed text-emerald-300">
              {rawJsonText}
            </pre>
          </div>
        )}

        {/* Transparent Heuristic Disclaimer */}
        <p className="pt-1 text-[11px] text-zinc-400/90 dark:text-zinc-500">
          * 审核方式基于 SheerID 接口状态流转与真实耗时特征推断，仅供参考。
        </p>
      </div>
    </div>
  );
}
