"use client";

import React from "react";
import { Bot, Clock, Cpu, HelpCircle, ShieldAlert, UserCheck } from "lucide-react";
import type { ReviewInferenceResult, ReviewInferenceType } from "@/lib/sheerid-types";

interface BadgeVisualStyle {
  badgeClass: string;
  panelClass: string;
  confidenceClass: string;
  Icon: React.ComponentType<{ className?: string }>;
  shortTag: string;
}

function getReviewModeStyle(type: ReviewInferenceType): BadgeVisualStyle {
  switch (type) {
    case "auto_instant":
      return {
        badgeClass:
          "border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-500/35 dark:bg-cyan-500/15 dark:text-cyan-300",
        panelClass:
          "border-cyan-200/80 bg-cyan-50/45 dark:border-cyan-500/25 dark:bg-cyan-950/20",
        confidenceClass:
          "bg-cyan-100/90 text-cyan-800 dark:bg-cyan-500/25 dark:text-cyan-200",
        Icon: Cpu,
        shortTag: "数据源直通",
      };
    case "auto_rule":
      return {
        badgeClass:
          "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-300",
        panelClass:
          "border-sky-200/80 bg-sky-50/45 dark:border-sky-500/25 dark:bg-sky-950/20",
        confidenceClass:
          "bg-sky-100/90 text-sky-800 dark:bg-sky-500/25 dark:text-sky-200",
        Icon: ShieldAlert,
        shortTag: "规则秒拦",
      };
    case "auto_ml":
    case "posthoc_auto":
      return {
        badgeClass:
          "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300",
        panelClass:
          "border-blue-200/80 bg-blue-50/45 dark:border-blue-500/25 dark:bg-blue-950/20",
        confidenceClass:
          "bg-blue-100/90 text-blue-800 dark:bg-blue-500/25 dark:text-blue-200",
        Icon: Bot,
        shortTag: type === "posthoc_auto" ? "大概率机审" : "高概率机审",
      };
    case "manual":
    case "posthoc_manual":
      return {
        badgeClass:
          "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-500/35 dark:bg-purple-500/15 dark:text-purple-300",
        panelClass:
          "border-purple-200/80 bg-purple-50/45 dark:border-purple-500/25 dark:bg-purple-950/20",
        confidenceClass:
          "bg-purple-100/90 text-purple-800 dark:bg-purple-500/25 dark:text-purple-200",
        Icon: UserCheck,
        shortTag: type === "posthoc_manual" ? "疑似人工" : "高概率人工",
      };
    case "manual_queue":
      return {
        badgeClass:
          "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-300",
        panelClass:
          "border-orange-200/80 bg-orange-50/45 dark:border-orange-500/25 dark:bg-orange-950/20",
        confidenceClass:
          "bg-orange-100/90 text-orange-800 dark:bg-orange-500/25 dark:text-orange-200",
        Icon: UserCheck,
        shortTag: "疑似人工排队",
      };
    case "pending_observing":
      return {
        badgeClass:
          "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-300",
        panelClass:
          "border-indigo-200/80 bg-indigo-50/45 dark:border-indigo-500/25 dark:bg-indigo-950/20",
        confidenceClass:
          "bg-indigo-100/90 text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-200",
        Icon: Clock,
        shortTag: "审核观测中",
      };
    case "not_started":
      return {
        badgeClass:
          "border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
        panelClass:
          "border-zinc-200/90 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-950/40",
        confidenceClass:
          "bg-zinc-200/80 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-300",
        Icon: Clock,
        shortTag: "未进入审核",
      };
    default:
      return {
        badgeClass:
          "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        panelClass:
          "border-zinc-200/90 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-950/40",
        confidenceClass:
          "bg-zinc-200/80 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200",
        Icon: HelpCircle,
        shortTag: "混合区间",
      };
  }
}

interface ReviewModeBadgeProps {
  inference: ReviewInferenceResult;
  variant?: "summary" | "round" | "pill";
}

export function ReviewModeBadge({
  inference,
  variant = "pill",
}: ReviewModeBadgeProps) {
  const style = getReviewModeStyle(inference.type);
  const Icon = style.Icon;
  const tooltipText = `特征研判（非官方字段）｜置信度：${inference.confidence}｜依据：${inference.reason}`;

  if (variant === "pill") {
    return (
      <span
        title={tooltipText}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.badgeClass}`}
      >
        <Icon className="h-3 w-3 shrink-0" />
        <span>
          {style.shortTag}
          {inference.durationText ? ` · ${inference.durationText}` : ""}
        </span>
      </span>
    );
  }

  if (variant === "round") {
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5" title={tooltipText}>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${style.badgeClass}`}
        >
          <Icon className="h-3 w-3 shrink-0" />
          <span>
            {style.shortTag}
            {inference.durationText ? ` · ${inference.durationText}` : ""}
          </span>
        </span>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${style.confidenceClass}`}
        >
          置信度：{inference.confidence}
        </span>
      </div>
    );
  }

  // variant === "summary"
  return (
    <div className={`rounded-lg border px-4 py-3 ${style.panelClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            审核方式研判
          </span>
          <span
            title={tooltipText}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style.badgeClass}`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{inference.label}</span>
          </span>
          <span
            className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${style.confidenceClass}`}
          >
            置信度：{inference.confidence}
          </span>
        </div>

        <span className="rounded border border-zinc-200/80 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900/70 dark:text-zinc-400">
          特征研判（非官方字段）
        </span>
      </div>

      <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
        <span className="font-medium text-zinc-500 dark:text-zinc-400">研判依据：</span>
        {inference.reason}
      </p>
    </div>
  );
}
