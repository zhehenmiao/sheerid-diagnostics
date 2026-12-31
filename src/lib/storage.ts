import { parseApiTimestampMs } from "./review-inference";
import { getStepInfo } from "./sheerid-dictionaries";
import type {
  AuditEventType,
  AuditHistoryEvent,
  AuditSummaryStats,
  MetricSourceTag,
  StatusProxyResponse,
  TrackingHistoryItem,
  VerificationRawResponse,
  VerificationSnapshot,
  VerificationTraceState,
} from "./sheerid-types";

const HISTORY_KEY = "sheerid_diag_history_v1";
const FIRST_TRACKED_KEY = "sheerid_diag_first_tracked_v1";
const TRACES_KEY = "sheerid_diag_traces_v1";
const RESPONSES_KEY = "sheerid_diag_responses_v1";
const MAX_HISTORY = 50;
const MAX_TRACES = 60;
const MAX_RESPONSES = 60;
const MAX_SNAPSHOTS_PER_TRACE = 80;
const MAX_AUDIT_EVENTS_PER_TRACE = 60;

const LIMIT_LOCK_ERROR_IDS = new Set([
  "docReviewLimitExceeded",
  "verificationLimitExceeded",
]);

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function sortHistoryByFirstTracked(items: TrackingHistoryItem[]): TrackingHistoryItem[] {
  return [...items].sort((a, b) => {
    const diff = (b.firstTrackedAt ?? 0) - (a.firstTrackedAt ?? 0);
    if (diff !== 0) return diff;
    return a.verificationId.localeCompare(b.verificationId);
  });
}

export function loadHistory(): TrackingHistoryItem[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? sortHistoryByFirstTracked(parsed) : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: TrackingHistoryItem[]): void {
  if (!isBrowser()) return;
  try {
    const sorted = sortHistoryByFirstTracked(items).slice(0, MAX_HISTORY);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(sorted));
  } catch {
    // ignore quota errors
  }
}

export function getOrRecordFirstTrackedAt(verificationId: string): number {
  const now = Date.now();
  if (!isBrowser()) return now;

  try {
    const raw = window.localStorage.getItem(FIRST_TRACKED_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    const existing = map[verificationId];
    if (typeof existing === "number" && existing > 0) {
      return existing;
    }
    map[verificationId] = now;
    window.localStorage.setItem(FIRST_TRACKED_KEY, JSON.stringify(map));
    return now;
  } catch {
    return now;
  }
}

export function upsertHistoryRecord(params: {
  verificationId: string;
  programId: string | null;
  lastStep: string | null;
  country: string | null;
  programName: string | null;
  sourceUrl: string | null;
}): TrackingHistoryItem[] {
  const current = loadHistory();
  const firstTrackedAt = getOrRecordFirstTrackedAt(params.verificationId);
  const now = Date.now();
  const existingIdx = current.findIndex(
    (item) => item.verificationId.toLowerCase() === params.verificationId.toLowerCase()
  );

  const existing = existingIdx >= 0 ? current[existingIdx] : null;
  const updated: TrackingHistoryItem = {
    verificationId: params.verificationId,
    programId: params.programId ?? existing?.programId ?? null,
    note: existing?.note ?? "",
    firstTrackedAt: existing?.firstTrackedAt ?? firstTrackedAt,
    lastCheckedAt: now,
    lastStep: params.lastStep ?? existing?.lastStep ?? null,
    country: params.country ?? existing?.country ?? null,
    programName: params.programName ?? existing?.programName ?? null,
    sourceUrl: params.sourceUrl ?? existing?.sourceUrl ?? null,
  };

  // Update existing item in-place without jumping it to the top; keep fixed sort by firstTrackedAt descending
  const next =
    existingIdx >= 0
      ? current.map((item, idx) => (idx === existingIdx ? updated : item))
      : [updated, ...current];

  const sorted = sortHistoryByFirstTracked(next).slice(0, MAX_HISTORY);
  saveHistory(sorted);
  return sorted;
}

export function updateHistoryNote(verificationId: string, note: string): TrackingHistoryItem[] {
  const current = loadHistory();
  const next = current.map((item) =>
    item.verificationId.toLowerCase() === verificationId.toLowerCase()
      ? { ...item, note }
      : item
  );
  saveHistory(next);
  return next;
}

export function deleteHistoryItem(verificationId: string): TrackingHistoryItem[] {
  const current = loadHistory();
  const next = current.filter(
    (item) => item.verificationId.toLowerCase() !== verificationId.toLowerCase()
  );
  saveHistory(next);
  return next;
}

export function clearHistory(): TrackingHistoryItem[] {
  saveHistory([]);
  return [];
}

/**
 * Defensively extracts native rejection count from either `docUploadRejectionCount`
 * or `rejectionCount`.
 */
export function extractNativeRejectionCount(data: VerificationRawResponse): number | null {
  if (typeof data.docUploadRejectionCount === "number" && Number.isFinite(data.docUploadRejectionCount)) {
    return data.docUploadRejectionCount;
  }
  if (typeof data.rejectionCount === "number" && Number.isFinite(data.rejectionCount)) {
    return data.rejectionCount;
  }
  return null;
}

/**
 * Defensively extracts and deduplicates rejection reasons from both
 * `rejectionReasons` and `docUploadRejectionReasons`.
 */
export function extractNativeRejectionReasons(data: VerificationRawResponse): string[] {
  const rawList = [
    ...(Array.isArray(data.rejectionReasons) ? data.rejectionReasons : []),
    ...(Array.isArray(data.docUploadRejectionReasons) ? data.docUploadRejectionReasons : []),
  ];

  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    let code = "";
    if (typeof item === "string") {
      code = item.trim();
    } else if (item && typeof item === "object") {
      code = String(item.code || item.reason || item.message || "").trim();
    }
    if (code && !seen.has(code)) {
      seen.add(code);
      out.push(code);
    }
  }
  return out;
}

