import { parseApiTimestampMs } from "./review-inference";
import type {
  TrackingHistoryItem,
  VerificationRawResponse,
  VerificationRoundRecord,
  VerificationSnapshot,
  VerificationTraceState,
} from "./sheerid-types";

const HISTORY_KEY = "sheerid_diag_history_v1";
const FIRST_TRACKED_KEY = "sheerid_diag_first_tracked_v1";
const TRACES_KEY = "sheerid_diag_traces_v1";
const MAX_HISTORY = 50;
const MAX_TRACES = 60;
const MAX_SNAPSHOTS_PER_TRACE = 80;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadHistory(): TrackingHistoryItem[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: TrackingHistoryItem[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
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

  const next = [
    updated,
    ...current.filter(
      (item) => item.verificationId.toLowerCase() !== params.verificationId.toLowerCase()
    ),
  ].slice(0, MAX_HISTORY);

  saveHistory(next);
  return next;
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

function normalizeReasons(data: VerificationRawResponse): string[] {
  if (!Array.isArray(data.rejectionReasons)) return [];
  return data.rejectionReasons
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        return String(item.code || item.reason || item.message || "").trim();
      }
      return "";
    })
    .filter(Boolean);
}

function normalizeErrors(data: VerificationRawResponse): string[] {
  if (!Array.isArray(data.errorIds)) return [];
  return data.errorIds.map((e) => String(e).trim()).filter(Boolean);
}

function loadAllTraces(): Record<string, VerificationTraceState> {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(TRACES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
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

export function loadVerificationTrace(verificationId: string): VerificationTraceState | null {
  const map = loadAllTraces();
  return map[verificationId.toLowerCase()] ?? null;
}

/**
 * Records a real API observation into localStorage and updates round-by-round
 * review records whenever state transitions or rejection counts advance.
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
  const existing = map[key];

  const step = data.currentStep;
  const rejCount =
    typeof data.docUploadRejectionCount === "number" ? data.docUploadRejectionCount : null;
  const reasons = normalizeReasons(data);
  const errors = normalizeErrors(data);
  const apiUpdatedMs = parseApiTimestampMs(data.updated);

  const snapshot: VerificationSnapshot = {
    observedAt: nowMs,
    step,
    docUploadRejectionCount: rejCount,
    rejectionReasons: reasons,
    errorIds: errors,
  };

  const trace: VerificationTraceState = existing
    ? {
        ...existing,
        lastObservedAt: nowMs,
        snapshots: [...existing.snapshots],
        rounds: existing.rounds.map((r) => ({ ...r })),
      }
    : {
        verificationId,
        firstObservedAt: nowMs,
        lastObservedAt: nowMs,
        snapshots: [],
        rounds: [],
      };

  const prevSnap = trace.snapshots.length > 0 ? trace.snapshots[trace.snapshots.length - 1] : null;
  const prevStep = prevSnap?.step ?? null;
  const prevRejCount = prevSnap?.docUploadRejectionCount ?? 0;
  const curRejCount = rejCount ?? 0;

  const reasonsChanged =
    prevSnap !== null &&
    JSON.stringify(prevSnap.rejectionReasons) !== JSON.stringify(reasons);
  const stateChanged =
    !prevSnap ||
    prevStep !== step ||
    curRejCount !== prevRejCount ||
    reasonsChanged ||
    JSON.stringify(prevSnap.errorIds) !== JSON.stringify(errors);

  if (stateChanged) {
    trace.snapshots.push(snapshot);
    if (trace.snapshots.length > MAX_SNAPSHOTS_PER_TRACE) {
      trace.snapshots = trace.snapshots.slice(-MAX_SNAPSHOTS_PER_TRACE);
    }
  }

  const activeRound =
    trace.rounds.length > 0 && trace.rounds[trace.rounds.length - 1].inProgress
      ? trace.rounds[trace.rounds.length - 1]
      : null;

  // Transition logic for round-by-round records:
  if (step === "pending") {
    if (!activeRound) {
      // Starting a new review round in pending
      const useApiStart = !prevSnap && apiUpdatedMs !== null && apiUpdatedMs <= nowMs;
      const startedAt = useApiStart ? apiUpdatedMs! : nowMs;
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
        startedFromApiTimestamp: useApiStart,
      });
    } else {
      // Still pending; update live errorIds if any
      activeRound.errorIds = errors;
    }
  } else if (activeRound) {
    // Active pending round just reached an outcome (success / docUpload rejection / error / sso)
    activeRound.endedAt = nowMs;
    activeRound.durationMs = Math.max(0, nowMs - activeRound.startedAt);
    activeRound.toStep = step;
    activeRound.inProgress = false;
    activeRound.rejectionReasons = reasons;
    activeRound.errorIds = errors;
  } else if (prevSnap && stateChanged) {
    // Direct state transitions observed between two live checks (without catching intermediate `pending`)
    const sawDocBefore = trace.snapshots.some(
      (s) => s.step === "docUpload" || s.step === "pending"
    );

    if (step === "success") {
      trace.rounds.push({
        roundNumber: trace.rounds.length + 1,
        startedAt: prevSnap.observedAt,
        endedAt: nowMs,
        durationMs: Math.max(0, nowMs - prevSnap.observedAt),
        fromStep: prevSnap.step,
        toStep: "success",
        inProgress: false,
        sawDocUpload: sawDocBefore || prevSnap.step === "docUpload",
        rejectionReasons: [],
        errorIds: [],
      });
    } else if (step === "error") {
      trace.rounds.push({
        roundNumber: trace.rounds.length + 1,
        startedAt: prevSnap.observedAt,
        endedAt: nowMs,
        durationMs: Math.max(0, nowMs - prevSnap.observedAt),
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
      (curRejCount > prevRejCount || (reasonsChanged && reasons.length > 0))
    ) {
      // User uploaded a document and got rejected before the next poll saw `pending`
      trace.rounds.push({
        roundNumber: trace.rounds.length + 1,
        startedAt: prevSnap.observedAt,
        endedAt: nowMs,
        durationMs: Math.max(0, nowMs - prevSnap.observedAt),
        fromStep: "docUpload",
        toStep: "docUpload",
        inProgress: false,
        sawDocUpload: true,
        rejectionReasons: reasons,
        errorIds: errors,
      });
    }
  }

  map[key] = trace;
  saveAllTraces(map);
  return trace;
}
