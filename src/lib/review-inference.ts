import { formatReviewTime } from "./sheerid-dictionaries";
import type {
  AuditHistoryEvent,
  ReviewInferenceResult,
  VerificationRawResponse,
  VerificationRoundRecord,
  VerificationSnapshot,
} from "./sheerid-types";

const SYSTEM_RULE_ERROR_IDS = new Set([
  "fraudRulesReject",
  "verificationLimitExceeded",
  "docReviewLimitExceeded",
  "invalidProgramId",
  "notApproved",
]);

export function parseApiTimestampMs(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    return value < 1e12 ? value * 1000 : value;
  }
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num < 1e12 ? num * 1000 : num;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

export function parseEstimatedReviewMinutes(
  value: string | number | null | undefined
): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    return value > 0 ? value : null;
  }
  const raw = String(value).trim();
  if (!raw) return null;

  const upperKey = raw.toUpperCase().replace(/[\s-]+/g, "_");
  const PHRASE_MINUTES: Record<string, number> = {
    INSTANT: 0.2,
    IMMEDIATE: 0.2,
    A_FEW_SECONDS: 0.5,
    FEW_SECONDS: 0.5,
    UNDER_A_MINUTE: 1,
    ONE_MINUTE: 1,
    A_FEW_MINUTES: 5,
    FEW_MINUTES: 5,
    SEVERAL_MINUTES: 8,
    UNDER_20_MINUTES: 20,
    LESS_THAN_20_MINUTES: 20,
    AN_HOUR: 60,
    ONE_HOUR: 60,
    A_FEW_HOURS: 180,
    FEW_HOURS: 180,
    SEVERAL_HOURS: 240,
    ONE_DAY: 1440,
    A_DAY: 1440,
    TWO_DAYS: 2880,
    A_FEW_DAYS: 2880,
  };
  if (PHRASE_MINUTES[upperKey] !== undefined) return PHRASE_MINUTES[upperKey];

  // Enum format: 20_MIN, 48_HOURS, 1_DAY, 30_SEC
  const enumMatch = raw.match(
    /^(\d+(?:\.\d+)?)[\s_-]*(SEC|SECOND|SECONDS|MIN|MINS|MINUTE|MINUTES|HR|HRS|HOUR|HOURS|DAY|DAYS)$/i
  );
  if (enumMatch) {
    const num = Number(enumMatch[1]);
    const unit = enumMatch[2].toUpperCase();
    if (unit.startsWith("SEC")) return num / 60;
    if (unit.startsWith("MIN")) return num;
    if (unit.startsWith("H")) return num * 60;
    if (unit.startsWith("DAY")) return num * 1440;
  }

  // Range format: "24-48 hours" -> take lower bound
  const rangeMatch = raw.match(
    /^(\d+)\s*[-~]\s*(\d+)\s*(min|mins|minute|minutes|hr|hrs|hour|hours|day|days)$/i
  );
  if (rangeMatch) {
    const low = Number(rangeMatch[1]);
    const unit = rangeMatch[3].toLowerCase();
    if (unit.startsWith("min")) return low;
    if (unit.startsWith("h")) return low * 60;
    if (unit.startsWith("d")) return low * 1440;
  }

  // ISO 8601 duration: PT20M, PT48H, P2D
  const isoMatch = raw.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i);
  if (isoMatch && (isoMatch[1] || isoMatch[2] || isoMatch[3])) {
    const days = Number(isoMatch[1] ?? 0);
    const hours = Number(isoMatch[2] ?? 0);
    const mins = Number(isoMatch[3] ?? 0);
    return days * 1440 + hours * 60 + mins;
  }

  return null;
}

