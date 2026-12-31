"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Globe, Search, X } from "lucide-react";
import { CountryFlag } from "./CountryFlag";
import { COUNTRIES, getCountryInfo, type CountryInfo } from "@/lib/sheerid-dictionaries";

interface CountrySelectProps {
  value: string; // "" for all countries, or 2-letter ISO code
  onChange: (code: string) => void;
  allowedCodes?: string[]; // If provided, restricts choices to this list
  allowAll?: boolean;
  allLabel?: string;
}

export function CountrySelect({
  value,
  onChange,
  allowedCodes,
  allowAll = true,
  allLabel = "全部国家 / 地区",
}: CountrySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const options = useMemo<CountryInfo[]>(() => {
    if (allowedCodes && allowedCodes.length > 0) {
      return allowedCodes
        .map((code) => getCountryInfo(code))
        .filter((item): item is CountryInfo => Boolean(item));
    }
    return COUNTRIES;
  }, [allowedCodes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.nameZh.toLowerCase().includes(q) ||
        c.nameEn.toLowerCase().includes(q)
    );
  }, [options, query]);

  const pinnedList = useMemo(() => filtered.filter((c) => c.pinned), [filtered]);
  const otherList = useMemo(() => filtered.filter((c) => !c.pinned), [filtered]);
  const selected = value ? getCountryInfo(value) : null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 transition hover:border-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-zinc-600"
      >
        <span className="flex items-center gap-2 truncate">
          {selected ? (
            <>
              <CountryFlag code={selected.code} title={selected.nameZh} />
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                {selected.code}
              </span>
              <span className="truncate">{selected.nameZh}</span>
            </>
          ) : (
            <>
              <Globe className="h-3.5 w-3.5 text-zinc-400" />
              <span className="text-zinc-500 dark:text-zinc-400">{allLabel}</span>
            </>
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-1.5 w-72 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <div className="border-b border-zinc-200 p-2 dark:border-zinc-800">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索国家代码、中文或英文..."
                autoFocus
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pl-8 pr-7 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-2 text-zinc-400 hover:text-zinc-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 text-xs">
            {allowAll && !query.trim() && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className={`mb-1 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition ${
                  value === ""
                    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Globe className="h-3.5 w-3.5 text-zinc-400" />
                  <span>{allLabel}</span>
                </span>
                {value === "" && <Check className="h-3.5 w-3.5" />}
              </button>
            )}

            {pinnedList.length > 0 && (
              <div className="mb-1.5">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  常用国家 / 地区
                </div>
                {pinnedList.map((country) => (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() => {
                      onChange(country.code);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                      value === country.code
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                        : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <CountryFlag code={country.code} title={country.nameZh} />
                      <span className="w-6 font-mono text-[11px] text-zinc-400">
                        {country.code}
                      </span>
                      <span className="truncate font-medium">{country.nameZh}</span>
                      <span className="truncate text-[11px] text-zinc-400">
                        {country.nameEn}
                      </span>
                    </span>
                    {value === country.code && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
            )}

            {otherList.length > 0 && (
              <div>
                {pinnedList.length > 0 && (
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    全部国家 / 地区
                  </div>
                )}
                {otherList.map((country) => (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() => {
                      onChange(country.code);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                      value === country.code
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                        : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <CountryFlag code={country.code} title={country.nameZh} />
                      <span className="w-6 font-mono text-[11px] text-zinc-400">
                        {country.code}
                      </span>
                      <span className="truncate font-medium">{country.nameZh}</span>
                      <span className="truncate text-[11px] text-zinc-400">
                        {country.nameEn}
                      </span>
                    </span>
                    {value === country.code && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
            )}

            {filtered.length === 0 && (
              <div className="py-6 text-center text-xs text-zinc-400">未找到匹配国家</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
