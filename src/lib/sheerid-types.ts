export interface VerificationRawResponse {
  verificationId?: string | null;
  currentStep?: string | null;
  errorIds?: string[];
  rejectionReasons?: Array<string | { code?: string; reason?: string; message?: string }>;
  segment?: string | null;
  subSegment?: string | null;
  locale?: string | null;
  country?: string | null;
  created?: string | number | null;
  updated?: string | number | null;
  estimatedReviewTime?: string | number | null;
  maxReviewTime?: string | number | null;
  docUploadRejectionCount?: number | null;
  docUploadRedirectCount?: number | null;
  rewardCode?: string | null;
  redirectUrl?: string | null;
  submissionUrl?: string | null;
  systemErrorMessage?: string | null;
  errorDetailId?: string | null;
  programId?: string | null;
  organization?: {
    id?: number | string;
    name?: string;
    country?: string;
    type?: string;
  } | null;
  [key: string]: unknown;
}

export interface ProgramThemeMeta {
  programId: string;
  programName: string | null;
  brandName: string | null;
  countries: string[];
  orgSearchUrl: string | null;
  orgSearchParams: {
    accountId: string | null;
    tags: string[];
    types: string[];
    countries: string[];
  } | null;
  raw?: Record<string, unknown>;
}

export interface StatusProxyResponse {
  ok: boolean;
  httpStatus: number;
  verificationId: string;
  programId: string | null;
  fetchedAt: string;
  upstreamUrl: string;
  data: VerificationRawResponse | null;
  theme: ProgramThemeMeta | null;
  errorType?: "NOT_FOUND" | "RATE_LIMITED" | "UPSTREAM_ERROR" | "NETWORK_ERROR" | "INVALID_INPUT";
  errorMessage?: string;
}

export interface SheerIdOrganization {
  id: number | string;
  idExtended?: string;
  name: string;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  type?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  [key: string]: unknown;
}

export interface OrgsProxyResponse {
  ok: boolean;
  httpStatus: number;
  fetchedAt: string;
  upstreamUrl: string;
  mode: "global" | "program";
  organizations: SheerIdOrganization[];
  appliedParams: {
    name: string;
    country: string[];
    type: string[];
    tags: string[];
    accountId: string | null;
  };
  errorType?: "RATE_LIMITED" | "UPSTREAM_ERROR" | "NETWORK_ERROR" | "INVALID_INPUT" | "WHITELIST_BLOCKED";
  errorMessage?: string;
}

export interface ProgramProxyResponse {
  ok: boolean;
  httpStatus: number;
  fetchedAt: string;
  upstreamUrl: string;
  meta: ProgramThemeMeta | null;
  errorMessage?: string;
}

export interface ExtractedSheerIdInput {
  raw: string;
  verificationId: string | null;
  programId: string | null;
  orgSearchUrl: string | null;
  sourceUrl: string | null;
}

export interface TrackingHistoryItem {
  verificationId: string;
  programId: string | null;
  note: string;
  firstTrackedAt: number;
  lastCheckedAt: number;
  lastStep: string | null;
  country: string | null;
  programName: string | null;
  sourceUrl: string | null;
}

export interface VerificationSnapshot {
  observedAt: number;
  step: string;
  docUploadRejectionCount: number | null;
  rejectionReasons: string[];
  errorIds: string[];
}

export interface VerificationRoundRecord {
  roundNumber: number;
  startedAt: number;
  endedAt: number | null;
  durationMs: number | null;
  fromStep: string;
  toStep: string | null;
  inProgress: boolean;
  sawDocUpload: boolean;
  rejectionReasons: string[];
  errorIds: string[];
  /** True when start time came from SheerID's own timestamp rather than live observation */
  startedFromApiTimestamp?: boolean;
}

export interface VerificationTraceState {
  verificationId: string;
  firstObservedAt: number;
  lastObservedAt: number;
  snapshots: VerificationSnapshot[];
  rounds: VerificationRoundRecord[];
}

export type ReviewInferenceType =
  | "auto_instant"
  | "auto_rule"
  | "auto_ml"
  | "uncertain"
  | "manual"
  | "manual_queue"
  | "posthoc_auto"
  | "posthoc_manual"
  | "pending_observing"
  | "not_started";

export type ConfidenceLevel = "极高" | "高" | "中高" | "中" | "低";

export interface ReviewInferenceResult {
  label: string;
  type: ReviewInferenceType;
  confidence: ConfidenceLevel;
  reason: string;
  durationMs: number | null;
  durationText: string | null;
  isPostHoc: boolean;
}