export function extractNativeErrorIds(data: VerificationRawResponse): string[] {
  if (!Array.isArray(data.errorIds)) return [];
  return Array.from(
    new Set(data.errorIds.map((e) => String(e).trim()).filter(Boolean))
  );
}

function hasLimitLockError(errorIds: string[]): boolean {
  return errorIds.some((e) => {
    for (const k of LIMIT_LOCK_ERROR_IDS) {
      if (e.toLowerCase() === k.toLowerCase()) return true;
    }
    return false;
  });
}

function computeAuditSummary(
  auditHistory: AuditHistoryEvent[],
  latestStep: string,
  latestApiRejCount: number | null,
  latestReasons: string[],
  latestErrorIds: string[]
): AuditSummaryStats {
  // Highest native API rejection count ever observed across snapshots
  let maxApiRej: number | null = latestApiRejCount;
  for (const ev of auditHistory) {
    if (ev.docUploadRejectionCount !== null) {
      maxApiRej =
        maxApiRej === null
          ? ev.docUploadRejectionCount
          : Math.max(maxApiRej, ev.docUploadRejectionCount);
    }
  }

  // Local submission events: entering pending + fast_rejected in docUpload (submitted & rejected between polls)
  const pendingEntries = auditHistory.filter(
    (ev) => ev.eventType === "submitted" || (ev.eventType === "initial_observed" && ev.currentStep === "pending")
  ).length;
  const fastRejects = auditHistory.filter((ev) => ev.eventType === "fast_rejected").length;
  const localSubmissions = pendingEntries + fastRejects;

  // Local rejection events captured
  const localRejections = auditHistory.filter(
    (ev) =>
      ev.eventType === "rejected" ||
      ev.eventType === "fast_rejected" ||
      (ev.eventType === "limit_locked" && ev.prevStep === "pending")
  ).length;

  const isCurrentlyPending = latestStep === "pending";
  const apiImpliedSubmissions =
    maxApiRej !== null ? maxApiRej + (isCurrentlyPending ? 1 : 0) : 0;

  let totalSubmissions = Math.max(localSubmissions, apiImpliedSubmissions);
  // If we observed terminal success via docUpload (or error after pending) without pending counted
  if (totalSubmissions === 0 && latestStep === "docUpload" && latestReasons.length > 0) {
    totalSubmissions = 1;
  }

  const submissionsSource: MetricSourceTag =
    maxApiRej !== null && apiImpliedSubmissions > localSubmissions
      ? "接口原生"
      : maxApiRej !== null && localSubmissions > 0
      ? "接口+本地"
      : "本地追踪";

  const totalRejections = Math.max(
    maxApiRej ?? 0,
    localRejections,
    latestStep === "docUpload" && latestReasons.length > 0 ? 1 : 0
  );

  const rejectionsSource: MetricSourceTag =
    maxApiRej !== null && maxApiRej >= localRejections
      ? localRejections > 0
        ? "接口+本地"
        : "接口原生"
      : "本地追踪";

  const resubmissions = totalSubmissions > 1 ? totalSubmissions - 1 : 0;

  const onlyOneEvent = auditHistory.length <= 1;
  const isAlreadyTerminalOnFirstSight =
    onlyOneEvent && (latestStep === "error" || latestStep === "success");
  const isAlreadyRejectedWithoutPriorHistory =
    onlyOneEvent &&
    ((maxApiRej !== null && maxApiRej > 0) ||
      (latestStep === "docUpload" && latestReasons.length > 0) ||
      hasLimitLockError(latestErrorIds));

  const hasMissingPriorHistory =
    isAlreadyTerminalOnFirstSight ||
    isAlreadyRejectedWithoutPriorHistory ||
    (maxApiRej !== null && maxApiRej > localRejections && auditHistory.length <= 1);

  return {
    totalSubmissions,
    submissionsSource,
    resubmissions,
    totalRejections,
    rejectionsSource,
    apiRejectionCount: maxApiRej,
    localRejectionCount: localRejections,
    isPostHoc: isAlreadyTerminalOnFirstSight || isAlreadyRejectedWithoutPriorHistory,
    hasMissingPriorHistory,
  };
}

