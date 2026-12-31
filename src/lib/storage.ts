import type { TrackingHistoryItem } from "./sheerid-types";

const HISTORY_KEY = "sheerid_diag_history_v1";
const FIRST_TRACKED_KEY = "sheerid_diag_first_tracked_v1";
const MAX_HISTORY = 50;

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