export function formatCompactDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
  const totalSec = Math.max(0, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}秒`;
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) return hours > 0 ? `${days}天${hours}小时` : `${days}天`;
  if (hours > 0) return mins > 0 ? `${hours}小时${mins}分` : `${hours}小时`;
  return secs > 0 ? `${mins}分${secs}秒` : `${mins}分钟`;
}

export function formatMinutesRounded(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hours} 小时 ${rem} 分钟` : `${hours} 小时`;
  }
  return `${mins} 分钟`;
}

function hasSystemRuleError(errorIds: string[] | undefined): string | null {
  if (!Array.isArray(errorIds) || errorIds.length === 0) return null;
  for (const id of errorIds) {
    if (SYSTEM_RULE_ERROR_IDS.has(id)) return id;
    const lower = id.toLowerCase();
    for (const known of SYSTEM_RULE_ERROR_IDS) {
      if (known.toLowerCase() === lower) return id;
    }
  }
  return null;
}

export interface InferReviewOptions {
  nowMs?: number;
  snapshots?: VerificationSnapshot[];
  rounds?: VerificationRoundRecord[];
  firstTrackedAt?: number;
}

/**
 * Pure frontend heuristic engine to infer likely SheerID review mode (Auto vs Manual)
 * from observed round transitions, real elapsed durations, errorIds, and API timestamps.
 * Never fabricates data; clearly distinguishes live observations from post-hoc estimates.
 */
