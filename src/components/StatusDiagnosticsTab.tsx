"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Eraser,
  FileWarning,
  History,
  Layers,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { CountryFlag } from "./CountryFlag";
import { DiagnosticCard } from "./DiagnosticCard";
import { ReviewModeBadge } from "./ReviewModeBadge";
import {
  formatCompactDuration,
  inferReviewMode,
  parseApiTimestampMs,
} from "@/lib/review-inference";
import { getCountryInfo, getStepInfo, formatTimestamp } from "@/lib/sheerid-dictionaries";
import { parseBatchSheerIdInput, parseSheerIdInput } from "@/lib/sheerid-parser";
import {
  buildFallbackResponseFromTrace,
  clearHistory,
  deleteHistoryItem,
  getOrRecordFirstTrackedAt,
  loadHistory,
  loadResponseCacheMap,
  loadTraceMap,
  recordVerificationObservation,
  saveCachedStatusResponse,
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

type HistoryFilter = "all" | "active" | "success" | "error";

interface HistoryStepStyle {
  borderAccent: string;
  cardBg: string;
  badgeClass: string;
  barActiveClass: string;
  stepProgressLabel: string;
  isError: boolean;
  isPending: boolean;
}

function getHistoryStepStyle(stepKey: string | null): HistoryStepStyle {
  const info = getStepInfo(stepKey);
  if (stepKey === "success") {
    return {
      borderAccent: "border-l-emerald-500",
      cardBg: "bg-emerald-50/35 dark:bg-emerald-950/15",
      badgeClass:
        "border-emerald-200 bg-emerald-100/90 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/20 dark:text-emerald-300",
      barActiveClass: "bg-emerald-500",
      stepProgressLabel: "5/5 已通过",
      isError: false,
      isPending: false,
    };
  }
  if (stepKey === "error") {
    return {
      borderAccent: "border-l-rose-500",
      cardBg: "bg-rose-50/35 dark:bg-rose-950/15",
      badgeClass:
        "border-rose-200 bg-rose-100/90 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/20 dark:text-rose-300",
      barActiveClass: "bg-rose-500",
      stepProgressLabel: "异常终止",
      isError: true,
      isPending: false,
    };
  }
  if (stepKey === "pending") {
    return {
      borderAccent: "border-l-indigo-500",
      cardBg: "bg-indigo-50/35 dark:bg-indigo-950/15",
      badgeClass:
        "border-indigo-200 bg-indigo-100/90 text-indigo-800 dark:border-indigo-500/35 dark:bg-indigo-500/20 dark:text-indigo-300",
      barActiveClass: "bg-indigo-500",
      stepProgressLabel: "4/5 审核排队中",
      isError: false,
      isPending: true,
    };
  }
  if (stepKey === "docUpload") {
    return {
      borderAccent: "border-l-amber-500",
      cardBg: "bg-amber-50/40 dark:bg-amber-950/15",
      badgeClass:
        "border-amber-200 bg-amber-100/90 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/20 dark:text-amber-300",
      barActiveClass: "bg-amber-500",
      stepProgressLabel: "3/5 待传/补件",
      isError: false,
      isPending: false,
    };
  }
  if (stepKey === "sso" || stepKey === "emailLoop") {
    return {
      borderAccent: "border-l-cyan-500",
      cardBg: "bg-cyan-50/35 dark:bg-cyan-950/15",
      badgeClass:
        "border-cyan-200 bg-cyan-100/90 text-cyan-800 dark:border-cyan-500/35 dark:bg-cyan-500/20 dark:text-cyan-300",
      barActiveClass: "bg-cyan-500",
      stepProgressLabel: `2/5 ${info.shortLabel}`,
      isError: false,
      isPending: false,
    };
  }
  return {
    borderAccent: "border-l-slate-400 dark:border-l-zinc-500",
    cardBg: "bg-zinc-50/70 dark:bg-zinc-950/40",
    badgeClass:
      "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    barActiveClass: "bg-slate-400 dark:bg-zinc-500",
    stepProgressLabel: `1/5 ${info.shortLabel}`,
    isError: false,
    isPending: false,
  };
}

export function StatusDiagnosticsTab({ onJumpToProgramOrgs }: StatusDiagnosticsTabProps) {
  const [mode, setMode] = useState<"single" | "batch">("single");
  const [singleInput, setSingleInput] = useState("");
  const [batchInput, setBatchInput] = useState("");
  const singleTextareaRef = useRef<HTMLTextAreaElement>(null);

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

  // History filter, background auto-sync & refresh-all state
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [historySearch, setHistorySearch] = useState("");
  const [refreshingAllHistory, setRefreshingAllHistory] = useState(false);
  const [bgAutoSync, setBgAutoSync] = useState(true);
  const bgSyncInFlightRef = useRef(false);
  const historyRef = useRef<TrackingHistoryItem[]>([]);
  const responseCacheRef = useRef<Record<string, StatusProxyResponse>>({});

  // Batch mode state
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchEntries, setBatchEntries] = useState<BatchResultEntry[]>([]);
  const [expandedBatchIds, setExpandedBatchIds] = useState<Record<string, boolean>>({});
  const [batchInvalidLines, setBatchInvalidLines] = useState<string[]>([]);

  // Local history, trace map & instant-switch response cache
  const [history, setHistory] = useState<TrackingHistoryItem[]>([]);
  const [traceMap, setTraceMap] = useState<Record<string, VerificationTraceState>>({});
  const [responseCacheMap, setResponseCacheMap] = useState<Record<string, StatusProxyResponse>>({});
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState("");

  const activeSingleQueryRef = useRef<{
    verificationId: string;
    programId: string | null;
    sourceUrl: string | null;
  } | null>(null);
  const pollInFlightIdRef = useRef<string | null>(null);
  const cachedThemeRef = useRef<StatusProxyResponse["theme"]>(null);
  const queryGenerationRef = useRef(0);
  const [activeTargetId, setActiveTargetId] = useState<string | null>(null);

  useEffect(() => {
    setHistory(loadHistory());
    setTraceMap(loadTraceMap());
    setResponseCacheMap(loadResponseCacheMap());
  }, []);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    responseCacheRef.current = responseCacheMap;
  }, [responseCacheMap]);

  const liveParsedSingle = useMemo(() => parseSheerIdInput(singleInput), [singleInput]);
  const liveParsedBatch = useMemo(() => parseBatchSheerIdInput(batchInput), [batchInput]);

  const fetchStatusForItem = useCallback(
    async (
      verificationId: string,
      programId: string | null,
      options?: { skipTheme?: boolean }
    ): Promise<StatusProxyResponse> => {
      const qs = new URLSearchParams({ verificationId, _t: String(Date.now()) });
      if (programId) qs.set("programId", programId);
      if (options?.skipTheme) qs.set("skipTheme", "1");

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
      const normalizedId = params.verificationId.toLowerCase();
      if (params.silent && pollInFlightIdRef.current === normalizedId) {
        return;
      }
      if (params.silent) {
        pollInFlightIdRef.current = normalizedId;
      } else {
        queryGenerationRef.current += 1;
        setSingleLoading(true);
        setSingleError(null);
        setTerminalToast(null);
        setFlashingTitle(null);
      }

      const requestGen = queryGenerationRef.current;
      const trackedAt = getOrRecordFirstTrackedAt(params.verificationId);
      if (!params.silent) {
        setSingleFirstTrackedAt(trackedAt);
        setSingleSourceUrl(params.sourceUrl);
        activeSingleQueryRef.current = {
          verificationId: params.verificationId,
          programId: params.programId,
          sourceUrl: params.sourceUrl,
        };
        setActiveTargetId(params.verificationId);
      }

      try {
        const canReuseTheme =
          Boolean(params.silent) &&
          cachedThemeRef.current !== null &&
          (!params.programId || cachedThemeRef.current.programId === params.programId);

        const rawRes = await fetchStatusForItem(params.verificationId, params.programId, {
          skipTheme: canReuseTheme,
        });

        const nextTrace = recordVerificationObservation(params.verificationId, rawRes.data);
        if (nextTrace) {
          setTraceMap((prev) => ({
            ...prev,
            [params.verificationId.toLowerCase()]: nextTrace,
          }));
        }

        const nextHistory = upsertHistoryRecord({
          verificationId: params.verificationId,
          programId: rawRes.programId ?? params.programId,
          lastStep: rawRes.data?.currentStep ?? (rawRes.ok ? null : "error"),
          country: rawRes.data?.country ?? rawRes.theme?.countries?.[0] ?? null,
          programName: rawRes.theme?.programName ?? rawRes.theme?.brandName ?? null,
          sourceUrl: params.sourceUrl,
        });
        setHistory(nextHistory);

        // Guard against race conditions: if user switched to another verification while this request was in-flight,
        // do NOT overwrite the currently displayed screen!
        if (
          requestGen !== queryGenerationRef.current ||
          activeSingleQueryRef.current?.verificationId.toLowerCase() !==
            params.verificationId.toLowerCase()
        ) {
          return;
        }

        const mergedTheme = rawRes.theme ?? (canReuseTheme ? cachedThemeRef.current : null);
        if (rawRes.theme) {
          cachedThemeRef.current = rawRes.theme;
        } else if (!params.silent) {
          cachedThemeRef.current = null;
        }

        const res: StatusProxyResponse = { ...rawRes, theme: mergedTheme };
        saveCachedStatusResponse(params.verificationId, res);
        setResponseCacheMap((prev) => ({
          ...prev,
          [params.verificationId.toLowerCase()]: res,
        }));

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
        }
      } finally {
        if (params.silent && pollInFlightIdRef.current === normalizedId) {
          pollInFlightIdRef.current = null;
        }
      }
    },
    [fetchStatusForItem, preferredPollSec]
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

  const runSingleQueryRef = useRef(runSingleQuery);
  useEffect(() => {
    runSingleQueryRef.current = runSingleQuery;
  }, [runSingleQuery]);

  // High-frequency auto-polling effect for single mode (hard-stopped on terminal success/error!)
  const activeStep = singleResult?.data?.currentStep ?? null;
  const isActiveTerminal = activeStep === "success" || activeStep === "error";

  useEffect(() => {
    if (pollIntervalSec <= 0 || mode !== "single" || !activeTargetId || isActiveTerminal) return;

    setCountdown(pollIntervalSec);

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          const target = activeSingleQueryRef.current;
          if (target) {
            void runSingleQueryRef.current({ ...target, silent: true });
          }
          return pollIntervalSec;
        }
        return prev - 1;
      });
    }, 1000);

    // Also refresh immediately when user switches back to this browser tab (only while non-terminal)
    const handleVisible = () => {
      if (document.visibilityState === "visible" && activeSingleQueryRef.current) {
        void runSingleQueryRef.current({ ...activeSingleQueryRef.current, silent: true });
        setCountdown(pollIntervalSec);
      }
    };
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [pollIntervalSec, mode, activeTargetId, isActiveTerminal]);

  const syncBackgroundActiveHistory = useCallback(async () => {
    if (bgSyncInFlightRef.current) return;
    const isMainPollingActive =
      mode === "single" && pollIntervalSec > 0 && Boolean(activeTargetId) && !isActiveTerminal;
    const activeLower = activeTargetId?.toLowerCase() ?? null;

    const targets = historyRef.current.filter((item) => {
      if (item.lastStep === "success" || item.lastStep === "error") return false;
      if (isMainPollingActive && activeLower && item.verificationId.toLowerCase() === activeLower) {
        return false; // Already being polled every 5s in the main panel
      }
      return true;
    });

    if (targets.length === 0) return;
    bgSyncInFlightRef.current = true;

    try {
      let cursor = 0;
      const concurrency = 3;
      const worker = async () => {
        while (cursor < targets.length) {
          const item = targets[cursor++];
          const key = item.verificationId.toLowerCase();
          const res = await fetchStatusForItem(item.verificationId, item.programId, {
            skipTheme: true,
          });
          if (!res.data && !res.ok) continue;

          const existingCached = responseCacheRef.current[key];
          const mergedRes: StatusProxyResponse = {
            ...res,
            theme: res.theme ?? existingCached?.theme ?? null,
          };
          saveCachedStatusResponse(item.verificationId, mergedRes);
          setResponseCacheMap((prev) => ({
            ...prev,
            [key]: mergedRes,
          }));

          const nextTrace = recordVerificationObservation(item.verificationId, res.data);
          if (nextTrace) {
            setTraceMap((prev) => ({
              ...prev,
              [key]: nextTrace,
            }));
          }

          const nextHistory = upsertHistoryRecord({
            verificationId: item.verificationId,
            programId: res.programId ?? item.programId,
            lastStep: res.data?.currentStep ?? (res.ok ? null : "error"),
            country: res.data?.country ?? res.theme?.countries?.[0] ?? null,
            programName: res.theme?.programName ?? res.theme?.brandName ?? null,
            sourceUrl: item.sourceUrl,
          });
          setHistory(nextHistory);

          if (activeSingleQueryRef.current?.verificationId.toLowerCase() === key) {
            setSingleResult(mergedRes);
            setSingleTrace(nextTrace);
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
    } finally {
      bgSyncInFlightRef.current = false;
    }
  }, [fetchStatusForItem, mode, pollIntervalSec, activeTargetId, isActiveTerminal]);

  const syncBackgroundRef = useRef(syncBackgroundActiveHistory);
  useEffect(() => {
    syncBackgroundRef.current = syncBackgroundActiveHistory;
  }, [syncBackgroundActiveHistory]);

  const activeHistoryCount = useMemo(
    () =>
      history.filter((item) => item.lastStep !== "success" && item.lastStep !== "error").length,
    [history]
  );

  // Automatic background sync every 10s for ALL active (non-terminal) history items
  useEffect(() => {
    if (!bgAutoSync || activeHistoryCount === 0) return;

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncBackgroundRef.current();
      }
    }, 10000);

    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        void syncBackgroundRef.current();
      }
    };
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [bgAutoSync, activeHistoryCount]);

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
        saveCachedStatusResponse(entry.verificationId, res);
        setResponseCacheMap((prev) => ({
          ...prev,
          [entry.verificationId.toLowerCase()]: res,
        }));
        if (nextTrace) {
          setTraceMap((prev) => ({
            ...prev,
            [entry.verificationId.toLowerCase()]: nextTrace,
          }));
        }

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

  const handleClearSingleInput = () => {
    setSingleInput("");
    setSingleError(null);
    requestAnimationFrame(() => {
      singleTextareaRef.current?.focus();
    });
  };

  const handlePasteAndDiagnose = async () => {
    setSingleError(null);
    try {
      const clipText = (await navigator.clipboard.readText()).trim();
      if (!clipText) {
        setSingleError("剪贴板为空，请先复制 SheerID 链接或 24 位 ID。");
        singleTextareaRef.current?.focus();
        return;
      }
      setSingleInput(clipText);
      const parsed = parseSheerIdInput(clipText);
      if (!parsed.verificationId) {
        setSingleError("已粘贴剪贴板内容，但未识别到有效 24 位 verificationId。");
        return;
      }
      await runSingleQuery({
        verificationId: parsed.verificationId,
        programId: parsed.programId,
        sourceUrl: parsed.sourceUrl,
      });
    } catch {
      setSingleError("浏览器未授权读取剪贴板，请直接点击输入框按 Ctrl+V 粘贴。");
      singleTextareaRef.current?.focus();
    }
  };

  const handleRefreshAllHistory = async () => {
    // Only refresh active (non-terminal) items — never keep polling already-finished/locked links
    const activeItems = history.filter(
      (item) => item.lastStep !== "success" && item.lastStep !== "error"
    );
    if (activeItems.length === 0 || refreshingAllHistory) return;
    setRefreshingAllHistory(true);
    let cursor = 0;
    const concurrency = 3;

    const worker = async () => {
      while (cursor < activeItems.length) {
        const item = activeItems[cursor++];
        const res = await fetchStatusForItem(item.verificationId, item.programId, {
          skipTheme: true,
        });
        const existingCached = responseCacheMap[item.verificationId.toLowerCase()];
        const mergedRes: StatusProxyResponse = {
          ...res,
          theme: res.theme ?? existingCached?.theme ?? null,
        };
        saveCachedStatusResponse(item.verificationId, mergedRes);
        setResponseCacheMap((prev) => ({
          ...prev,
          [item.verificationId.toLowerCase()]: mergedRes,
        }));
        const nextTrace = recordVerificationObservation(item.verificationId, res.data);
        if (nextTrace) {
          setTraceMap((prev) => ({
            ...prev,
            [item.verificationId.toLowerCase()]: nextTrace,
          }));
        }
        if (
          activeSingleQueryRef.current?.verificationId.toLowerCase() ===
          item.verificationId.toLowerCase()
        ) {
          setSingleResult(mergedRes);
          setSingleTrace(nextTrace);
        }
        const next = upsertHistoryRecord({
          verificationId: item.verificationId,
          programId: res.programId ?? item.programId,
          lastStep: res.data?.currentStep ?? (res.ok ? null : "error"),
          country: res.data?.country ?? res.theme?.countries?.[0] ?? null,
          programName: res.theme?.programName ?? res.theme?.brandName ?? null,
          sourceUrl: item.sourceUrl,
        });
        setHistory(next);
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, activeItems.length) }, worker));
    setRefreshingAllHistory(false);
  };

  const historyCounts = useMemo(() => {
    let success = 0;
    let error = 0;
    let active = 0;
    for (const item of history) {
      if (item.lastStep === "success") success++;
      else if (item.lastStep === "error") error++;
      else active++;
    }
    return { all: history.length, success, error, active };
  }, [history]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return history.filter((item) => {
      if (historyFilter === "success" && item.lastStep !== "success") return false;
      if (historyFilter === "error" && item.lastStep !== "error") return false;
      if (
        historyFilter === "active" &&
        (item.lastStep === "success" || item.lastStep === "error")
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.verificationId.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        (item.programName?.toLowerCase().includes(q) ?? false) ||
        (item.country?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [history, historyFilter, historySearch]);

  const handleSelectHistory = (item: TrackingHistoryItem, forceRefresh = false) => {
    setMode("single");
    setSingleError(null);
    setTerminalToast(null);
    setFlashingTitle(null);

    const displayValue = item.sourceUrl
      ? item.sourceUrl
      : item.programId
      ? `https://services.sheerid.com/verify/${item.programId}/?verificationId=${item.verificationId}`
      : item.verificationId;
    setSingleInput(displayValue);

    const key = item.verificationId.toLowerCase();
    const savedTrace = traceMap[key] ?? null;
    const cachedRes =
      responseCacheMap[key] ?? buildFallbackResponseFromTrace(item, savedTrace);
    const isItemTerminal = item.lastStep === "success" || item.lastStep === "error";

    // Instant 0ms switch using cached snapshot + fixed list position
    queryGenerationRef.current += 1;
    setSingleFirstTrackedAt(item.firstTrackedAt);
    setSingleSourceUrl(item.sourceUrl);
    activeSingleQueryRef.current = {
      verificationId: item.verificationId,
      programId: item.programId,
      sourceUrl: item.sourceUrl,
    };
    setActiveTargetId(item.verificationId);

    if (cachedRes) {
      cachedThemeRef.current = cachedRes.theme;
      setSingleResult(cachedRes);
      setSingleTrace(savedTrace);
      setSingleLoading(false);

      if (isItemTerminal && !forceRefresh) {
        // Terminal item already has complete final snapshot — 0ms instant view, zero redundant fetch
        setPollIntervalSec(0);
        return;
      }

      if (!isItemTerminal) {
        setPollIntervalSec(preferredPollSec);
        setCountdown(preferredPollSec || DEFAULT_POLL_INTERVAL_SEC);
      }

      // Silently revalidate in background (or force refresh when clicking refresh button)
      void runSingleQuery({
        verificationId: item.verificationId,
        programId: item.programId,
        sourceUrl: item.sourceUrl,
        silent: !forceRefresh,
      });
      return;
    }

    // No cached snapshot yet -> fetch normally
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
              <div>
                <textarea
                  ref={singleTextareaRef}
                  rows={3}
                  value={singleInput}
                  onChange={(e) => setSingleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSingleSubmit();
                    }
                  }}
                  placeholder="粘贴 SheerID 链接（如 https://services.sheerid.com/verify/.../?verificationId=...）、Google One 跳转链接或 24 位 verificationId"
                  className="thin-scrollbar w-full resize-none rounded-lg border border-zinc-300 bg-zinc-50/50 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-zinc-900 transition-colors placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-indigo-400 dark:focus:bg-zinc-950"
                />
              </div>

              {/* Live Extracted Preview Pills */}
              {singleInput.trim() && (
                <div className="animate-fade-in flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">智能提取结果：</span>
                  {liveParsedSingle.verificationId ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      verificationId: {liveParsedSingle.verificationId}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                      未检测到 24 位 verificationId
                    </span>
                  )}
                  {liveParsedSingle.programId && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
                      programId: {liveParsedSingle.programId}
                    </span>
                  )}
                </div>
              )}

              {singleError && (
                <div className="animate-fade-in flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{singleError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                  支持 Google One / Spotify / YouTube 等嵌套链接，按 Enter 快速查询
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handlePasteAndDiagnose()}
                    disabled={singleLoading}
                    title="直接读取剪贴板中的新链接并开始诊断"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 active:scale-[0.98] disabled:opacity-50 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <span>粘贴并诊断</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClearSingleInput}
                    disabled={!singleInput && !singleError}
                    title="清空当前链接并自动聚焦输入框"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    <span>清空链接</span>
                  </button>

                  <button
                    type="submit"
                    disabled={singleLoading || !singleInput.trim()}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {singleLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    <span>{singleLoading ? "正在直连 SheerID..." : "开始诊断"}</span>
                  </button>
                </div>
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
            key={singleResult.verificationId}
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

      {/* Right Column: Color-Coded Local Query History with Mini Progress Bars */}
      <aside className="xl:col-span-4">
        <div className="sticky top-20 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-indigo-500" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                本地追踪历史
              </h3>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                {history.length}
              </span>
            </div>
            {history.length > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {historyCounts.active > 0 && (
                  <button
                    type="button"
                    onClick={() => setBgAutoSync((v) => !v)}
                    title={
                      bgAutoSync
                        ? "已开启：所有进行中的记录每 10 秒后台自动更新进度条（点击暂停）"
                        : "已暂停后台自动更新，点击恢复"
                    }
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition active:scale-[0.97] ${
                      bgAutoSync
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "border-zinc-200 bg-zinc-100 text-zinc-500 hover:bg-zinc-200/70 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        bgAutoSync ? "animate-pulse bg-emerald-500" : "bg-zinc-400"
                      }`}
                    />
                    <span>{bgAutoSync ? "自动刷10s" : "已暂停"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRefreshAllHistory()}
                  disabled={refreshingAllHistory || historyCounts.active === 0}
                  title={
                    historyCounts.active === 0
                      ? "所有记录均已到达终态（已通过/已失败），无需继续监控"
                      : `批量刷新 ${historyCounts.active} 条进行中的记录（已自动跳过终态记录）`
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:border-indigo-500/40 dark:hover:text-indigo-300"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${refreshingAllHistory ? "animate-spin" : ""}`}
                  />
                  <span>
                    {refreshingAllHistory
                      ? "刷新中"
                      : historyCounts.active > 0
                      ? `刷新进行中(${historyCounts.active})`
                      : "均已终态"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHistory(clearHistory());
                    setHistoryFilter("all");
                    setHistorySearch("");
                  }}
                  className="text-xs text-zinc-400 transition hover:text-rose-500"
                >
                  清空
                </button>
              </div>
            )}
          </div>

          {/* Color-Coded Status Filter Chips */}
          {history.length > 0 && (
            <div className="mb-3 space-y-2">
              <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setHistoryFilter("all")}
                  className={`rounded-lg border px-2 py-1 font-medium transition active:scale-[0.97] ${
                    historyFilter === "all"
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-400"
                  }`}
                >
                  全部 {historyCounts.all}
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryFilter("active")}
                  className={`rounded-lg border px-2 py-1 font-medium transition active:scale-[0.97] ${
                    historyFilter === "active"
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-amber-200/80 bg-amber-50/70 text-amber-700 hover:bg-amber-100/70 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300"
                  }`}
                >
                  进行 {historyCounts.active}
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryFilter("success")}
                  className={`rounded-lg border px-2 py-1 font-medium transition active:scale-[0.97] ${
                    historyFilter === "success"
                      ? "border-emerald-500 bg-emerald-500 text-white"
                      : "border-emerald-200/80 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300"
                  }`}
                >
                  通过 {historyCounts.success}
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryFilter("error")}
                  className={`rounded-lg border px-2 py-1 font-medium transition active:scale-[0.97] ${
                    historyFilter === "error"
                      ? "border-rose-500 bg-rose-500 text-white"
                      : "border-rose-200/80 bg-rose-50/70 text-rose-700 hover:bg-rose-100/70 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300"
                  }`}
                >
                  失败 {historyCounts.error}
                </button>
              </div>

              {history.length >= 4 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="按备注、ID 或国家筛选..."
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 py-1.5 pl-8 pr-7 text-[11px] text-zinc-800 placeholder:text-zinc-400 focus:border-indigo-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-200"
                  />
                  {historySearch && (
                    <button
                      type="button"
                      onClick={() => setHistorySearch("")}
                      className="absolute right-2 top-1.5 text-zinc-400 hover:text-zinc-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {history.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-200 py-10 text-center text-xs text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              暂无查询记录
              <p className="mt-1 text-[11px]">历史记录仅保存在当前浏览器 localStorage 中</p>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-200 py-8 text-center text-xs text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              当前筛选条件下暂无记录
            </div>
          ) : (
            <div className="thin-scrollbar max-h-[640px] space-y-2.5 overflow-y-auto pr-1">
              {filteredHistory.map((item) => {
                const step = getStepInfo(item.lastStep);
                const style = getHistoryStepStyle(item.lastStep);
                const country = getCountryInfo(item.country);
                const isEditing = editingNoteId === item.verificationId;
                const isActive =
                  mode === "single" &&
                  activeTargetId?.toLowerCase() === item.verificationId.toLowerCase();

                const savedTrace = traceMap[item.verificationId.toLowerCase()] ?? null;
                let historyTimingTag: string | null = null;
                if (savedTrace) {
                  // Find the latest real review round (skipping direct docUpload -> error limit-lock without pending)
                  const realReviewRounds = savedTrace.rounds.filter(
                    (r) => !(r.toStep === "error" && r.fromStep !== "pending")
                  );
                  const lastRound =
                    realReviewRounds.length > 0
                      ? realReviewRounds[realReviewRounds.length - 1]
                      : null;
                  if (lastRound && lastRound.inProgress && item.lastStep === "pending") {
                    historyTimingTag = `第${lastRound.roundNumber}轮审中`;
                  } else if (lastRound && !lastRound.inProgress && lastRound.durationMs !== null) {
                    historyTimingTag = `末轮审 ${formatCompactDuration(lastRound.durationMs)}`;
                  } else if (item.lastStep === "success" || item.lastStep === "error") {
                    const lastEv =
                      savedTrace.auditHistory && savedTrace.auditHistory.length > 0
                        ? savedTrace.auditHistory[savedTrace.auditHistory.length - 1]
                        : null;
                    const createdMs = lastEv?.apiCreatedMs ?? parseApiTimestampMs(lastEv?.rawPayload?.created);
                    const updatedMs = lastEv?.apiUpdatedMs ?? parseApiTimestampMs(lastEv?.rawPayload?.updated);
                    if (createdMs !== null && updatedMs !== null && updatedMs >= createdMs) {
                      historyTimingTag = `总耗时 ${formatCompactDuration(updatedMs - createdMs)}`;
                    }
                  }
                }

                return (
                  <div
                    key={item.verificationId}
                    className={`rounded-lg border border-l-4 p-3 transition-all duration-200 ${
                      style.borderAccent
                    } ${style.cardBg} ${
                      isActive
                        ? "border-indigo-300 shadow-xs ring-2 ring-indigo-500/20 dark:border-indigo-500/50"
                        : "border-zinc-200/90 hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-xs dark:border-zinc-800 dark:hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectHistory(item, false)}
                        className="min-w-0 flex-1 text-left"
                        title="点击立即切换查看该认证记录"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {item.verificationId}
                          </span>
                          {country && (
                            <CountryFlag code={country.code} title={country.nameZh} size="sm" />
                          )}
                          {isActive && (
                            <span className="shrink-0 rounded bg-indigo-600 px-1.5 py-0.2 text-[9px] font-semibold text-white">
                              当前
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${style.badgeClass}`}
                          >
                            {item.lastStep === "success" ? (
                              <CheckCircle2 className="h-2.5 w-2.5" />
                            ) : item.lastStep === "error" ? (
                              <XCircle className="h-2.5 w-2.5" />
                            ) : item.lastStep === "docUpload" ? (
                              <FileWarning className="h-2.5 w-2.5" />
                            ) : (
                              <Clock
                                className={`h-2.5 w-2.5 ${
                                  style.isPending ? "animate-pulse" : ""
                                }`}
                              />
                            )}
                            <span>{step.shortLabel}</span>
                          </span>

                          {item.programName && (
                            <span className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                              {item.programName}
                            </span>
                          )}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleSelectHistory(item, true)}
                          title="强制重新拉取最新状态"
                          className="rounded-md p-1.5 text-zinc-500 transition hover:bg-indigo-100/70 hover:text-indigo-700 active:scale-95 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-300"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistory(deleteHistoryItem(item.verificationId))}
                          title="删除记录"
                          className="rounded-md p-1.5 text-zinc-400 transition hover:bg-rose-100/70 hover:text-rose-600 active:scale-95 dark:hover:bg-rose-500/20 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Mini 5-Step Visual Progress Bar */}
                    <div className="mt-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="text-zinc-500 dark:text-zinc-400">认证进度</span>
                        <div className="flex items-center gap-1.5">
                          {historyTimingTag && (
                            <span className="rounded bg-white/80 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-zinc-900 dark:text-indigo-300 dark:ring-indigo-500/30">
                              {historyTimingTag}
                            </span>
                          )}
                          <span className="font-medium text-zinc-700 dark:text-zinc-300">
                            {style.stepProgressLabel}
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {[0, 1, 2, 3, 4].map((segIdx) => {
                          const isFilled = style.isError
                            ? segIdx === 0
                            : item.lastStep === "success"
                            ? true
                            : step.order >= segIdx;
                          const isCurrentSeg = !style.isError && step.order === segIdx;
                          return (
                            <div
                              key={segIdx}
                              className={`h-1.5 rounded-full transition-all duration-300 ${
                                isFilled
                                  ? `${style.barActiveClass} ${
                                      isCurrentSeg && style.isPending ? "animate-pulse" : ""
                                    }`
                                  : "bg-zinc-200/90 dark:bg-zinc-800"
                              }`}
                            />
                          );
                        })}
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
                          className="group flex w-full items-center gap-1.5 text-left text-[11px] text-zinc-500 transition hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                        >
                          <Pencil className="h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100" />
                          <span className="truncate font-medium">
                            {item.note ? item.note : "添加备注标签..."}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-400 dark:text-zinc-500">
                      <span>首查：{formatTimestamp(item.firstTrackedAt)?.slice(5)}</span>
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
