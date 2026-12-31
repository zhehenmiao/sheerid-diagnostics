"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BellRing,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Layers,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { CountryFlag } from "./CountryFlag";
import { DiagnosticCard } from "./DiagnosticCard";
import { ReviewModeBadge } from "./ReviewModeBadge";
import { inferReviewMode } from "@/lib/review-inference";
import { getCountryInfo, getStepInfo, formatTimestamp } from "@/lib/sheerid-dictionaries";
import { parseBatchSheerIdInput, parseSheerIdInput } from "@/lib/sheerid-parser";
import {
  clearHistory,
  deleteHistoryItem,
  getOrRecordFirstTrackedAt,
  loadHistory,
  recordVerificationObservation,
  updateHistoryNote,
  upsertHistoryRecord,
} from "@/lib/storage";
import type {
  StatusProxyResponse,
  TrackingHistoryItem,
  VerificationTraceState,
} from "@/lib/sheerid-types";

interface StatusDiagnosticsTabProps {
  onJumpToProgramOrgs: (payload: { programId?: string | null; orgSearchUrl?: string | null }) => void;
}

interface BatchResultEntry {
  verificationId: string;
  programId: string | null;
  sourceUrl: string | null;
  firstTrackedAt: number;
  loading: boolean;
  result: StatusProxyResponse | null;
  trace: VerificationTraceState | null;
}

const DEFAULT_POLL_INTERVAL_SEC = 5;