/**
 * Pure state-machine transition function (also directly unit-testable without DOM/localStorage).
 */
export function computeNextTraceState(
  existing: VerificationTraceState | null,
  verificationId: string,
  data: VerificationRawResponse,
  nowMs: number = Date.now()
): VerificationTraceState {
  const step = data.currentStep ?? "unknown";
  const rejCount = extractNativeRejectionCount(data);
  const reasons = extractNativeRejectionReasons(data);
  const errors = extractNativeErrorIds(data);
  const apiCreatedMs = parseApiTimestampMs(data.created);
  const apiUpdatedMs = parseApiTimestampMs(data.updated);

  // Safely hydrate older stored traces that predate auditHistory/summary
  const trace: VerificationTraceState = existing
    ? {
        ...existing,
        lastObservedAt: nowMs,
        snapshots: [...(existing.snapshots ?? [])],
        rounds: (existing.rounds ?? []).map((r) => ({ ...r })),
        auditHistory: (existing.auditHistory ?? []).map((e) => ({ ...e })),
        summary: existing.summary ?? {
          totalSubmissions: 0,
          submissionsSource: "本地追踪",
          resubmissions: 0,
          totalRejections: 0,
          rejectionsSource: "本地追踪",
          apiRejectionCount: null,
          localRejectionCount: 0,
          isPostHoc: false,
          hasMissingPriorHistory: false,
        },
      }
    : {
        verificationId,
        firstObservedAt: nowMs,
        lastObservedAt: nowMs,
        snapshots: [],
        rounds: [],
        auditHistory: [],
        summary: {
          totalSubmissions: 0,
          submissionsSource: "本地追踪",
          resubmissions: 0,
          totalRejections: 0,
          rejectionsSource: "本地追踪",
          apiRejectionCount: null,
          localRejectionCount: 0,
          isPostHoc: false,
          hasMissingPriorHistory: false,
        },
      };

  const prevSnap = trace.snapshots.length > 0 ? trace.snapshots[trace.snapshots.length - 1] : null;
  const prevEvent =
    trace.auditHistory.length > 0 ? trace.auditHistory[trace.auditHistory.length - 1] : null;

  const prevStep = prevSnap?.step ?? prevEvent?.currentStep ?? null;
  const prevRejCount = prevSnap?.docUploadRejectionCount ?? prevEvent?.docUploadRejectionCount ?? null;
  const prevUpdatedMs = prevSnap?.apiUpdatedMs ?? prevEvent?.apiUpdatedMs ?? null;

  const stepChanged = prevStep !== null && prevStep !== step;
  const updatedChanged =
    prevUpdatedMs !== null && apiUpdatedMs !== null && apiUpdatedMs !== prevUpdatedMs;
  const rejCountIncreased =
    rejCount !== null && (prevRejCount === null ? rejCount > 0 : rejCount > prevRejCount);
  const reasonsChanged =
    prevSnap !== null &&
    JSON.stringify(prevSnap.rejectionReasons) !== JSON.stringify(reasons);
  const errorsChanged =
    prevSnap !== null && JSON.stringify(prevSnap.errorIds) !== JSON.stringify(errors);

  const isFirstObservation = prevSnap === null || prevEvent === null;
  const shouldRecordChange =
    isFirstObservation ||
    stepChanged ||
    updatedChanged ||
    rejCountIncreased ||
    reasonsChanged ||
    errorsChanged;

  const snapshot: VerificationSnapshot = {
    observedAt: nowMs,
    step,
    docUploadRejectionCount: rejCount,
    rejectionReasons: reasons,
    errorIds: errors,
    apiUpdatedMs,
  };

  if (shouldRecordChange) {
    trace.snapshots.push(snapshot);
    if (trace.snapshots.length > MAX_SNAPSHOTS_PER_TRACE) {
      trace.snapshots = trace.snapshots.slice(-MAX_SNAPSHOTS_PER_TRACE);
    }
  }

  // Helper: compute elapsed review duration between previous event and now
  const computeElapsedFromPrev = (): {
    ms: number | null;
    source: "api_updated" | "local_observed" | null;
  } => {
    if (!prevEvent) return { ms: null, source: null };
    if (
      prevEvent.apiUpdatedMs !== null &&
      apiUpdatedMs !== null &&
      apiUpdatedMs > prevEvent.apiUpdatedMs
    ) {
      return { ms: apiUpdatedMs - prevEvent.apiUpdatedMs, source: "api_updated" };
    }
    return { ms: Math.max(0, nowMs - prevEvent.observedAt), source: "local_observed" };
  };

  // --- Update `rounds` (for round-level review mode inference) ---
  const activeRound =
    trace.rounds.length > 0 && trace.rounds[trace.rounds.length - 1].inProgress
      ? trace.rounds[trace.rounds.length - 1]
      : null;

  let closedRoundDurationMs: number | null = null;
  let closedRoundDurationSource: "api_updated" | "local_observed" | null = null;

  if (step === "pending") {
    // Only trust SheerID's `updated` as this round's start timestamp if it STRICTLY advanced
    // beyond the previous observation's `updated` (SheerID often freezes `updated` after Round 1!).
    const apiUpdatedStrictlyAdvanced =
      apiUpdatedMs !== null &&
      apiUpdatedMs <= nowMs &&
      (prevUpdatedMs === null || apiUpdatedMs > prevUpdatedMs);

    if (!activeRound) {
      const startedAt = apiUpdatedStrictlyAdvanced ? apiUpdatedMs! : nowMs;
      trace.rounds.push({
        roundNumber: trace.rounds.length + 1,
        startedAt,
        endedAt: null,
        durationMs: null,
        fromStep: "pending",
        toStep: null,
        inProgress: true,
        sawDocUpload: true,
        rejectionReasons: [],
        errorIds: errors,
        startedFromApiTimestamp: apiUpdatedStrictlyAdvanced,
      });
    } else {
      // Auto-repair polluted Round 2+ activeRound whose startedAt accidentally reused an earlier round's frozen apiUpdatedMs
      const priorRound =
        trace.rounds.length > 1 ? trace.rounds[trace.rounds.length - 2] : null;
      const pollutedByFrozenUpdated =
        priorRound !== null &&
        activeRound.startedFromApiTimestamp &&
        activeRound.startedAt <= (priorRound.endedAt ?? priorRound.startedAt);

      if (pollutedByFrozenUpdated) {
        const repairTime =
          prevEvent && prevEvent.currentStep === "pending" ? prevEvent.observedAt : nowMs;
        activeRound.startedAt = repairTime;
        activeRound.startedFromApiTimestamp = false;
      }
      activeRound.errorIds = errors;
    }
  } else if (activeRound) {
    const apiEndedAdvanced =
      apiUpdatedMs !== null && apiUpdatedMs > activeRound.startedAt;
    activeRound.endedAt = apiEndedAdvanced ? apiUpdatedMs! : nowMs;
    activeRound.durationMs = Math.max(0, activeRound.endedAt - activeRound.startedAt);
    activeRound.toStep = step;
    activeRound.inProgress = false;
    activeRound.rejectionReasons = reasons;
    activeRound.errorIds = errors;

    closedRoundDurationMs = activeRound.durationMs;
    closedRoundDurationSource =
      apiEndedAdvanced && activeRound.startedFromApiTimestamp
        ? "api_updated"
        : "local_observed";
  } else if (prevSnap && shouldRecordChange) {
    const sawDocBefore = trace.snapshots.some(
      (s) => s.step === "docUpload" || s.step === "pending"
    );
    const elapsed = computeElapsedFromPrev();
    const useApiBounds = elapsed.source === "api_updated" && prevEvent?.apiUpdatedMs !== null && apiUpdatedMs !== null;
    const boundStart = useApiBounds ? prevEvent!.apiUpdatedMs! : prevSnap.observedAt;
    const boundEnd = useApiBounds ? apiUpdatedMs! : nowMs;

    if (step === "success") {
      trace.rounds.push({
        roundNumber: trace.rounds.length + 1,
        startedAt: boundStart,
        endedAt: boundEnd,
        durationMs: elapsed.ms ?? Math.max(0, boundEnd - boundStart),
        fromStep: prevSnap.step,
        toStep: "success",
        inProgress: false,
        sawDocUpload: sawDocBefore || prevSnap.step === "docUpload",
        rejectionReasons: [],
        errorIds: [],
      });
    } else if (step === "error") {
      // Transitioning directly from docUpload/collect -> error (without observing `pending`)
      // means `elapsed` includes user document-preparation wait time, NOT SheerID review time!
      // Record durationMs as null so we never mislabel user wait time as "审核耗时".
      trace.rounds.push({
        roundNumber: trace.rounds.length + 1,
        startedAt: nowMs,
        endedAt: nowMs,
        durationMs: null,
        fromStep: prevSnap.step,
        toStep: "error",
        inProgress: false,
        sawDocUpload: sawDocBefore || prevSnap.step === "docUpload",
        rejectionReasons: reasons,
        errorIds: errors,
      });
    } else if (
      step === "docUpload" &&
      prevSnap.step === "docUpload" &&
      (updatedChanged || rejCountIncreased || (reasonsChanged && reasons.length > 0))
    ) {
      // Fast OCR auto-reject occurred between two poll cycles!
      trace.rounds.push({
        roundNumber: trace.rounds.length + 1,
        startedAt: boundStart,
        endedAt: boundEnd,
        durationMs: elapsed.ms ?? Math.max(0, boundEnd - boundStart),
        fromStep: "docUpload",
        toStep: "docUpload",
        inProgress: false,
        sawDocUpload: true,
        rejectionReasons: reasons,
        errorIds: errors,
      });
    }
  }

  // --- Append to `auditHistory` when a state change / new observation occurred ---
  if (shouldRecordChange) {
    // Mark any prior pending audit event as no longer inProgress once we leave pending
    if (prevEvent?.inProgress && step !== "pending") {
      prevEvent.inProgress = false;
    }

    const priorSubmissions = trace.auditHistory.filter(
      (e) =>
        e.eventType === "submitted" ||
        e.eventType === "fast_rejected" ||
        (e.eventType === "initial_observed" && e.currentStep === "pending")
    ).length;
    const priorRejections = trace.auditHistory.filter(
      (e) => e.eventType === "rejected" || e.eventType === "fast_rejected"
    ).length;

    let eventType: AuditEventType = "step_changed";
    let eventLabel = "";
    let roundNumber = Math.max(1, trace.rounds.length || 1);
    let reviewDurationMs: number | null = null;
    let durationSource: "api_updated" | "local_observed" | null = null;
    let inProgress = false;

    const elapsed = computeElapsedFromPrev();

    if (isFirstObservation) {
      if (step === "pending") {
        eventType = "submitted";
        const num = Math.max(1, (rejCount ?? 0) + 1);
        roundNumber = num;
        eventLabel = num === 1 ? "第 1 次提交审核（排队中）" : `第 ${num - 1} 次补件提交（排队中）`;
        inProgress = true;
      } else if (step === "error" && hasLimitLockError(errors)) {
        eventType = "limit_locked";
        roundNumber = Math.max(1, rejCount ?? 1);
        eventLabel = "达到审核/验证上限锁死";
      } else if (step === "error") {
        eventType = "failed";
        eventLabel = "首次查询已处于失败终态";
      } else if (step === "success") {
        eventType = "approved";
        eventLabel = "首次查询已验证通过";
      } else {
        eventType = "initial_observed";
        eventLabel =
          step === "docUpload" && (reasons.length > 0 || (rejCount ?? 0) > 0)
            ? `首次追踪：已处于补件状态（已拒 ${Math.max(1, rejCount ?? 1)} 次）`
            : `首次建立追踪（${getStepInfo(step).shortLabel}）`;
      }
    } else if (step === "pending") {
      eventType = "submitted";
      const subIdx = Math.max(priorSubmissions + 1, (rejCount ?? 0) + 1);
      roundNumber = subIdx;
      eventLabel =
        subIdx === 1 ? "第 1 次提交审核" : `第 ${subIdx - 1} 次补件提交审核`;
      inProgress = true;
    } else if (step === "docUpload" && prevStep === "pending") {
      eventType = "rejected";
      const rejIdx = Math.max(priorRejections + 1, rejCount ?? 1);
      roundNumber = rejIdx;
      eventLabel =
        rejIdx === 1 ? "第 1 次被拒，要求补件" : `第 ${rejIdx - 1} 次补件被拒，要求重新上传`;
      reviewDurationMs = closedRoundDurationMs ?? elapsed.ms;
      durationSource = closedRoundDurationSource ?? elapsed.source;
    } else if (
      step === "docUpload" &&
      prevStep === "docUpload" &&
      (updatedChanged || rejCountIncreased || reasonsChanged)
    ) {
      eventType = "fast_rejected";
      const rejIdx = Math.max(priorRejections + 1, rejCount ?? priorRejections + 1);
      roundNumber = rejIdx;
      eventLabel =
        rejIdx === 1
          ? "第 1 次疑似极速机审秒拒（间隔内打回）"
          : `第 ${rejIdx - 1} 次补件疑似极速机审秒拒`;
      reviewDurationMs = elapsed.ms;
      durationSource = elapsed.source;
    } else if (step === "success") {
      eventType = "approved";
      roundNumber = Math.max(1, priorSubmissions || trace.rounds.length || 1);
      eventLabel =
        priorSubmissions > 1 ? `第 ${priorSubmissions - 1} 次补件审核通过` : "验证已通过";
      reviewDurationMs = closedRoundDurationMs ?? elapsed.ms;
      durationSource = closedRoundDurationSource ?? elapsed.source;
    } else if (step === "error" && hasLimitLockError(errors)) {
      eventType = "limit_locked";
      roundNumber = Math.max(1, priorRejections + 1, rejCount ?? 1);
      eventLabel = "达到上限锁死（无法继续补件）";
      // Only attribute review duration when coming directly out of `pending`;
      // if coming from `docUpload`, elapsed time was user prep time, not review time.
      reviewDurationMs = prevStep === "pending" ? closedRoundDurationMs ?? elapsed.ms : null;
      durationSource = prevStep === "pending" ? closedRoundDurationSource ?? elapsed.source : null;
    } else if (step === "error") {
      eventType = "failed";
      roundNumber = Math.max(1, trace.rounds.length || 1);
      eventLabel = "验证异常失败";
      reviewDurationMs = prevStep === "pending" ? closedRoundDurationMs ?? elapsed.ms : null;
      durationSource = prevStep === "pending" ? closedRoundDurationSource ?? elapsed.source : null;
    } else {
      eventType = "step_changed";
      eventLabel = `状态流转：${getStepInfo(prevStep).shortLabel} → ${getStepInfo(step).shortLabel}`;
      reviewDurationMs = elapsed.ms;
      durationSource = elapsed.source;
    }

    const sawDocUpload =
      step === "docUpload" ||
      step === "pending" ||
      prevStep === "docUpload" ||
      prevStep === "pending" ||
      trace.snapshots.some((s) => s.step === "docUpload" || s.step === "pending");

    const newEvent: AuditHistoryEvent = {
      id: `${nowMs}-${trace.auditHistory.length + 1}`,
      roundNumber,
      eventType,
      eventLabel,
      observedAt: nowMs,
      apiCreatedMs,
      apiUpdatedMs,
      prevStep,
      currentStep: step,
      docUploadRejectionCount: rejCount,
      rejectionReasons: reasons,
      errorIds: errors,
      reviewDurationMs,
      durationSource,
      useApiUpdatedAsStart:
        apiUpdatedMs !== null &&
        apiUpdatedMs <= nowMs &&
        (prevUpdatedMs === null || apiUpdatedMs > prevUpdatedMs),
      inProgress,
      sawDocUpload,
      rawPayload: data,
    };

    trace.auditHistory.push(newEvent);
    if (trace.auditHistory.length > MAX_AUDIT_EVENTS_PER_TRACE) {
      trace.auditHistory = trace.auditHistory.slice(-MAX_AUDIT_EVENTS_PER_TRACE);
    }
  }

  trace.summary = computeAuditSummary(
    trace.auditHistory,
    step,
    rejCount,
    reasons,
    errors
  );

  return trace;
}