export function inferReviewMode(
  roundRecord: VerificationRoundRecord | null | undefined,
  fullVerification: VerificationRawResponse | null | undefined,
  options?: InferReviewOptions
): ReviewInferenceResult {
  const nowMs = options?.nowMs ?? Date.now();
  const snapshots = options?.snapshots ?? [];
  const allRounds = options?.rounds ?? [];
  const currentStep = fullVerification?.currentStep ?? null;
  const fullErrorIds = Array.isArray(fullVerification?.errorIds) ? fullVerification.errorIds : [];
  const docRejectionCount =
    typeof fullVerification?.docUploadRejectionCount === "number"
      ? fullVerification.docUploadRejectionCount
      : typeof fullVerification?.rejectionCount === "number"
      ? fullVerification.rejectionCount
      : 0;

  const estimatedRaw =
    fullVerification?.estimatedReviewTime ?? fullVerification?.maxReviewTime ?? null;
  const estimatedMinutes = parseEstimatedReviewMinutes(estimatedRaw);
  const estimatedLabel = formatReviewTime(estimatedRaw);

  const createdMs = parseApiTimestampMs(fullVerification?.created);
  const updatedMs = parseApiTimestampMs(fullVerification?.updated);
  const totalApiSpanMs =
    createdMs !== null && updatedMs !== null && updatedMs >= createdMs
      ? updatedMs - createdMs
      : null;

  // =========================================================================
  // Branch A: Round-level inference (used for each round card & live tracked latest round)
  // =========================================================================
  if (roundRecord) {
    const durationMs = roundRecord.inProgress
      ? Math.max(0, nowMs - roundRecord.startedAt)
      : roundRecord.durationMs ??
        (roundRecord.endedAt !== null
          ? Math.max(0, roundRecord.endedAt - roundRecord.startedAt)
          : null);
    const durationText = durationMs !== null ? formatCompactDuration(durationMs) : null;
    const roundSystemErr = hasSystemRuleError(roundRecord.errorIds);

    // 1. 数据源直通 / 自动验证
    if (
      !roundRecord.inProgress &&
      roundRecord.toStep === "success" &&
      !roundRecord.sawDocUpload &&
      docRejectionCount === 0
    ) {
      return {
        label: "数据源直通 / 自动验证",
        type: "auto_instant",
        confidence: "极高",
        reason: "未触发人工材料环节，由权威数据库/邮箱/SSO自动核验通过",
        durationMs,
        durationText,
        isPostHoc: false,
      };
    }

    // 2. 系统风控 / 规则引擎秒拦（注：若已通过 success，不能标为“规则秒拦”，归入 OCR 秒过机审）
    if (
      roundSystemErr ||
      (!roundRecord.inProgress &&
        roundRecord.toStep !== "success" &&
        durationMs !== null &&
        durationMs < 10_000)
    ) {
      const reasonDetail = roundSystemErr
        ? `命中系统级风控/次数规则（${roundSystemErr}），由规则引擎自动拦截，未进入人工审核`
        : `耗时仅 ${Math.max(0, Math.round((durationMs ?? 0) / 1000))} 秒，耗时极短且符合规则引擎自动拦截特征，未进入人工审核`;
      // When blocked by system rule directly from docUpload/collect (not pending), omit misleading wait duration
      const showDuration =
        roundRecord.fromStep === "pending" || !roundSystemErr ? durationMs : null;
      return {
        label: "系统风控 / 规则引擎秒拦",
        type: "auto_rule",
        confidence: "极高",
        reason: reasonDetail,
        durationMs: showDuration,
        durationText: showDuration !== null ? formatCompactDuration(showDuration) : null,
        isPostHoc: false,
      };
    }

    // Fast OCR approval (< 10s after uploading doc -> success)
    if (
      !roundRecord.inProgress &&
      roundRecord.toStep === "success" &&
      roundRecord.sawDocUpload &&
      durationMs !== null &&
      durationMs < 10_000
    ) {
      return {
        label: "高概率机审（OCR 秒过）",
        type: "auto_ml",
        confidence: "高",
        reason: `上传材料后仅耗时 ${Math.max(0, Math.round(durationMs / 1000))} 秒即审核通过，符合自动 OCR 快速核验特征`,
        durationMs,
        durationText,
        isPostHoc: false,
      };
    }

    // Active / in-progress round (currently in pending)
    if (roundRecord.inProgress) {
      const elapsedMs = Math.max(0, nowMs - roundRecord.startedAt);
      const elapsedCompact = formatCompactDuration(elapsedMs);
      const hasLongEstimate = estimatedMinutes !== null && estimatedMinutes >= 10;

      // 6. 疑似人工排队中（进行态）
      if (elapsedMs > 180_000 || hasLongEstimate) {
        const estPart = estimatedLabel ? `（接口预估：${estimatedLabel}）` : "";
        return {
          label: "疑似人工排队中",
          type: "manual_queue",
          confidence: "中高",
          reason: `已在 pending 排队 ${elapsedCompact}${estPart}，疑似进入人工审核队列`,
          durationMs: elapsedMs,
          durationText: elapsedCompact,
          isPostHoc: false,
        };
      }

      return {
        label: "审核进行中（持续观测）",
        type: "pending_observing",
        confidence: "低",
        reason: `当前在 pending 停留 ${elapsedCompact}，尚处于机审快速响应窗口内，建议开启 5 秒高频轮询持续记录`,
        durationMs: elapsedMs,
        durationText: elapsedCompact,
        isPostHoc: false,
      };
    }

    // Completed round timing rules (3, 4, 5)
    if (durationMs !== null) {
      // 3. 高概率机审（10s ~ 90s）
      if (roundRecord.sawDocUpload && durationMs >= 10_000 && durationMs <= 90_000) {
        const sec = Math.round(durationMs / 1000);
        return {
          label: "高概率机审（OCR / 算法自动审图）",
          type: "auto_ml",
          confidence: "高",
          reason: `单轮审核仅耗时 ${sec} 秒，符合自动 OCR 识别与算法风控特征`,
          durationMs,
          durationText,
          isPostHoc: false,
        };
      }

      // 4. 混合区间（90s ~ 5min）
      if (durationMs > 90_000 && durationMs <= 300_000) {
        return {
          label: "混合区间（机审排队或快速人工）",
          type: "uncertain",
          confidence: "中",
          reason: `审核耗时 ${formatCompactDuration(durationMs)}，处于自动复核与低峰期人工快审重叠区间`,
          durationMs,
          durationText,
          isPostHoc: false,
        };
      }

      // 5. 高概率人工审核（> 5min）
      if (durationMs > 300_000) {
        return {
          label: "高概率人工审核",
          type: "manual",
          confidence: "高",
          reason: `审核耗时达到 ${formatMinutesRounded(durationMs)}，显著超出机审响应窗口，大概率已转人工复核`,
          durationMs,
          durationText,
          isPostHoc: false,
        };
      }
    }
  }

  // =========================================================================
  // Branch B: Whole-verification summary inference (no specific round passed)
  // =========================================================================

  // If we have tracked rounds, evaluate the latest round first (unless overridden by whole-order instant pass)
  if (allRounds.length > 0) {
    const latestRound = allRounds[allRounds.length - 1];
    return inferReviewMode(latestRound, fullVerification, options);
  }

  const sawDocOrPendingInSnapshots = snapshots.some(
    (s) => s.step === "docUpload" || s.step === "pending"
  );
  const sawDirectVerifyStepInSnapshots = snapshots.some(
    (s) =>
      s.step === "sso" ||
      s.step === "emailLoop" ||
      (s.step.startsWith("collect") && s.step.endsWith("PersonalInfo"))
  );

  // 1. 数据源直通 / 自动验证 (observed direct transition without docUpload)
  if (
    currentStep === "success" &&
    snapshots.length >= 2 &&
    sawDirectVerifyStepInSnapshots &&
    !sawDocOrPendingInSnapshots &&
    docRejectionCount === 0
  ) {
    return {
      label: "数据源直通 / 自动验证",
      type: "auto_instant",
      confidence: "极高",
      reason: "未触发人工材料环节，由权威数据库/邮箱/SSO自动核验通过",
      durationMs: totalApiSpanMs,
      durationText: totalApiSpanMs !== null ? formatCompactDuration(totalApiSpanMs) : null,
      isPostHoc: false,
    };
  }

  // 2. 系统风控 / 规则引擎秒拦
  const fullSystemErr = hasSystemRuleError(fullErrorIds);
  if (fullSystemErr) {
    return {
      label: "系统风控 / 规则引擎秒拦",
      type: "auto_rule",
      confidence: "极高",
      reason: `命中系统级风控/次数规则（${fullSystemErr}），由规则引擎自动拦截，未进入人工审核`,
      durationMs: totalApiSpanMs,
      durationText: totalApiSpanMs !== null ? formatCompactDuration(totalApiSpanMs) : null,
      isPostHoc: false,
    };
  }

  // 6. 疑似人工排队中（当前 pending，无独立 round 记录时的兜底）
  if (currentStep === "pending") {
    const startRef = updatedMs ?? options?.firstTrackedAt ?? nowMs;
    const elapsedMs = Math.max(0, nowMs - startRef);
    const elapsedText = formatCompactDuration(elapsedMs);
    const hasLongEstimate = estimatedMinutes !== null && estimatedMinutes >= 10;

    if (elapsedMs > 180_000 || hasLongEstimate) {
      const estPart = estimatedLabel ? `（接口预估：${estimatedLabel}）` : "";
      return {
        label: "疑似人工排队中",
        type: "manual_queue",
        confidence: "中高",
        reason: `已在 pending 排队 ${elapsedText}${estPart}，疑似进入人工审核队列`,
        durationMs: elapsedMs,
        durationText: elapsedText,
        isPostHoc: false,
      };
    }

    return {
      label: "审核进行中（持续观测）",
      type: "pending_observing",
      confidence: "低",
      reason: `当前在 pending 停留 ${elapsedText}，尚在机审响应窗口内，建议开启 5 秒高频轮询持续记录`,
      durationMs: elapsedMs,
      durationText: elapsedText,
      isPostHoc: false,
    };
  }

  // 7. 事后查询兜底推算（无本地逐轮快照，利用 updated - created 总跨度）
  const isTerminal = currentStep === "success" || currentStep === "error";
  if (totalApiSpanMs !== null) {
    if (isTerminal && totalApiSpanMs < 120_000) {
      const sec = Math.round(totalApiSpanMs / 1000);
      return {
        label: "大概率全程机审",
        type: "posthoc_auto",
        confidence: "高",
        reason: `从创建到终态总耗时仅 ${sec} 秒，几乎无人工介入可能`,
        durationMs: totalApiSpanMs,
        durationText: formatCompactDuration(totalApiSpanMs),
        isPostHoc: true,
      };
    }

    if (totalApiSpanMs >= 600_000) {
      return {
        label: "疑似含人工介入（或存在操作间隔）",
        type: "posthoc_manual",
        confidence: "低",
        reason: `总跨度 ${formatMinutesRounded(totalApiSpanMs)}，因事后查询缺少单轮快照，无法排除用户补件间隔时间`,
        durationMs: totalApiSpanMs,
        durationText: formatCompactDuration(totalApiSpanMs),
        isPostHoc: true,
      };
    }

    if (isTerminal) {
      return {
        label: "混合区间（事后总跨度推算）",
        type: "uncertain",
        confidence: "低",
        reason: `创建至终态总跨度 ${formatCompactDuration(totalApiSpanMs)}，缺少单轮过程快照，处于机审与快速人工重叠区间`,
        durationMs: totalApiSpanMs,
        durationText: formatCompactDuration(totalApiSpanMs),
        isPostHoc: true,
      };
    }
  }

  // Non-terminal stages before submission (collect info / sso / emailLoop / docUpload waiting for upload)
  if (
    currentStep &&
    (currentStep.startsWith("collect") ||
      currentStep === "sso" ||
      currentStep === "emailLoop" ||
      currentStep === "docUpload")
  ) {
    const hasRejections =
      docRejectionCount > 0 ||
      (Array.isArray(fullVerification?.rejectionReasons) &&
        fullVerification.rejectionReasons.length > 0) ||
      (Array.isArray(fullVerification?.docUploadRejectionReasons) &&
        fullVerification.docUploadRejectionReasons.length > 0);

    if (currentStep === "docUpload" && hasRejections) {
      return {
        label: "已有材料被拒（缺少当轮耗时快照）",
        type: "uncertain",
        confidence: "低",
        reason:
          "该单在查询前已被退回补件，因本地未记录提交至被拒的实时耗时，无法仅凭当前状态判断上轮为机审还是人工；下次补件后开启轮询即可追踪",
        durationMs: totalApiSpanMs,
        durationText: totalApiSpanMs !== null ? formatCompactDuration(totalApiSpanMs) : null,
        isPostHoc: true,
      };
    }

    return {
      label: "尚未进入审核环节",
      type: "not_started",
      confidence: "低",
      reason: "当前处于信息填写、SSO/邮箱验证或待上传材料阶段，尚未触发审核流程",
      durationMs: null,
      durationText: null,
      isPostHoc: false,
    };
  }

  // Fallback for post-hoc finished links where SheerID omitted created/updated timestamps
  return {
    label: "事后查询（接口未返回耗时）",
    type: "uncertain",
    confidence: "低",
    reason:
      "SheerID 接口未公开精确提交与审核时间戳，且本地无该单的过程快照，无法可靠区分机审与人工",
    durationMs: null,
    durationText: null,
    isPostHoc: true,
  };
}

