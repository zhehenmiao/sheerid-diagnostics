"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Info,
  Lightbulb,
  ListChecks,
  RefreshCw,
  School,
  ShieldAlert,
  Timer,
  XCircle,
} from "lucide-react";
import {
  computeStepTimings,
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
import {
  extractNativeErrorIds,
  extractNativeRejectionCount,
  extractNativeRejectionReasons,
} from "@/lib/storage";
import { CountryFlag } from "./CountryFlag";
import { ReviewModeBadge } from "./ReviewModeBadge";
import type {
  AuditHistoryEvent,
  StatusProxyResponse,
  VerificationRoundRecord,
  VerificationTraceState,
} from "@/lib/sheerid-types";

export const POLL_INTERVAL_OPTIONS = [
  { value: 5, label: "5秒（抓秒拒推荐）" },
  { value: 10, label: "10秒" },
  { value: 30, label: "30秒" },
  { value: 0, label: "关闭" },
] as const;

interface DiagnosticCardProps {
  result: StatusProxyResponse;
  firstTrackedAt: number;
  trace?: VerificationTraceState | null;
  sourceUrl?: string | null;
  isRefreshing?: boolean;
  pollIntervalSec?: number;
  pollCountdownSec?: number;
  onRefresh?: () => void;
  onChangePollInterval?: (sec: number) => void;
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
  pollIntervalSec = 0,
  pollCountdownSec,
  onRefresh,
  onChangePollInterval,
  onJumpToProgramOrgs,
  compact = false,
}: DiagnosticCardProps) {
  const [showJson, setShowJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [reverseTimeline, setReverseTimeline] = useState(false);
  const [expandedSnapshotIds, setExpandedSnapshotIds] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const data = result.data;
  const theme = result.theme;
  const currentStep = data?.currentStep ?? (result.ok ? null : "error");
  const isTerminalStep = currentStep === "success" || currentStep === "error";

  // Stop the 1s live timer completely once verification reaches terminal state (success / error)
  useEffect(() => {
    if (isTerminalStep) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isTerminalStep]);

  const stepInfo = getStepInfo(currentStep);

  const countryInfo = getCountryInfo(data?.country ?? theme?.countries?.[0] ?? null);
  const estimatedText = formatReviewTime(data?.estimatedReviewTime);
  const maxReviewText = formatReviewTime(data?.maxReviewTime);
  const createdFormatted = formatTimestamp(data?.created);
  const updatedFormatted = formatTimestamp(data?.updated);
  const firstTrackedFormatted = formatTimestamp(firstTrackedAt);
  const terminalEndMs = isTerminalStep
    ? trace?.lastObservedAt ?? Date.parse(result.fetchedAt) ?? nowMs
    : nowMs;
  const monitoredDuration = formatDurationMs(terminalEndMs - firstTrackedAt);

  const rounds = trace?.rounds ?? [];
  const snapshots = trace?.snapshots ?? [];
  const auditHistory = trace?.auditHistory ?? [];
  const summary = trace?.summary ?? null;

  const overallInference = useMemo(() => {
    if (!data) return null;
    return inferReviewMode(null, data, {
      nowMs,
      snapshots,
      rounds,
      firstTrackedAt,
    });
  }, [data, nowMs, snapshots, rounds, firstTrackedAt]);

  const stepTimings = useMemo(
    () => computeStepTimings(auditHistory, rounds, data, { nowMs, firstTrackedAt }),
    [auditHistory, rounds, data, nowMs, firstTrackedAt]
  );

  // Normalize rejectionReasons (including docUploadRejectionReasons) and errorIds
  const diagnosticItems = useMemo(() => {
    if (!data) return [];
    const codes: Array<{ source: "rejectionReasons" | "errorIds"; code: string; rawDetail?: string }> = [];

    for (const reasonCode of extractNativeRejectionReasons(data)) {
      codes.push({ source: "rejectionReasons", code: reasonCode });
    }

    for (const err of extractNativeErrorIds(data)) {
      codes.push({ source: "errorIds", code: err });
    }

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

  const nextActionAdvice = useMemo(() => {
    const errCodes = diagnosticItems.map((i) => i.code);
    if (currentStep === "success") {
      return {
        tone: "emerald" as const,
        title: "认证已通过，可前往领取优惠",
        detail: "点击右下角「跳转到原始验证页」或返回商家活动页面完成最终兑换。",
      };
    }
    if (errCodes.includes("docReviewLimitExceeded") || errCodes.includes("verificationLimitExceeded")) {
      return {
        tone: "rose" as const,
        title: "当前链接已达次数上限，无法继续提交",
        detail: "该 verificationId 已被系统锁定，继续刷新不会恢复。建议重新核对材料合规性或更换有效会话。",
      };
    }
    if (errCodes.includes("fraudRulesReject")) {
      return {
        tone: "rose" as const,
        title: "触发环境/IP 风控，切勿高频重试",
        detail: "请检查网络出口、浏览器指纹与账号关联度，避免同一代理节点连续发起多次申请。",
      };
    }
    if (currentStep === "pending") {
      return {
        tone: "indigo" as const,
        title: "正在审核排队中，建议保持高频轮询",
        detail: "上方已支持 5 秒自动轮询；审核出结果后将自动停止轮询并弹窗+闪烁标签页提醒。",
      };
    }
    if (currentStep === "docUpload") {
      return {
        tone: "amber" as const,
        title: diagnosticItems.length > 0 ? "材料未通过，请针对性修改后补件" : "等待上传官方学生证明材料",
        detail:
          diagnosticItems.length > 0
            ? "请严格对照下方红色/琥珀色被拒原因修改文件，确保姓名、校名与当前学期日期完整清晰后再上传。"
            : "建议上传在读证明、带日期本学期课表或学费收据；提交前保持 5 秒轮询开启即可精准捕捉机审耗时。",
      };
    }
    if (currentStep === "sso" || currentStep === "emailLoop") {
      return {
        tone: "cyan" as const,
        title: currentStep === "sso" ? "请完成学校单点登录（SSO）" : "请前往教育邮箱查收验证邮件",
        detail:
          currentStep === "sso"
            ? "点击右下角跳转原验证页，通过学校官方门户登录后即可实时自动通过。"
            : "请检查教育邮箱收件箱及垃圾邮件夹，点击官方确认链接后刷新查看结果。",
      };
    }
    if (currentStep?.startsWith("collect")) {
      return {
        tone: "zinc" as const,
        title: "尚未提交基础信息表单",
        detail: "请先在原始验证页填写姓名、学校与出生日期（可用顶部「学校库查询」核对精确校名防拼错）。",
      };
    }
    return null;
  }, [currentStep, diagnosticItems]);

  const handleCopyDiagnosticBrief = async () => {
    const lines = [
      `【SheerID 诊断简报】`,
      `verificationId: ${result.verificationId}`,
      result.programId ? `programId: ${result.programId}` : null,
      `当前状态: ${stepInfo.label} (${currentStep ?? "unknown"}) | HTTP ${result.httpStatus}`,
      countryInfo ? `国家/地区: ${countryInfo.code} ${countryInfo.nameZh}` : null,
      overallInference
        ? `审核方式研判(非官方): ${overallInference.label} [置信度:${overallInference.confidence}] - ${overallInference.reason}`
        : null,
      summary
        ? `提交/补件/被拒: 提交 ${summary.totalSubmissions} 次 | 补件 ${summary.resubmissions} 次 | 被拒 ${summary.totalRejections} 次`
        : null,
      diagnosticItems.length > 0
        ? `异常/拒因: ${diagnosticItems.map((d) => `${d.resolved.title}(${d.code})`).join("；")}`
        : null,
      `查询时间: ${formatTimestamp(Date.now())}`,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleExportAuditLog = () => {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      verificationId: result.verificationId,
      programId: result.programId,
      firstTrackedAt: new Date(firstTrackedAt).toISOString(),
      summary: summary ?? null,
      overallInference,
      latestResponse: {
        httpStatus: result.httpStatus,
        fetchedAt: result.fetchedAt,
        upstreamUrl: result.upstreamUrl,
        data: result.data,
        theme: result.theme
          ? {
              programId: result.theme.programId,
              programName: result.theme.programName,
              brandName: result.theme.brandName,
              countries: result.theme.countries,
              orgSearchUrl: result.theme.orgSearchUrl,
            }
          : null,
      },
      auditHistory,
      rounds,
    };

    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sheerid-audit-${result.verificationId}-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activeOrder = stepInfo.order;
  const isErrorState = currentStep === "error" || !result.ok;

  const nativeRejectionCount = data ? extractNativeRejectionCount(data) : null;
  const extraCounts = [
    nativeRejectionCount !== null
      ? {
          label: "接口原生被拒次数",
          key:
            data?.docUploadRejectionCount !== undefined && data?.docUploadRejectionCount !== null
              ? "docUploadRejectionCount"
              : "rejectionCount",
          value: String(nativeRejectionCount),
        }
      : null,
    data?.docUploadRedirectCount !== undefined && data?.docUploadRedirectCount !== null
      ? { label: "补交跳转次数", key: "docUploadRedirectCount", value: String(data.docUploadRedirectCount) }
      : null,
    typeof data?.rewardCode === "string" && data.rewardCode
      ? { label: "优惠码", key: "rewardCode", value: data.rewardCode }
      : null,
  ].filter(Boolean) as Array<{ label: string; key: string; value: string }>;

  const displayedAuditEvents = useMemo(
    () => (reverseTimeline ? [...auditHistory].reverse() : auditHistory),
    [auditHistory, reverseTimeline]
  );

  const getAuditEventStartMs = (event: AuditHistoryEvent, eventIdx: number): number => {
    if (event.useApiUpdatedAsStart !== undefined) {
      return event.useApiUpdatedAsStart && event.apiUpdatedMs !== null
        ? event.apiUpdatedMs
        : event.observedAt;
    }
    // Backwards-compatible fallback for older stored events without `useApiUpdatedAsStart`:
    // only use apiUpdatedMs if it strictly increased vs the prior chronological event!
    const prevChrono = eventIdx > 0 ? auditHistory[eventIdx - 1] : null;
    const strictlyAdvanced =
      event.apiUpdatedMs !== null &&
      (prevChrono === null ||
        prevChrono.apiUpdatedMs === null ||
        event.apiUpdatedMs > prevChrono.apiUpdatedMs);
    return strictlyAdvanced ? event.apiUpdatedMs! : event.observedAt;
  };

  const inferForAuditEvent = (event: AuditHistoryEvent, chronoIdx: number) => {
    // Non-review baseline events or completed `submitted` milestones (whose outcome is shown in the next event)
    // must NOT run review-mode inference (which would falsely produce 0s auto_rule!).
    if (
      (event.eventType === "initial_observed" &&
        !event.inProgress &&
        event.currentStep !== "pending" &&
        event.currentStep !== "success" &&
        event.currentStep !== "error") ||
      (event.eventType === "submitted" && !event.inProgress) ||
      event.eventType === "step_changed"
    ) {
      return null;
    }

    const startMs = getAuditEventStartMs(event, chronoIdx);
    const isDirectNonPendingError =
      (event.eventType === "limit_locked" || event.eventType === "failed") &&
      event.prevStep !== "pending";
    const syntheticRound: VerificationRoundRecord = {
      roundNumber: event.roundNumber,
      startedAt: startMs,
      endedAt: event.inProgress ? null : event.apiUpdatedMs ?? event.observedAt,
      durationMs: isDirectNonPendingError ? null : event.reviewDurationMs,
      fromStep: event.prevStep ?? event.currentStep,
      toStep: event.inProgress ? null : event.currentStep,
      inProgress: Boolean(event.inProgress),
      sawDocUpload: event.sawDocUpload,
      rejectionReasons: event.rejectionReasons,
      errorIds: event.errorIds,
    };

    return inferReviewMode(syntheticRound, event.rawPayload, {
      nowMs,
      snapshots: [],
      rounds: [],
      firstTrackedAt,
    });
  };

  return (
    <div className="animate-fade-in overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900/90">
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

          {onChangePollInterval && !compact && (
            isTerminalStep ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  currentStep === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
                }`}
              >
                <Timer className="h-3.5 w-3.5" />
                <span>{currentStep === "success" ? "已通过 · 已停止监控" : "已达终态 · 已停止监控"}</span>
              </span>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-800">
                <Timer
                  className={`h-3.5 w-3.5 shrink-0 ${
                    pollIntervalSec > 0
                      ? "text-indigo-600 dark:text-indigo-400"
                      : "text-zinc-400"
                  }`}
                />
                <select
                  aria-label="自动轮询频率"
                  value={pollIntervalSec}
                  onChange={(e) => onChangePollInterval(Number(e.target.value))}
                  className="bg-transparent text-xs font-medium text-zinc-700 focus:outline-none dark:text-zinc-200"
                >
                  {POLL_INTERVAL_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      className="bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      {opt.value === 0 ? "轮询：关闭" : `轮询：${opt.label}`}
                    </option>
                  ))}
                </select>
                {pollIntervalSec > 0 && (
                  <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 tabular-nums dark:bg-indigo-500/20 dark:text-indigo-300">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-500" />
                    {pollCountdownSec ?? pollIntervalSec}s
                  </span>
                )}
              </div>
            )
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

        {/* Step Timeline with Per-Step & Review Durations */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                认证进度条与各步耗时
              </span>
              {stepTimings.totalElapsedSinceCreatedMs !== null && (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 tabular-nums dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
                  <Clock className="h-3 w-3" />
                  <span>
                    {isTerminalStep ? "官方总耗时：" : "建单至今："}
                    {formatCompactDuration(stepTimings.totalElapsedSinceCreatedMs)}
                  </span>
                </span>
              )}
              {stepTimings.totalReviewMs !== null && (
                <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-purple-700 tabular-nums dark:border-purple-500/30 dark:bg-purple-500/15 dark:text-purple-300">
                  <Timer className="h-3 w-3" />
                  <span>累计审核：{formatCompactDuration(stepTimings.totalReviewMs)}</span>
                </span>
              )}
            </div>
            <span className="text-[11px]">{stepInfo.description}</span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {TIMELINE_MILESTONES.map((milestone, idx) => {
              const isCompleted = !isErrorState && activeOrder > idx;
              const isCurrent = !isErrorState && activeOrder === idx;
              const isTerminalSuccess = !isErrorState && currentStep === "success" && idx === 4;
              const bucket = stepTimings.stepBuckets[idx];
              const isReviewStep = idx === 3;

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
                  <div className="space-y-1 text-[11px] leading-tight">
                    <div
                      className={`font-medium ${
                        isCurrent
                          ? "text-zinc-900 dark:text-zinc-100"
                          : isCompleted || isTerminalSuccess
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-zinc-400 dark:text-zinc-500"
                      }`}
                    >
                      {idx + 1}. {milestone.label}
                    </div>

                    {/* Per-step elapsed time badge */}
                    <div className="min-h-[18px]">
                      {bucket && bucket.durationMs !== null ? (
                        <span
                          title={
                            bucket.includesSkippedGap
                              ? "跨步骤间隔：包含填写信息与上传材料等前序全部耗时（期间未命中中间快照）"
                              : bucket.source === "api_updated"
                              ? "基于官方 updated 时间差计算"
                              : "基于本地轮询观测时长计算"
                          }
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            isReviewStep
                              ? "border border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-500/35 dark:bg-purple-500/15 dark:text-purple-300"
                              : bucket.isLive
                              ? "border border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-300"
                              : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                          }`}
                        >
                          {bucket.isLive && (
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                          )}
                          <span>
                            {isReviewStep
                              ? `审 ${formatCompactDuration(bucket.durationMs)}`
                              : bucket.includesSkippedGap
                              ? `前序 ${formatCompactDuration(bucket.durationMs)}`
                              : formatCompactDuration(bucket.durationMs)}
                          </span>
                        </span>
                      ) : bucket?.unobserved ? (
                        <span
                          title="两次查询间隔内已完成该步骤，未捕获到独立停留快照"
                          className="text-[10px] text-zinc-400 dark:text-zinc-500"
                        >
                          未捕获
                        </span>
                      ) : bucket?.skipped ? (
                        <span className="text-[10px] text-zinc-400 dark:text-zinc-600">
                          未触发
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-zinc-300 dark:text-zinc-700">
                          —
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Highlighted Per-Round Review Duration Breakdown Strip */}
          {(stepTimings.reviewRounds.length > 0 || stepTimings.totalApiSpanMs !== null) && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/80 px-3 py-2 text-[11px] dark:border-zinc-800 dark:bg-zinc-950/40">
              <span className="font-semibold text-zinc-600 dark:text-zinc-300">
                审核耗时明细：
              </span>

              {stepTimings.reviewRounds.length > 0 ? (
                stepTimings.reviewRounds.map((rr) => {
                  const chipTone =
                    rr.outcomeTone === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : rr.outcomeTone === "warning"
                      ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                      : rr.outcomeTone === "danger"
                      ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                      : "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300";

                  return (
                    <span
                      key={rr.roundNumber}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono font-semibold tabular-nums ${chipTone}`}
                    >
                      {rr.inProgress && (
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                      )}
                      <span>
                        {rr.durationMs !== null
                          ? `第 ${rr.roundNumber} 轮审核：${formatCompactDuration(rr.durationMs)}`
                          : `第 ${rr.roundNumber} 轮`}
                      </span>
                      <span className="font-sans text-[10px] font-medium opacity-85">
                        ({rr.outcomeLabel})
                      </span>
                    </span>
                  );
                })
              ) : (
                <span className="text-zinc-500 dark:text-zinc-400">
                  事后查询无单轮过程快照 · 全流程官方耗时{" "}
                  <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                    {formatCompactDuration(stepTimings.totalApiSpanMs)}
                  </strong>
                  （created → updated）
                </span>
              )}

              {stepTimings.totalUserWaitMs !== null && stepTimings.reviewRounds.length > 0 && (
                <span className="ml-auto font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                  填写/补件停留：{formatCompactDuration(stepTimings.totalUserWaitMs)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Review Mode Heuristic Summary (Non-official inference) */}
        {overallInference && (
          <ReviewModeBadge inference={overallInference} variant="summary" />
        )}

        {/* Human-Friendly Next-Step Advisor */}
        {nextActionAdvice && (
          <div
            className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
              nextActionAdvice.tone === "emerald"
                ? "border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-950/20 dark:text-emerald-200"
                : nextActionAdvice.tone === "rose"
                ? "border-rose-200 bg-rose-50/60 text-rose-900 dark:border-rose-500/25 dark:bg-rose-950/20 dark:text-rose-200"
                : nextActionAdvice.tone === "amber"
                ? "border-amber-200 bg-amber-50/60 text-amber-900 dark:border-amber-500/25 dark:bg-amber-950/20 dark:text-amber-200"
                : nextActionAdvice.tone === "indigo"
                ? "border-indigo-200 bg-indigo-50/60 text-indigo-900 dark:border-indigo-500/25 dark:bg-indigo-950/20 dark:text-indigo-200"
                : nextActionAdvice.tone === "cyan"
                ? "border-cyan-200 bg-cyan-50/60 text-cyan-900 dark:border-cyan-500/25 dark:bg-cyan-950/20 dark:text-cyan-200"
                : "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-300"
            }`}
          >
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 opacity-85" />
            <div className="space-y-0.5">
              <div className="font-semibold">下一步建议：{nextActionAdvice.title}</div>
              <p className="text-[11px] leading-relaxed opacity-90">{nextActionAdvice.detail}</p>
            </div>
          </div>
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
                  {data?.estimatedReviewTime &&
                    estimatedText !== String(data.estimatedReviewTime) && (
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

              {stepTimings.totalApiSpanMs !== null && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    {isTerminalStep
                      ? "官方总耗时 (created→updated)"
                      : "建单至上次变更 (created→updated)"}
                  </dt>
                  <dd className="font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                    {formatCompactDuration(stepTimings.totalApiSpanMs)}
                  </dd>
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
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    {isTerminalStep ? "累计监控时长（已停止）" : "已连续监控时长"}
                  </dt>
                  <dd
                    className={`font-mono font-semibold tabular-nums ${
                      isTerminalStep
                        ? "text-zinc-600 dark:text-zinc-400"
                        : "text-indigo-600 dark:text-indigo-400"
                    }`}
                  >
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

              {theme?.features && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="text-zinc-500 dark:text-zinc-400">活动风控与核验能力</dt>
                  <dd className="flex flex-wrap justify-end gap-1">
                    {theme.features.ssoEnabled && (
                      <span className="rounded bg-cyan-50 px-1.5 py-0.5 text-[10px] font-medium text-cyan-700 ring-1 ring-cyan-200/80 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-500/30">
                        SSO
                      </span>
                    )}
                    {theme.features.emailLoopEnabled && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 ring-1 ring-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30">
                        教育邮箱
                      </span>
                    )}
                    {theme.features.docUploadEnabled && (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">
                        材料上传
                      </span>
                    )}
                    {theme.features.fingerprintEnabled && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 ring-1 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30">
                        设备指纹风控
                      </span>
                    )}
                    {Boolean(theme.excludedOrgCount && theme.excludedOrgCount > 0) && (
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700">
                        黑名单校 {theme.excludedOrgCount}
                      </span>
                    )}
                  </dd>
                </div>
              )}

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

        {/* Submission & Audit Round Tracking Board */}
        {data && (
          <div className="space-y-3.5 rounded-lg border border-zinc-200/90 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-950/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                <ListChecks className="h-3.5 w-3.5 text-indigo-500" />
                <span>提交与审核轮次记录</span>
                <span className="rounded-full bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  {auditHistory.length} 条快照
                </span>
              </div>

              <div className="flex items-center gap-2">
                {auditHistory.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setReverseTimeline((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <ArrowDownUp className="h-3 w-3" />
                    <span>{reverseTimeline ? "倒序（最新在前）" : "正序（第1轮起）"}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Top 4 Compact KPI Badges */}
            {summary && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-zinc-200/90 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/80">
                  <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>累计提交次数</span>
                    <span className="rounded bg-zinc-100 px-1 py-0.2 text-[9px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                      {summary.submissionsSource}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-base font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                    {summary.totalSubmissions}{" "}
                    <span className="font-sans text-xs font-normal text-zinc-400">次</span>
                  </div>
                </div>

                <div className="rounded-lg border border-zinc-200/90 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/80">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">补件次数</div>
                  <div className="mt-1 font-mono text-base font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                    {summary.resubmissions}{" "}
                    <span className="font-sans text-xs font-normal text-zinc-400">次</span>
                  </div>
                </div>

                <div className="rounded-lg border border-zinc-200/90 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/80">
                  <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>累计被拒次数</span>
                    <span className="rounded bg-zinc-100 px-1 py-0.2 text-[9px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                      {summary.rejectionsSource}
                    </span>
                  </div>
                  <div
                    className={`mt-1 font-mono text-base font-bold tabular-nums ${
                      summary.totalRejections > 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    {summary.totalRejections}{" "}
                    <span className="font-sans text-xs font-normal text-zinc-400">次</span>
                  </div>
                </div>

                <div className="rounded-lg border border-zinc-200/90 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/80">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">当前追踪模式</div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold">
                    {isTerminalStep ? (
                      <>
                        <span className="h-2 w-2 rounded-full bg-zinc-400" />
                        <span className="text-zinc-500 dark:text-zinc-400">已终态（停止监控）</span>
                      </>
                    ) : pollIntervalSec > 0 ? (
                      <>
                        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                        <span className="text-emerald-700 dark:text-emerald-400">
                          实时监控中 ({pollIntervalSec}s)
                        </span>
                      </>
                    ) : summary.isPostHoc ? (
                      <>
                        <span className="h-2 w-2 rounded-full bg-zinc-400" />
                        <span className="text-zinc-600 dark:text-zinc-300">事后查询</span>
                      </>
                    ) : (
                      <>
                        <span className="h-2 w-2 rounded-full bg-indigo-500" />
                        <span className="text-indigo-700 dark:text-indigo-300">已建立追踪</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Honest Post-hoc Fallback Notice */}
            {summary?.hasMissingPriorHistory && (
              <div className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-100/80 px-3 py-2.5 text-[11px] leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
                <span>
                  SheerID 公开接口不提供历史审计回溯，仅在提交/补件前开启监控才能记录每一轮的详细拒因与耗时。建议下次新开验证链接后立刻粘贴到此处并开启高频轮询。
                </span>
              </div>
            )}

            {/* Round-by-Round Timeline Events */}
            {displayedAuditEvents.length === 0 ? (
              <div className="rounded-md border border-dashed border-zinc-200 bg-white/70 px-3.5 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
                暂无本地过程快照。开启上方「5秒（抓秒拒推荐）」高频轮询后，每次状态或时间戳变化都会自动记账保存。
              </div>
            ) : (
              <div className="space-y-2.5">
                {displayedAuditEvents.map((event) => {
                  const chronoIdx = auditHistory.findIndex((e) => e.id === event.id);
                  const eventInference = inferForAuditEvent(event, chronoIdx);
                  const isExpanded = Boolean(expandedSnapshotIds[event.id]);
                  const prevStepInfo = event.prevStep ? getStepInfo(event.prevStep) : null;
                  const curStepInfo = getStepInfo(event.currentStep);
                  const eventStartMs = getAuditEventStartMs(event, chronoIdx);
                  const isDirectNonPendingError =
                    (event.eventType === "limit_locked" || event.eventType === "failed") &&
                    event.prevStep !== "pending";
                  const liveElapsed = isDirectNonPendingError
                    ? null
                    : event.inProgress
                    ? Math.max(0, nowMs - eventStartMs)
                    : event.reviewDurationMs;

                  const eventToneBorder =
                    event.eventType === "limit_locked" || event.eventType === "failed"
                      ? "border-rose-200/90 dark:border-rose-500/30"
                      : event.eventType === "rejected" || event.eventType === "fast_rejected"
                      ? "border-amber-200/90 dark:border-amber-500/30"
                      : event.eventType === "approved"
                      ? "border-emerald-200/90 dark:border-emerald-500/30"
                      : "border-zinc-200 dark:border-zinc-800";

                  const combinedCodes = [
                    ...event.rejectionReasons.map((code) => ({ source: "rejectionReasons" as const, code })),
                    ...event.errorIds.map((code) => ({ source: "errorIds" as const, code })),
                  ];

                  return (
                    <div
                      key={event.id}
                      className={`rounded-lg border bg-white p-3.5 dark:bg-zinc-900/80 ${eventToneBorder}`}
                    >
                      {/* Row 1: Round & Event Label + Prominent Duration Pill + Independent Review Mode Badge */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-md bg-zinc-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
                            第 {event.roundNumber} 轮
                          </span>
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {event.eventLabel}
                          </span>
                          {prevStepInfo && (
                            <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                              <span>{prevStepInfo.shortLabel}</span>
                              <ArrowRight className="h-2.5 w-2.5" />
                              <span>{curStepInfo.shortLabel}</span>
                            </span>
                          )}
                          {liveElapsed !== null && (
                            <span
                              title={
                                event.durationSource === "api_updated"
                                  ? "相邻官方 updated 时间差"
                                  : event.inProgress
                                  ? "当前审核实时等待时长"
                                  : "相邻本地观测时间差"
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                                event.eventType === "rejected" ||
                                event.eventType === "fast_rejected"
                                  ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200"
                                  : event.eventType === "approved"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : event.eventType === "limit_locked" ||
                                    event.eventType === "failed"
                                  ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300"
                                  : event.inProgress
                                  ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-300"
                                  : "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                              }`}
                            >
                              <Clock className="h-3 w-3" />
                              <span>
                                {event.eventType === "rejected" ||
                                event.eventType === "fast_rejected" ||
                                event.eventType === "approved" ||
                                event.eventType === "limit_locked" ||
                                event.eventType === "failed" ||
                                event.inProgress
                                  ? `审核耗时 ${formatCompactDuration(liveElapsed)}`
                                  : `本步耗时 ${formatCompactDuration(liveElapsed)}`}
                              </span>
                            </span>
                          )}
                        </div>

                        {eventInference ? (
                          <ReviewModeBadge inference={eventInference} variant="round" />
                        ) : (
                          <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
                            {event.eventType === "submitted"
                              ? "已出结果（见下条）"
                              : "尚未进入审核"}
                          </span>
                        )}
                      </div>

                      {/* Row 2: Official updated timestamp & source */}
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span>
                          官方 updated：
                          <span className="font-mono text-zinc-700 dark:text-zinc-300">
                            {formatTimestamp(event.apiUpdatedMs) ?? "接口未提供"}
                          </span>
                        </span>
                        <span>
                          本地捕获：
                          <span className="font-mono text-zinc-700 dark:text-zinc-300">
                            {formatTimestamp(event.observedAt)}
                          </span>
                        </span>
                        {liveElapsed !== null && (
                          <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
                            计时基准：
                            {event.durationSource === "api_updated"
                              ? "官方时间差"
                              : event.inProgress
                              ? eventStartMs === event.apiUpdatedMs
                                ? "官方 updated 实时计时"
                                : "本地捕获实时计时"
                              : "本地观测差"}
                          </span>
                        )}
                      </div>

                      {/* Row 3: Review inference basis */}
                      {eventInference && (
                        <p className="mt-1.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                          研判依据：{eventInference.reason}
                        </p>
                      )}

                      {/* Row 4: Captured rejectionReasons / errorIds pills with Chinese translation + advice */}
                      {combinedCodes.length > 0 && (
                        <div className="mt-2.5 space-y-1.5">
                          <div className="flex flex-wrap gap-1.5">
                            {combinedCodes.map((entry, idx) => {
                              const resolved = resolveDiagnosticCode(entry.code);
                              const isDanger = resolved.severity === "danger";
                              return (
                                <span
                                  key={`${entry.source}-${entry.code}-${idx}`}
                                  title={resolved.advice}
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] ${
                                    isDanger
                                      ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200"
                                      : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200"
                                  }`}
                                >
                                  <span className="font-semibold">{resolved.title}</span>
                                  <span className="font-mono text-[10px] opacity-80">
                                    {entry.code}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                          <div className="space-y-0.5 pl-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            {combinedCodes.map((entry, idx) => {
                              const resolved = resolveDiagnosticCode(entry.code);
                              return (
                                <div key={`adv-${entry.code}-${idx}`}>
                                  · <span className="font-mono text-[10px]">{entry.code}</span>：{resolved.advice}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Row 5: Expandable Raw JSON Snapshot for this round */}
                      <div className="mt-2.5 border-t border-zinc-100 pt-2 dark:border-zinc-800/80">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSnapshotIds((prev) => ({
                              ...prev,
                              [event.id]: !prev[event.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 transition hover:text-indigo-600 dark:text-zinc-400 dark:hover:text-indigo-400"
                        >
                          <Code2 className="h-3 w-3" />
                          <span>{isExpanded ? "收起当时原始 JSON 快照" : "查看当时原始 JSON 快照"}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>

                        {isExpanded && (
                          <pre className="mt-2 max-h-60 overflow-auto rounded-md bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
                            {JSON.stringify(event.rawPayload, null, 2)}
                          </pre>
                        )}
                      </div>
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

            <button
              type="button"
              onClick={handleCopyDiagnosticBrief}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 active:scale-[0.98] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {copiedBrief ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              <span>{copiedBrief ? "已复制简报" : "复制诊断简报"}</span>
            </button>

            <button
              type="button"
              onClick={handleExportAuditLog}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 active:scale-[0.98] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出完整追踪日志 (JSON)</span>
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
