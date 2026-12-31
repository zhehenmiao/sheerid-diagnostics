"use client";

import React, { useState } from "react";
import { Globe } from "lucide-react";

interface CountryFlagProps {
  code: string | null | undefined;
  title?: string;
  size?: "sm" | "md";
  className?: string;
}

export function CountryFlag({
  code,
  title,
  size = "md",
  className = "",
}: CountryFlagProps) {
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const normalized = code?.trim().toUpperCase() ?? "";
  const isValid = /^[A-Z]{2}$/.test(normalized);
  const failed = failedCode === normalized;

  const sizeClass = size === "sm" ? "h-3 w-[18px]" : "h-3.5 w-[21px]";

  if (!isValid || failed) {
    return (
      <Globe
        aria-hidden="true"
        className={`inline-block shrink-0 text-zinc-400 ${
          size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5"
        } ${className}`}
      />
    );
  }

  return (
    <img
      src={`/flags/${normalized}.svg`}
      alt={title ?? normalized}
      title={title ?? normalized}
      loading="lazy"
      decoding="async"
      onError={() => setFailedCode(normalized)}
      className={`inline-block shrink-0 rounded-[2px] object-cover ring-1 ring-black/10 dark:ring-white/15 ${sizeClass} ${className}`}
    />
  );
}