export interface StepTimingBucket {
  index: number; // 0..4 matching TIMELINE_MILESTONES
  key: string;
  label: string;
  durationMs: number | null;
  isLive: boolean;
  skipped: boolean;
  unobserved: boolean;
  includesSkippedGap: boolean;
  source: "api_updated" | "local_observed" | null;
  visitCount: number;
}

export interface ReviewRoundTimingSummary {
  roundNumber: number;
  durationMs: number | null;
  inProgress: boolean;
  outcomeLabel: string;
  outcomeTone: "success" | "warning" | "danger" | "info";
  source: "api_updated" | "local_observed" | null;
}

export interface VerificationTimingBreakdown {
  stepBuckets: StepTimingBucket[];
  reviewRounds: ReviewRoundTimingSummary[];
  totalReviewMs: number | null;
  totalUserWaitMs: number | null;
  totalApiSpanMs: number | null;
  totalElapsedSinceCreatedMs: number | null;
  totalTrackedMs: number | null;
}

export function stepToMilestoneIndex(step: string | null | undefined): number {
  if (!step) return -1;
  if (step.startsWith("collect") && step.endsWith("PersonalInfo")) return 0;
  if (step === "sso" || step === "emailLoop") return 1;
  if (step === "docUpload") return 2;
  if (step === "pending") return 3;
  if (step === "success") return 4;
  return -1;
}