function repairPollutedRounds(trace: VerificationTraceState): VerificationTraceState {
  if (!Array.isArray(trace.rounds) || trace.rounds.length === 0) return trace;
  const auditEvents = Array.isArray(trace.auditHistory) ? trace.auditHistory : [];
  let changed = false;

  const repairedRounds = trace.rounds.map((r, idx) => {
    const matchingSubmit = auditEvents.find(
      (ev) => ev.roundNumber === r.roundNumber && ev.eventType === "submitted"
    );
    const matchingOutcome = auditEvents.find(
      (ev) =>
        ev.roundNumber === r.roundNumber &&
        ev.reviewDurationMs !== null &&
        (ev.eventType === "rejected" ||
          ev.eventType === "fast_rejected" ||
          ev.eventType === "approved")
    );

    // Case 1 (Round 1): detect if `startedAt` was polluted by an earlier non-pending step's frozen `apiUpdatedMs`
    if (idx === 0 && r.startedFromApiTimestamp && matchingSubmit) {
      const submitIdx = auditEvents.indexOf(matchingSubmit);
      const priorEventHasSameUpdated =
        submitIdx > 0 &&
        auditEvents
          .slice(0, submitIdx)
          .some((ev) => ev.apiUpdatedMs !== null && ev.apiUpdatedMs === r.startedAt);

      if (priorEventHasSameUpdated) {
        changed = true;
        if (r.inProgress) {
          return {
            ...r,
            startedAt: matchingSubmit.observedAt,
            startedFromApiTimestamp: false,
          };
        }
        const endMs = matchingOutcome?.observedAt ?? r.endedAt ?? matchingSubmit.observedAt;
        return {
          ...r,
          startedAt: matchingSubmit.observedAt,
          endedAt: endMs,
          durationMs: Math.max(0, endMs - matchingSubmit.observedAt),
          startedFromApiTimestamp: false,
        };
      }
    }

    // Case 2 (Round 2+): detect if `startedAt` reused an earlier round's frozen timestamp
    if (idx === 0) return r;
    const prev = trace.rounds[idx - 1];
    const prevBoundary = prev.endedAt ?? prev.startedAt;
    const polluted = r.startedAt <= prevBoundary && r.toStep !== "error";

    if (!polluted) return r;

    if (matchingOutcome && matchingOutcome.reviewDurationMs !== null) {
      changed = true;
      const endMs = matchingOutcome.observedAt;
      const startMs = matchingSubmit
        ? matchingSubmit.observedAt
        : Math.max(prevBoundary, endMs - matchingOutcome.reviewDurationMs);
      return {
        ...r,
        startedAt: startMs,
        endedAt: endMs,
        durationMs: matchingOutcome.reviewDurationMs,
        startedFromApiTimestamp: false,
      };
    }
    if (r.inProgress && matchingSubmit) {
      changed = true;
      return {
        ...r,
        startedAt: matchingSubmit.observedAt,
        startedFromApiTimestamp: false,
      };
    }
    return r;
  });

  return changed ? { ...trace, rounds: repairedRounds } : trace;
}