export function StatusDiagnosticsTab({ onJumpToProgramOrgs }: StatusDiagnosticsTabProps) {
  const [mode, setMode] = useState<"single" | "batch">("single");
  const [singleInput, setSingleInput] = useState("");
  const [batchInput, setBatchInput] = useState("");

  // Single mode state
  const [singleLoading, setSingleLoading] = useState(false);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [singleResult, setSingleResult] = useState<StatusProxyResponse | null>(null);
  const [singleTrace, setSingleTrace] = useState<VerificationTraceState | null>(null);
  const [singleFirstTrackedAt, setSingleFirstTrackedAt] = useState<number>(() => Date.now());
  const [singleSourceUrl, setSingleSourceUrl] = useState<string | null>(null);
  const [pollIntervalSec, setPollIntervalSec] = useState<number>(DEFAULT_POLL_INTERVAL_SEC);
  const [preferredPollSec, setPreferredPollSec] = useState<number>(DEFAULT_POLL_INTERVAL_SEC);
  const [countdown, setCountdown] = useState<number>(DEFAULT_POLL_INTERVAL_SEC);
  const [terminalToast, setTerminalToast] = useState<{
    tone: "success" | "danger";
    message: string;
  } | null>(null);
  const [flashingTitle, setFlashingTitle] = useState<string | null>(null);

  // Batch mode state
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchEntries, setBatchEntries] = useState<BatchResultEntry[]>([]);
  const [expandedBatchIds, setExpandedBatchIds] = useState<Record<string, boolean>>({});
  const [batchInvalidLines, setBatchInvalidLines] = useState<string[]>([]);

  // Local history state
  const [history, setHistory] = useState<TrackingHistoryItem[]>([]);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState("");

  const activeSingleQueryRef = useRef<{
    verificationId: string;
    programId: string | null;
    sourceUrl: string | null;
  } | null>(null);

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const liveParsedSingle = useMemo(() => parseSheerIdInput(singleInput), [singleInput]);
  const liveParsedBatch = useMemo(() => parseBatchSheerIdInput(batchInput), [batchInput]);

  const fetchStatusForItem = useCallback(
    async (verificationId: string, programId: string | null): Promise<StatusProxyResponse> => {
      const qs = new URLSearchParams({ verificationId });
      if (programId) qs.set("programId", programId);

      try {
        const res = await fetch(`/api/sheerid/status?${qs.toString()}`, {
          cache: "no-store",
        });
        const payload = (await res.json()) as StatusProxyResponse;
        return payload;
      } catch (err) {
        return {
          ok: false,
          httpStatus: 0,
          verificationId,
          programId,
          fetchedAt: new Date().toISOString(),
          upstreamUrl: "",
          data: null,
          theme: null,
          errorType: "NETWORK_ERROR",
          errorMessage:
            err instanceof Error
              ? `无法连接到本地代理接口：${err.message}`
              : "无法连接到本地代理接口，请检查网络或服务端状态。",
        };
      }
    },
    []
  );

  const runSingleQuery = useCallback(
    async (params: {
      verificationId: string;
      programId: string | null;
      sourceUrl: string | null;
      silent?: boolean;
    }) => {
      if (!params.silent) {
        setSingleLoading(true);
        setSingleError(null);
      }

      const trackedAt = getOrRecordFirstTrackedAt(params.verificationId);
      setSingleFirstTrackedAt(trackedAt);
      setSingleSourceUrl(params.sourceUrl);
      activeSingleQueryRef.current = {
        verificationId: params.verificationId,
        programId: params.programId,
        sourceUrl: params.sourceUrl,
      };

      const res = await fetchStatusForItem(params.verificationId, params.programId);
      const nextTrace = recordVerificationObservation(params.verificationId, res.data);
      const step = res.data?.currentStep ?? null;
      const isTerminal = step === "success" || step === "error";

      setSingleResult(res);
      setSingleTrace(nextTrace);
      setSingleLoading(false);

      if (isTerminal) {
        setPollIntervalSec(0);
        if (params.silent) {
          const isSuccess = step === "success";
          const toastMsg = isSuccess
            ? "验证已通过（success）！已自动停止轮询并保留全部追踪记录。"
            : "验证进入失败终态（error）！已自动停止轮询并锁定全部历史快照。";
          setTerminalToast({ tone: isSuccess ? "success" : "danger", message: toastMsg });
          setFlashingTitle(isSuccess ? "【✅ 已通过】SheerID 诊断平台" : "【⚠️ 终态失败】SheerID 诊断平台");
        }
      } else if (!params.silent) {
        const nextInterval = res.ok ? preferredPollSec : 0;
        setPollIntervalSec(nextInterval);
        setCountdown(nextInterval || DEFAULT_POLL_INTERVAL_SEC);
      } else {
        setCountdown(pollIntervalSec || DEFAULT_POLL_INTERVAL_SEC);
      }

      const nextHistory = upsertHistoryRecord({
        verificationId: params.verificationId,
        programId: res.programId ?? params.programId,
        lastStep: res.data?.currentStep ?? (res.ok ? null : "error"),
        country: res.data?.country ?? res.theme?.countries?.[0] ?? null,
        programName: res.theme?.programName ?? res.theme?.brandName ?? null,
        sourceUrl: params.sourceUrl,
      });
      setHistory(nextHistory);
    },
    [fetchStatusForItem, pollIntervalSec, preferredPollSec]
  );

  const handleSingleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSingleError(null);

    const parsed = parseSheerIdInput(singleInput);
    if (!parsed.verificationId) {
      setSingleError(
        "未能识别有效的 24 位十六进制 verificationId。请粘贴完整 SheerID 链接、商家跳转链接或 24 位 ID。"
      );
      return;
    }

    await runSingleQuery({
      verificationId: parsed.verificationId,
      programId: parsed.programId,
      sourceUrl: parsed.sourceUrl,
    });
  };

  // High-frequency auto-polling effect for single mode
  useEffect(() => {
    if (pollIntervalSec <= 0 || mode !== "single" || !activeSingleQueryRef.current) return;

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          const target = activeSingleQueryRef.current;
          if (target) {
            void runSingleQuery({ ...target, silent: true });
          }
          return pollIntervalSec;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [pollIntervalSec, mode, runSingleQuery]);

  // Browser tab title flashing when polling hits terminal state (stops automatically on focus/click)
  useEffect(() => {
    if (!flashingTitle) return;
    const originalTitle = document.title;
    let toggled = false;

    const flashTimer = setInterval(() => {
      toggled = !toggled;
      document.title = toggled ? flashingTitle : originalTitle;
    }, 900);

    const stopFlashing = () => {
      setFlashingTitle(null);
      document.title = originalTitle;
    };

    window.addEventListener("focus", stopFlashing);
    window.addEventListener("pointerdown", stopFlashing, { once: true });

    return () => {
      clearInterval(flashTimer);
      window.removeEventListener("focus", stopFlashing);
      window.removeEventListener("pointerdown", stopFlashing);
      document.title = originalTitle;
    };
  }, [flashingTitle]);

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedList = parseBatchSheerIdInput(batchInput);
    const valid = parsedList.filter((item) => Boolean(item.verificationId));
    const invalid = parsedList.filter((item) => !item.verificationId).map((i) => i.raw);
    setBatchInvalidLines(invalid);

    if (valid.length === 0) {
      setBatchEntries([]);
      return;
    }

    setBatchLoading(true);
    const initialEntries: BatchResultEntry[] = valid.map((item) => ({
      verificationId: item.verificationId!,
      programId: item.programId,
      sourceUrl: item.sourceUrl,
      firstTrackedAt: getOrRecordFirstTrackedAt(item.verificationId!),
      loading: true,
      result: null,
      trace: null,
    }));
    setBatchEntries(initialEntries);
    setExpandedBatchIds({});

    // Controlled concurrency (4 at a time) to avoid SheerID 429 rate limits
    const concurrency = 4;
    let cursor = 0;

    const worker = async () => {
      while (cursor < initialEntries.length) {
        const index = cursor++;
        const entry = initialEntries[index];
        const res = await fetchStatusForItem(entry.verificationId, entry.programId);
        const nextTrace = recordVerificationObservation(entry.verificationId, res.data);

        setBatchEntries((prev) =>
          prev.map((item, idx) =>
            idx === index ? { ...item, loading: false, result: res, trace: nextTrace } : item
          )
        );

        const nextHistory = upsertHistoryRecord({
          verificationId: entry.verificationId,
          programId: res.programId ?? entry.programId,
          lastStep: res.data?.currentStep ?? (res.ok ? null : "error"),
          country: res.data?.country ?? res.theme?.countries?.[0] ?? null,
          programName: res.theme?.programName ?? res.theme?.brandName ?? null,
          sourceUrl: entry.sourceUrl,
        });
        setHistory(nextHistory);
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, initialEntries.length) }, worker));
    setBatchLoading(false);
  };

  const handleRecheckHistory = (item: TrackingHistoryItem) => {
    setMode("single");
    const displayValue = item.sourceUrl
      ? item.sourceUrl
      : item.programId
      ? `https://services.sheerid.com/verify/${item.programId}/?verificationId=${item.verificationId}`
      : item.verificationId;
    setSingleInput(displayValue);
    void runSingleQuery({
      verificationId: item.verificationId,
      programId: item.programId,
      sourceUrl: item.sourceUrl,
    });
  };

  const handleSaveNote = (verificationId: string) => {
    setHistory(updateHistoryNote(verificationId, editingNoteValue.trim()));
    setEditingNoteId(null);
    setEditingNoteValue("");
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Main Diagnostic Workspace */}
      <div className="space-y-6 xl:col-span-8">
        {/* Input Card */}
        <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                认证链接进度查询与失败诊断
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                粘贴任意 SheerID 验证链接、Google One 跳转链接或 24 位 verificationId，实时直连官方接口
              </p>
            </div>

            {/* Mode Switcher */}
            <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-700 dark:bg-zinc-800/80">
              <button
                type="button"
                onClick={() => setMode("single")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  mode === "single"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>单条深度诊断</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("batch");
                  setPollIntervalSec(0);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  mode === "batch"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>多条批量查询</span>
              </button>
            </div>
          </div>

          {mode === "single" ? (
            <form onSubmit={handleSingleSubmit} className="space-y-3">
              <div className="relative">
                <textarea
                  rows={2}
                  value={singleInput}
                  onChange={(e) => setSingleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSingleSubmit();
                    }
                  }}
                  placeholder="例如：https://services.sheerid.com/verify/67c8c14f5f17a83b745e3f82/?verificationId=67f1a2b3c4d5e6f708192a3b 或直接粘贴 24 位 verificationId"
                  className="w-full resize-none rounded-lg border border-zinc-300 bg-zinc-50/50 px-3.5 py-2.5 pr-10 font-mono text-xs text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-indigo-400 dark:focus:bg-zinc-950"
                />
                {singleInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSingleInput("");
                      setSingleError(null);
                    }}
                    className="absolute right-2.5 top-2.5 rounded p-1 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    title="清空输入"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Live Extracted Preview Pills */}
              {singleInput.trim() && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">智能提取结果：</span>
                  {liveParsedSingle.verificationId ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                      verificationId: {liveParsedSingle.verificationId}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                      未检测到 24 位 verificationId
                    </span>
                  )}
                  {liveParsedSingle.programId && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
                      programId: {liveParsedSingle.programId}
                    </span>
                  )}
                </div>
              )}

              {singleError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{singleError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                  支持 Google One / Spotify / YouTube 等带跳转参数的嵌套 URL，按 Enter 快速查询
                </span>
                <button
                  type="submit"
                  disabled={singleLoading || !singleInput.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {singleLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  <span>{singleLoading ? "正在直连 SheerID..." : "开始诊断"}</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleBatchSubmit} className="space-y-3">
              <textarea
                rows={5}
                value={batchInput}
                onChange={(e) => setBatchInput(e.target.value)}
                placeholder={"每行粘贴一个链接或 24 位 verificationId，例如：\nhttps://services.sheerid.com/verify/67c8c14f5f17a83b745e3f82/?verificationId=...\n67f1a2b3c4d5e6f708192a3b"}
                className="w-full rounded-lg border border-zinc-300 bg-zinc-50/50 p-3.5 font-mono text-xs text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-indigo-400 dark:focus:bg-zinc-950"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  已识别{" "}
                  <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                    {liveParsedBatch.filter((i) => i.verificationId).length}
                  </strong>{" "}
                  条有效验证 ID（自动去重，4 并发限速保护）
                </span>
                <div className="flex items-center gap-2">
                  {batchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setBatchInput("");
                        setBatchEntries([]);
                        setBatchInvalidLines([]);
                      }}
                      className="rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      清空
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={batchLoading || liveParsedBatch.filter((i) => i.verificationId).length === 0}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {batchLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Layers className="h-3.5 w-3.5" />
                    )}
                    <span>{batchLoading ? "批量查询中..." : "开始批量查询"}</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>

        {/* Single Result Area */}
        {mode === "single" && singleLoading && !singleResult && (
          <div className="animate-pulse space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/90">
            <div className="flex items-center justify-between">
              <div className="h-6 w-48 rounded-full bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-6 w-32 rounded-md bg-zinc-200 dark:bg-zinc-800" />
            </div>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-800" />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="h-36 rounded-lg bg-zinc-100 dark:bg-zinc-800/60" />
              <div className="h-36 rounded-lg bg-zinc-100 dark:bg-zinc-800/60" />
            </div>
          </div>
        )}

        {mode === "single" && terminalToast && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-sm ${
              terminalToast.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-200"
                : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 shrink-0" />
              <span>{terminalToast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setTerminalToast(null);
                setFlashingTitle(null);
              }}
              className="rounded p-1 opacity-70 hover:opacity-100"
              title="关闭通知"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {mode === "single" && singleResult && (
          <DiagnosticCard
            result={singleResult}
            firstTrackedAt={singleFirstTrackedAt}
            trace={singleTrace}
            sourceUrl={singleSourceUrl}
            isRefreshing={singleLoading}
            pollIntervalSec={pollIntervalSec}
            pollCountdownSec={countdown}
            onRefresh={() => {
              if (activeSingleQueryRef.current) {
                void runSingleQuery(activeSingleQueryRef.current);
              }
            }}
            onChangePollInterval={(nextSec) => {
              setPollIntervalSec(nextSec);
              setPreferredPollSec(nextSec);
              if (nextSec > 0) setCountdown(nextSec);
            }}
            onJumpToProgramOrgs={onJumpToProgramOrgs}
          />
        )}

        {/* Batch Results Area */}
        {mode === "batch" && batchInvalidLines.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            以下 {batchInvalidLines.length} 行未能提取出 24 位 verificationId，已自动跳过：
            <ul className="mt-1 list-disc pl-4 font-mono">
              {batchInvalidLines.slice(0, 5).map((line, i) => (
                <li key={i} className="truncate">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}

        {mode === "batch" && batchEntries.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>
                批量诊断结果（已完成 {batchEntries.filter((e) => !e.loading).length} /{" "}
                {batchEntries.length}）
              </span>
              <button
                type="button"
                onClick={() => {
                  const allExpanded = batchEntries.every(
                    (e) => expandedBatchIds[e.verificationId]
                  );
                  const next: Record<string, boolean> = {};
                  if (!allExpanded) {
                    batchEntries.forEach((e) => {
                      next[e.verificationId] = true;
                    });
                  }
                  setExpandedBatchIds(next);
                }}
                className="text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {batchEntries.every((e) => expandedBatchIds[e.verificationId])
                  ? "全部折叠"
                  : "全部展开详情"}
              </button>
            </div>

            {batchEntries.map((entry) => {
              const step = getStepInfo(
                entry.result?.data?.currentStep ?? (entry.result?.ok ? null : "error")
              );
              const country = getCountryInfo(entry.result?.data?.country);
              const expanded = Boolean(expandedBatchIds[entry.verificationId]);
              const issueCount =
                (entry.result?.data?.rejectionReasons?.length ?? 0) +
                (entry.result?.data?.errorIds?.length ?? 0);
              const batchInference = entry.result?.data
                ? inferReviewMode(null, entry.result.data, {
                    snapshots: entry.trace?.snapshots,
                    rounds: entry.trace?.rounds,
                    firstTrackedAt: entry.firstTrackedAt,
                  })
                : null;

              return (
                <div
                  key={entry.verificationId}
                  className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/90"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedBatchIds((prev) => ({
                        ...prev,
                        [entry.verificationId]: !prev[entry.verificationId],
                      }))
                    }
                    className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                        {entry.verificationId}
                      </span>
                      {entry.loading ? (
                        <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          查询中...
                        </span>
                      ) : (
                        <>
                          <span className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-xs font-medium text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                            {step.label}
                          </span>
                          {country && (
                            <span className="inline-flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
                              <CountryFlag code={country.code} title={country.nameZh} size="sm" />
                              <span className="font-mono">{country.code}</span>
                            </span>
                          )}
                          {batchInference && (
                            <ReviewModeBadge inference={batchInference} variant="pill" />
                          )}
                          {issueCount > 0 && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                              {issueCount} 项错误/被拒
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-zinc-400">
                      {entry.result && (
                        <span className="font-mono">HTTP {entry.result.httpStatus}</span>
                      )}
                      {expanded ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </div>
                  </button>

                  {expanded && entry.result && (
                    <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
                      <DiagnosticCard
                        result={entry.result}
                        firstTrackedAt={entry.firstTrackedAt}
                        trace={entry.trace}
                        sourceUrl={entry.sourceUrl}
                        compact
                        onJumpToProgramOrgs={onJumpToProgramOrgs}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Column: Local Query History */}
      <aside className="xl:col-span-4">
        <div className="sticky top-20 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-indigo-500" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                本地追踪历史
              </h3>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                {history.length}
              </span>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory(clearHistory())}
                className="text-xs text-zinc-400 transition hover:text-rose-500"
              >
                清空
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-200 py-10 text-center text-xs text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              暂无查询记录
              <p className="mt-1 text-[11px]">历史记录仅保存在当前浏览器 localStorage 中</p>
            </div>
          ) : (
            <div className="max-h-[620px] space-y-2.5 overflow-y-auto pr-1">
              {history.map((item) => {
                const step = getStepInfo(item.lastStep);
                const country = getCountryInfo(item.country);
                const isEditing = editingNoteId === item.verificationId;

                return (
                  <div
                    key={item.verificationId}
                    className="rounded-lg border border-zinc-200/80 bg-zinc-50/60 p-3 transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950/40 dark:hover:border-zinc-700"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-mono text-xs font-medium text-zinc-800 dark:text-zinc-200">
                            {item.verificationId}
                          </span>
                          {country && (
                            <CountryFlag code={country.code} title={country.nameZh} size="sm" />
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 shadow-2xs ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-700">
                            {step.shortLabel}
                          </span>
                          {item.programName && (
                            <span className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                              {item.programName}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleRecheckHistory(item)}
                          title="一键复查"
                          className="rounded-md p-1.5 text-zinc-500 transition hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-400"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistory(deleteHistoryItem(item.verificationId))}
                          title="删除记录"
                          className="rounded-md p-1.5 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Custom Note Editor */}
                    <div className="mt-2">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingNoteValue}
                            onChange={(e) => setEditingNoteValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleSaveNote(item.verificationId);
                              if (e.key === "Escape") setEditingNoteId(null);
                            }}
                            placeholder="输入备注标签（如：Google One 菲区主号）"
                            autoFocus
                            className="flex-1 rounded border border-indigo-400 bg-white px-2 py-1 text-xs text-zinc-900 focus:outline-none dark:bg-zinc-900 dark:text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveNote(item.verificationId)}
                            className="rounded bg-indigo-600 p-1 text-white hover:bg-indigo-500"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(item.verificationId);
                            setEditingNoteValue(item.note);
                          }}
                          className="group flex w-full items-center gap-1.5 text-left text-[11px] text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                        >
                          <Pencil className="h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100" />
                          <span className="truncate">
                            {item.note ? item.note : "添加备注标签..."}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-400 dark:text-zinc-500">
                      <span>首查：{formatTimestamp(item.firstTrackedAt)}</span>
                      <span>最近：{formatTimestamp(item.lastCheckedAt)?.slice(5)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