/**
 * Computes honest per-step durations and highlighted per-round review durations
 * from real SheerID timestamps (created/updated) and local observed auditHistory.
 * Never fabricates timing when data is absent.
 */
export function computeStepTimings(
  auditHistory: AuditHistoryEvent[],
  rounds: VerificationRoundRecord[],
  fullVerification: VerificationRawResponse | null | undefined,
  options?: { nowMs?: number; firstTrackedAt?: number }
): VerificationTimingBreakdown {
  const nowMs = options?.nowMs ?? Date.now();
  const createdMs = parseApiTimestampMs(fullVerification?.created);
  const updatedMs = parseApiTimestampMs(fullVerification?.updated);
  const currentStep = fullVerification?.currentStep ?? null;
  const isTerminal = currentStep === "success" || currentStep === "error";

  const totalApiSpanMs =
    createdMs !== null && updatedMs !== null && updatedMs >= createdMs
      ? updatedMs - createdMs
      : null;

  const totalElapsedSinceCreatedMs =
    createdMs !== null && nowMs >= createdMs
      ? isTerminal && totalApiSpanMs !== null
        ? totalApiSpanMs
        : nowMs - createdMs
      : null;

  const totalTrackedMs =
    options?.firstTrackedAt && options.firstTrackedAt > 0
      ? Math.max(0, nowMs - options.firstTrackedAt)
      : null;

  const buckets: StepTimingBucket[] = [
    { index: 0, key: "collectStudentPersonalInfo", label: "创建 / 填写信息", durationMs: null, isLive: false, skipped: false, unobserved: false, includesSkippedGap: false, source: null, visitCount: 0 },
    { index: 1, key: "verify", label: "SSO / 邮箱验证", durationMs: null, isLive: false, skipped: false, unobserved: false, includesSkippedGap: false, source: null, visitCount: 0 },
    { index: 2, key: "docUpload", label: "上传证明材料", durationMs: null, isLive: false, skipped: false, unobserved: false, includesSkippedGap: false, source: null, visitCount: 0 },
    { index: 3, key: "pending", label: "系统 / 人工审核", durationMs: null, isLive: false, skipped: false, unobserved: false, includesSkippedGap: false, source: null, visitCount: 0 },
    { index: 4, key: "success", label: "验证通过", durationMs: null, isLive: false, skipped: false, unobserved: false, includesSkippedGap: false, source: null, visitCount: 0 },
  ];

  const addBucketMs = (
    idx: number,
    ms: number,
    src: "api_updated" | "local_observed",
    includesGap = false
  ) => {
    if (idx < 0 || idx > 4 || ms < 0) return;
    const b = buckets[idx];
    b.durationMs = (b.durationMs ?? 0) + ms;
    b.visitCount += 1;
    if (includesGap) b.includesSkippedGap = true;
    if (b.source !== "api_updated") {
      b.source = src;
    }
  };

  // Walk consecutive auditHistory transitions to accumulate real dwell time per step
  for (let i = 0; i < auditHistory.length; i++) {
    const cur = auditHistory[i];
    const curIdx = stepToMilestoneIndex(cur.currentStep);
    if (curIdx >= 0 && buckets[curIdx].visitCount === 0) {
      buckets[curIdx].visitCount = 1;
    }

    if (i < auditHistory.length - 1) {
      const next = auditHistory[i + 1];
      const nextIdx = stepToMilestoneIndex(next.currentStep);
      let deltaMs: number;
      let src: "api_updated" | "local_observed";

      if (
        cur.apiUpdatedMs !== null &&
        next.apiUpdatedMs !== null &&
        next.apiUpdatedMs > cur.apiUpdatedMs
      ) {
        deltaMs = next.apiUpdatedMs - cur.apiUpdatedMs;
        src = "api_updated";
      } else {
        deltaMs = Math.max(0, next.observedAt - cur.observedAt);
        src = "local_observed";
      }

      if (next.eventType === "fast_rejected") {
        // Fast OCR review happened between two docUpload observations -> credit to Review step (index 3)
        addBucketMs(3, deltaMs, src);
      } else if (curIdx >= 0) {
        // If we jumped directly from collect (0) to pending (3) without observing docUpload (2),
        // flag that this span includes unobserved intermediate stages rather than pure step-0 time.
        const jumpedOverDocUpload = curIdx === 0 && nextIdx === 3;
        addBucketMs(curIdx, deltaMs, src, jumpedOverDocUpload);
      }
    }
  }

  // Build explicit per-round review duration summaries FIRST so Step 4 & totalReviewMs
  // share the EXACT same single source of truth (never disagreeing by seconds).
  const reviewRounds: ReviewRoundTimingSummary[] = [];
  if (rounds.length > 0) {
    for (const r of rounds) {
      // Skip non-pending instant error locks (e.g. docUpload -> docReviewLimitExceeded) from review duration sum
      const isDirectNonPendingError = r.toStep === "error" && r.fromStep !== "pending";
      const dur = isDirectNonPendingError
        ? null
        : r.inProgress
        ? Math.max(0, nowMs - r.startedAt)
        : r.durationMs ??
          (r.endedAt !== null ? Math.max(0, r.endedAt - r.startedAt) : null);

      let outcomeLabel = "审核排队中";
      let outcomeTone: "success" | "warning" | "danger" | "info" = "info";
      if (!r.inProgress) {
        if (r.toStep === "success") {
          outcomeLabel = "通过";
          outcomeTone = "success";
        } else if (r.toStep === "docUpload") {
          outcomeLabel = "被拒补件";
          outcomeTone = "warning";
        } else if (r.toStep === "error") {
          outcomeLabel = isDirectNonPendingError ? "触发上限锁死" : "失败/锁死";
          outcomeTone = "danger";
        } else {
          outcomeLabel = r.toStep ?? "完成";
          outcomeTone = "info";
        }
      }

      reviewRounds.push({
        roundNumber: r.roundNumber,
        durationMs: dur,
        inProgress: r.inProgress,
        outcomeLabel,
        outcomeTone,
        source: r.startedFromApiTimestamp ? "api_updated" : "local_observed",
      });
    }
  } else if (currentStep === "pending") {
    const startRef = updatedMs ?? options?.firstTrackedAt ?? nowMs;
    reviewRounds.push({
      roundNumber: 1,
      durationMs: Math.max(0, nowMs - startRef),
      inProgress: true,
      outcomeLabel: "审核排队中",
      outcomeTone: "info",
      source: updatedMs !== null ? "api_updated" : "local_observed",
    });
  }

  // Add live dwell time for the currently active non-terminal step (non-pending steps)
  const latestEvent = auditHistory.length > 0 ? auditHistory[auditHistory.length - 1] : null;
  const prevAuditEvent = auditHistory.length > 1 ? auditHistory[auditHistory.length - 2] : null;
  const activeIdx = stepToMilestoneIndex(currentStep);
  if (!isTerminal && activeIdx >= 0 && activeIdx !== 3) {
    // Only trust latestEvent.apiUpdatedMs if SheerID actually advanced `updated` for this step;
    // when SheerID keeps `updated` unchanged (e.g. pending -> docUpload rejection), use observedAt
    // so we never double-count the previous step's review duration into docUpload!
    const apiUpdatedIsFreshForLatestStep =
      latestEvent !== null &&
      latestEvent.apiUpdatedMs !== null &&
      (prevAuditEvent === null ||
        prevAuditEvent.apiUpdatedMs === null ||
        latestEvent.apiUpdatedMs > prevAuditEvent.apiUpdatedMs);

    const refStart = apiUpdatedIsFreshForLatestStep
      ? latestEvent!.apiUpdatedMs!
      : latestEvent?.observedAt ??
        (auditHistory.length === 0 ? updatedMs : null) ??
        options?.firstTrackedAt ??
        null;

    if (refStart !== null) {
      const liveDelta = Math.max(0, nowMs - refStart);
      const src: "api_updated" | "local_observed" = apiUpdatedIsFreshForLatestStep
        ? "api_updated"
        : "local_observed";
      buckets[activeIdx].durationMs = (buckets[activeIdx].durationMs ?? 0) + liveDelta;
      buckets[activeIdx].isLive = true;
      buckets[activeIdx].visitCount = Math.max(1, buckets[activeIdx].visitCount);
      if (!buckets[activeIdx].source) {
        buckets[activeIdx].source = src;
      }
    }
  }

  // Sync bucket[3] (审核阶段) strictly with reviewRounds sum so all review clocks match 100%
  if (reviewRounds.length > 0) {
    const roundsTotalMs = reviewRounds.reduce((acc, r) => acc + (r.durationMs ?? 0), 0);
    buckets[3].durationMs = roundsTotalMs;
    buckets[3].isLive = reviewRounds.some((r) => r.inProgress);
    buckets[3].visitCount = reviewRounds.length;
    buckets[3].source = reviewRounds.some((r) => r.source === "api_updated")
      ? "api_updated"
      : "local_observed";
  }

  // Mark skipped vs unobserved intermediate stages honestly:
  // - Step 1 (SSO/Email) is skipped when going collect -> docUpload/pending/success without SSO.
  // - Step 2 (docUpload) is NEVER "skipped" when currently in `pending` (document review);
  //   if we missed seeing `docUpload` between polls, label it `unobserved` (未捕获), NOT `skipped`!
  if (auditHistory.length >= 2 && activeIdx > 0) {
    if (buckets[1].visitCount === 0 && buckets[1].durationMs === null && activeIdx > 1) {
      buckets[1].skipped = true;
    }
    if (buckets[2].visitCount === 0 && buckets[2].durationMs === null && activeIdx > 2) {
      const reachedSuccessDirectly =
        currentStep === "success" && buckets[3].visitCount === 0 && reviewRounds.length === 0;
      if (reachedSuccessDirectly) {
        buckets[2].skipped = true;
      } else {
        buckets[2].unobserved = true;
      }
    }
  }

  const totalReviewMs =
    reviewRounds.length > 0
      ? reviewRounds.reduce((acc, r) => acc + (r.durationMs ?? 0), 0)
      : buckets[3].durationMs;

  const userWaitParts = [buckets[0].durationMs, buckets[1].durationMs, buckets[2].durationMs].filter(
    (v): v is number => v !== null
  );
  const totalUserWaitMs =
    userWaitParts.length > 0 ? userWaitParts.reduce((a, b) => a + b, 0) : null;

  return {
    stepBuckets: buckets,
    reviewRounds,
    totalReviewMs,
    totalUserWaitMs,
    totalApiSpanMs,
    totalElapsedSinceCreatedMs,
    totalTrackedMs,
  };
}