function loadAllTraces(): Record<string, VerificationTraceState> {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(TRACES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const repaired: Record<string, VerificationTraceState> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === "object") {
        repaired[k] = repairPollutedRounds(v as VerificationTraceState);
      }
    }
    return repaired;
  } catch {
    return {};
  }
}

function saveAllTraces(map: Record<string, VerificationTraceState>): void {
  if (!isBrowser()) return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].lastObservedAt - a[1].lastObservedAt)
      .slice(0, MAX_TRACES);
    window.localStorage.setItem(TRACES_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota errors
  }
}

export function loadTraceMap(): Record<string, VerificationTraceState> {
  return loadAllTraces();
}

export function loadResponseCacheMap(): Record<string, StatusProxyResponse> {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(RESPONSES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCachedStatusResponse(
  verificationId: string,
  response: StatusProxyResponse
): void {
  if (!isBrowser()) return;
  try {
    const map = loadResponseCacheMap();
    map[verificationId.toLowerCase()] = response;
    const entries = Object.entries(map)
      .sort(
        (a, b) =>
          (Date.parse(b[1].fetchedAt) || 0) - (Date.parse(a[1].fetchedAt) || 0)
      )
      .slice(0, MAX_RESPONSES);
    window.localStorage.setItem(RESPONSES_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota errors
  }
}

export function buildFallbackResponseFromTrace(
  item: TrackingHistoryItem,
  trace: VerificationTraceState | null
): StatusProxyResponse | null {
  if (!trace || !Array.isArray(trace.auditHistory) || trace.auditHistory.length === 0) {
    return null;
  }
  const latestEv = trace.auditHistory[trace.auditHistory.length - 1];
  if (!latestEv?.rawPayload) return null;
  return {
    ok: true,
    httpStatus: 200,
    verificationId: item.verificationId,
    programId: item.programId,
    fetchedAt: new Date(latestEv.observedAt).toISOString(),
    upstreamUrl: `https://services.sheerid.com/rest/v2/verification/${item.verificationId}`,
    data: latestEv.rawPayload,
    theme: null,
  };
}

export function loadVerificationTrace(verificationId: string): VerificationTraceState | null {
  const map = loadAllTraces();
  return map[verificationId.toLowerCase()] ?? null;
}

/**
 * Records a real API observation into localStorage and updates round-by-round
 * auditHistory, rounds, and KPI summary statistics.
 */
export function recordVerificationObservation(
  verificationId: string,
  data: VerificationRawResponse | null,
  nowMs: number = Date.now()
): VerificationTraceState | null {
  if (!data || !data.currentStep) {
    return loadVerificationTrace(verificationId);
  }

  const key = verificationId.toLowerCase();
  const map = loadAllTraces();
  const existing = map[key] ?? null;

  const nextTrace = repairPollutedRounds(
    computeNextTraceState(existing, verificationId, data, nowMs)
  );
  map[key] = nextTrace;
  saveAllTraces(map);
  return nextTrace;
}
