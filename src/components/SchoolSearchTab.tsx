"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileJson,
  Filter,
  Globe2,
  Link2,
  Loader2,
  MapPin,
  School,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { CountryFlag } from "./CountryFlag";
import { CountrySelect } from "./CountrySelect";
import {
  formatOrgTypeLabel,
  getCountryInfo,
  ORG_TYPE_OPTIONS,
} from "@/lib/sheerid-dictionaries";
import { extractLocationFromOrg, parseSheerIdInput } from "@/lib/sheerid-parser";
import type {
  OrgsProxyResponse,
  ProgramProxyResponse,
  ProgramThemeMeta,
  SheerIdOrganization,
} from "@/lib/sheerid-types";

export interface PrefillProgramTarget {
  programId?: string | null;
  orgSearchUrl?: string | null;
  nonce: number;
}

interface SchoolSearchTabProps {
  prefillProgram?: PrefillProgramTarget | null;
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SchoolSearchTab({ prefillProgram }: SchoolSearchTabProps) {
  const [mode, setMode] = useState<"global" | "program">("global");

  // Mode A: Global search filters
  const [globalCountry, setGlobalCountry] = useState("PH");
  const [selectedTypes, setSelectedTypes] = useState<string[]>([
    "UNIVERSITY",
    "POST_SECONDARY",
  ]);
  const [keyword, setKeyword] = useState("");

  // Mode B: Program-scoped search state
  const [programSourceInput, setProgramSourceInput] = useState("");
  const [programLoading, setProgramLoading] = useState(false);
  const [programError, setProgramError] = useState<string | null>(null);
  const [programMeta, setProgramMeta] = useState<ProgramThemeMeta | null>(null);
  const [directOrgSearchUrl, setDirectOrgSearchUrl] = useState<string | null>(null);
  const [programCountryOverride, setProgramCountryOverride] = useState("");

  // Shared search result state
  const [searching, setSearching] = useState(false);
  const [searchResponse, setSearchResponse] = useState<OrgsProxyResponse | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const resolveProgramSource = useCallback(async (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    setProgramError(null);
    setProgramMeta(null);
    setDirectOrgSearchUrl(null);
    setProgramCountryOverride("");

    const parsed = parseSheerIdInput(trimmed);

    // Case 1: User directly pasted an orgSearchUrl
    if (parsed.orgSearchUrl) {
      try {
        const u = new URL(parsed.orgSearchUrl);
        const countries = u.searchParams
          .getAll("country")
          .flatMap((v) => v.split(","))
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        const types = u.searchParams
          .getAll("type")
          .flatMap((v) => v.split(","))
          .map((s) => s.trim())
          .filter(Boolean);
        const tags = u.searchParams
          .getAll("tags")
          .flatMap((v) => v.split(","))
          .map((s) => s.trim())
          .filter(Boolean);

        setDirectOrgSearchUrl(parsed.orgSearchUrl);
        setProgramMeta({
          programId: parsed.programId ?? "direct-orgSearchUrl",
          programName: "已导入抓包 orgSearchUrl",
          brandName: null,
          countries,
          orgSearchUrl: parsed.orgSearchUrl,
          orgSearchParams: {
            accountId: u.searchParams.get("accountId"),
            tags,
            types,
            countries,
          },
        });
        return;
      } catch {
        setProgramError("抓包 orgSearchUrl 格式无效，请检查完整链接。");
        return;
      }
    }

    // Case 2: Extract programId from SheerID / merchant link (or raw 24-hex ID)
    const candidateProgramId = parsed.programId ?? parsed.verificationId;
    if (!candidateProgramId) {
      setProgramError(
        "未能提取到 24 位 programId 或 orgSearchUrl。请粘贴完整活动链接、24 位 programId 或抓包得到的 orgsearch.sheerid.net URL。"
      );
      return;
    }

    setProgramLoading(true);
    try {
      const res = await fetch(
        `/api/sheerid/program?programId=${encodeURIComponent(candidateProgramId)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as ProgramProxyResponse;
      if (!data.ok || !data.meta) {
        setProgramError(data.errorMessage || "获取活动学校池配置失败。");
        setProgramLoading(false);
        return;
      }
      setProgramMeta(data.meta);
      if (data.meta.orgSearchUrl) {
        setDirectOrgSearchUrl(data.meta.orgSearchUrl);
      }
    } catch (err) {
      setProgramError(
        err instanceof Error ? `请求代理失败：${err.message}` : "请求代理失败"
      );
    } finally {
      setProgramLoading(false);
    }
  }, []);

  // Support jumping from Module 1 ("查此活动专属学校池")
  useEffect(() => {
    if (!prefillProgram) return;
    setMode("program");
    const targetText =
      prefillProgram.orgSearchUrl ||
      (prefillProgram.programId
        ? `https://services.sheerid.com/verify/${prefillProgram.programId}/`
        : "");
    if (targetText) {
      setProgramSourceInput(targetText);
      void resolveProgramSource(targetText);
    }
  }, [prefillProgram, resolveProgramSource]);

  const executeOrgSearch = useCallback(
    async (searchTerm: string) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }

      if (mode === "program" && !programMeta && !directOrgSearchUrl) {
        setSearchResponse(null);
        return;
      }

      if (!searchTerm.trim()) {
        setSearchResponse(null);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setSearching(true);

      const qs = new URLSearchParams();
      qs.set("name", searchTerm.trim());

      if (mode === "global") {
        if (globalCountry) qs.set("country", globalCountry);
        if (selectedTypes.length > 0) qs.set("type", selectedTypes.join(","));
      } else {
        if (directOrgSearchUrl) {
          qs.set("orgSearchUrl", directOrgSearchUrl);
        } else if (programMeta && programMeta.programId !== "direct-orgSearchUrl") {
          qs.set("programId", programMeta.programId);
        }
        if (programCountryOverride) {
          qs.set("country", programCountryOverride);
        }
      }

      try {
        const res = await fetch(`/api/sheerid/orgs?${qs.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data = (await res.json()) as OrgsProxyResponse;
        setSearchResponse(data);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setSearchResponse({
          ok: false,
          httpStatus: 0,
          fetchedAt: new Date().toISOString(),
          upstreamUrl: "",
          mode,
          organizations: [],
          appliedParams: { name: searchTerm, country: [], type: [], tags: [], accountId: null },
          errorType: "NETWORK_ERROR",
          errorMessage:
            err instanceof Error
              ? `网络或代理请求失败：${err.message}`
              : "网络或代理请求失败。",
        });
      } finally {
        if (abortRef.current === controller) {
          setSearching(false);
        }
      }
    },
    [
      mode,
      globalCountry,
      selectedTypes,
      programMeta,
      directOrgSearchUrl,
      programCountryOverride,
    ]
  );

  // 300ms debounced auto-search + clean abort on unmount
  useEffect(() => {
    const timer = setTimeout(() => {
      void executeOrgSearch(keyword);
    }, 300);
    return () => clearTimeout(timer);
  }, [keyword, executeOrgSearch]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const toggleType = (typeVal: string) => {
    setSelectedTypes((prev) =>
      prev.includes(typeVal) ? prev.filter((t) => t !== typeVal) : [...prev, typeVal]
    );
  };

  const handleCopyOrgName = async (org: SheerIdOrganization) => {
    try {
      await navigator.clipboard.writeText(org.name);
      const key = String(org.idExtended ?? org.id);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      // ignore
    }
  };

  const organizations = useMemo(
    () => searchResponse?.organizations ?? [],
    [searchResponse]
  );

  const handleExportCsv = () => {
    if (organizations.length === 0) return;
    const headers = ["name", "id", "idExtended", "location", "country", "type"];
    const escapeCsv = (val: unknown) => {
      const str = String(val ?? "");
      return `"${str.replace(/"/g, '""')}"`;
    };
    const rows = organizations.map((org) =>
      [
        org.name,
        org.id,
        org.idExtended ?? "",
        extractLocationFromOrg(org),
        org.country ?? "",
        org.type ?? "",
      ]
        .map(escapeCsv)
        .join(",")
    );
    const csv = `\uFEFF${headers.join(",")}\n${rows.join("\n")}`;
    downloadBlob(csv, `sheerid-schools-${mode}-${Date.now()}.csv`, "text/csv;charset=utf-8;");
  };

  const handleExportJson = () => {
    if (organizations.length === 0) return;
    const payload = JSON.stringify(
      {
        mode,
        exportedAt: new Date().toISOString(),
        upstreamUrl: searchResponse?.upstreamUrl ?? "",
        appliedParams: searchResponse?.appliedParams ?? null,
        count: organizations.length,
        organizations,
      },
      null,
      2
    );
    downloadBlob(
      payload,
      `sheerid-schools-${mode}-${Date.now()}.json`,
      "application/json;charset=utf-8;"
    );
  };

  return (
    <div className="space-y-6">
      {/* Control Panel */}
      <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              SheerID 学校库实时查询
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              直连 <code className="font-mono">orgsearch.sheerid.net</code>，支持总库检索与按具体活动白名单池精确查校
            </p>
          </div>

          {/* Mode A / Mode B Switcher */}
          <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-700 dark:bg-zinc-800/80">
            <button
              type="button"
              onClick={() => {
                setMode("global");
                setSearchResponse(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                mode === "global"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              <span>模式 A：全局学校库</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("program");
                setSearchResponse(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                mode === "program"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>模式 B：活动专属白名单池</span>
            </button>
          </div>
        </div>

        {mode === "global" ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="md:col-span-4">
                <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  国家 / 地区（ISO 2位码）
                </label>
                <CountrySelect value={globalCountry} onChange={setGlobalCountry} />
              </div>

              <div className="md:col-span-8">
                <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  学校名称关键词（300ms 防抖自动搜索）
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="输入学校英文/拉丁名称关键词，如 University、Manila、Harvard、Istanbul..."
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-9 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
                  />
                  {keyword && (
                    <button
                      type="button"
                      onClick={() => setKeyword("")}
                      className="absolute right-2.5 top-2.5 rounded p-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Organization Type Multi-select */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                <Filter className="h-3.5 w-3.5" />
                <span>学校类型：</span>
              </span>
              {ORG_TYPE_OPTIONS.map((opt) => {
                const active = selectedTypes.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleType(opt.value)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition ${
                      active
                        ? "border-indigo-500/40 bg-indigo-50 font-medium text-indigo-700 dark:border-indigo-400/40 dark:bg-indigo-500/15 dark:text-indigo-300"
                        : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400"
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono text-[10px] opacity-75">{opt.value}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Step 1: Load programId or direct orgSearchUrl */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void resolveProgramSource(programSourceInput);
              }}
              className="space-y-2.5"
            >
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                粘贴商家 SheerID 活动链接（自动提取 <code className="font-mono">programId</code>）或抓包获得的{" "}
                <code className="font-mono">orgSearchUrl</code>
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Link2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" />
                  <input
                    type="text"
                    value={programSourceInput}
                    onChange={(e) => setProgramSourceInput(e.target.value)}
                    placeholder="https://services.sheerid.com/verify/{programId}/... 或 https://orgsearch.sheerid.net/rest/organization/search?..."
                    className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50/50 pl-9 pr-9 font-mono text-xs text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  {programSourceInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setProgramSourceInput("");
                        setProgramMeta(null);
                        setDirectOrgSearchUrl(null);
                        setProgramError(null);
                        setSearchResponse(null);
                      }}
                      title="清空活动链接"
                      className="absolute right-2.5 top-2.5 rounded p-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={programLoading || !programSourceInput.trim()}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {programLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )}
                  <span>解析活动学校池</span>
                </button>
              </div>
            </form>

            {programError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{programError}</span>
              </div>
            )}

            {/* Resolved Program Pool Metadata */}
            {programMeta && (
              <div className="space-y-3 rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-4 dark:border-emerald-500/25 dark:bg-emerald-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                      <Check className="h-3 w-3" />
                      专属白名单池已就绪
                    </span>
                    {programMeta.programName && (
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {programMeta.programName}
                      </span>
                    )}
                  </div>
                  {programMeta.programId !== "direct-orgSearchUrl" && (
                    <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      programId: {programMeta.programId}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 text-[11px]">
                  {programMeta.orgSearchParams?.accountId && (
                    <span className="rounded bg-white px-2 py-0.5 font-mono text-zinc-700 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-700">
                      accountId: {programMeta.orgSearchParams.accountId}
                    </span>
                  )}
                  {programMeta.orgSearchParams?.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-white px-2 py-0.5 font-mono text-indigo-700 ring-1 ring-indigo-200 dark:bg-zinc-900 dark:text-indigo-300 dark:ring-indigo-500/30"
                    >
                      tag: {tag}
                    </span>
                  ))}
                  {programMeta.orgSearchParams?.types.map((t) => (
                    <span
                      key={t}
                      className="rounded bg-white px-2 py-0.5 font-mono text-zinc-700 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-700"
                    >
                      type: {t}
                    </span>
                  ))}
                  {!programMeta.orgSearchUrl && (
                    <span className="text-amber-700 dark:text-amber-300">
                      提示：该活动主题配置未暴露完整 orgSearchUrl，已自动降级按活动国家列表查校（也可直接粘贴抓包拿到的 orgSearchUrl 精确匹配）。
                    </span>
                  )}
                </div>

                {/* Search Input scoped to this program */}
                <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-12">
                  {programMeta.countries.length > 0 && (
                    <div className="md:col-span-4">
                      <CountrySelect
                        value={programCountryOverride}
                        onChange={setProgramCountryOverride}
                        allowedCodes={programMeta.countries}
                        allowAll
                        allLabel={`活动默认全部国家 (${programMeta.countries.length})`}
                      />
                    </div>
                  )}
                  <div
                    className={
                      programMeta.countries.length > 0 ? "md:col-span-8" : "md:col-span-12"
                    }
                  >
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" />
                      <input
                        type="text"
                        value={keyword}
                        onChange={(e) => setKeyword(e.target.value)}
                        placeholder="在该活动专属白名单学校池中搜索校名（300ms 防抖自动搜索）..."
                        className="h-10 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-9 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      />
                      {keyword && (
                        <button
                          type="button"
                          onClick={() => setKeyword("")}
                          className="absolute right-2.5 top-2.5 rounded p-0.5 text-zinc-400 hover:text-zinc-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Results Section */}
      <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/90">
        {/* Result Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50/70 px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <School className="h-4 w-4 text-indigo-500" />
            <span className="font-semibold text-zinc-800 dark:text-zinc-100">查询结果</span>
            {searching ? (
              <span className="inline-flex items-center gap-1.5 text-zinc-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在实时检索...
              </span>
            ) : searchResponse?.ok ? (
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                {organizations.length} 所学校
              </span>
            ) : null}

            {searchResponse?.upstreamUrl && (
              <span
                title={searchResponse.upstreamUrl}
                className="hidden max-w-md truncate font-mono text-[11px] text-zinc-400 lg:inline"
              >
                {searchResponse.upstreamUrl}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={organizations.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出 CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={organizations.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <FileJson className="h-3.5 w-3.5" />
              <span>导出 JSON</span>
            </button>
          </div>
        </div>

        {/* Loading Skeleton */}
        {searching && (
          <div className="divide-y divide-zinc-100 p-4 dark:divide-zinc-800/80">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex animate-pulse items-center justify-between gap-4 py-3">
                <div className="h-4 w-2/5 rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-4 w-20 rounded bg-zinc-100 dark:bg-zinc-800/70" />
                <div className="h-4 w-28 rounded bg-zinc-100 dark:bg-zinc-800/70" />
                <div className="h-4 w-24 rounded bg-zinc-200 dark:bg-zinc-800" />
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {!searching && searchResponse && !searchResponse.ok && (
          <div className="p-6">
            <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {searchResponse.errorType === "RATE_LIMITED"
                    ? "接口请求过于频繁（HTTP 429）"
                    : searchResponse.errorType === "WHITELIST_BLOCKED"
                    ? "安全白名单拦截"
                    : "网络或 SheerID 查校接口异常"}
                </div>
                <p>{searchResponse.errorMessage}</p>
              </div>
            </div>
          </div>
        )}

        {/* Idle Prompt State */}
        {!searching && !searchResponse && (
          <div className="px-6 py-14 text-center text-xs text-zinc-400 dark:text-zinc-500">
            <School className="mx-auto mb-3 h-8 w-8 opacity-40" />
            {mode === "global" ? (
              <p>选择国家并在上方输入学校关键词（如 University / College / Institute）即可实时查询</p>
            ) : (
              <p>请先粘贴活动链接或抓包 orgSearchUrl 并点击「解析活动学校池」</p>
            )}
          </div>
        )}

        {/* Empty Result State */}
        {!searching && searchResponse?.ok && organizations.length === 0 && (
          <div className="px-6 py-14 text-center text-xs text-zinc-500 dark:text-zinc-400">
            <Search className="mx-auto mb-3 h-8 w-8 opacity-35" />
            <p className="font-medium text-zinc-700 dark:text-zinc-300">未搜索到匹配的学校</p>
            <p className="mt-1 text-[11px] text-zinc-400">
              可尝试缩短关键词、去掉缩写符号，或检查所选国家与学校类型筛选条件
            </p>
          </div>
        )}

        {/* Results Table (Desktop) & Card List (Mobile) */}
        {!searching && searchResponse?.ok && organizations.length > 0 && (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/50 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-400">
                    <th className="px-5 py-3">学校标准全称（点击复制防拼错）</th>
                    <th className="px-4 py-3">Organization ID</th>
                    <th className="px-4 py-3">城市 / 地区</th>
                    <th className="px-4 py-3">国家</th>
                    <th className="px-4 py-3">类型</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {organizations.map((org) => {
                    const orgKey = String(org.idExtended ?? org.id);
                    const country = getCountryInfo(org.country);
                    const location = extractLocationFromOrg(org);
                    const isCopied = copiedId === orgKey;

                    return (
                      <tr
                        key={orgKey}
                        className="transition hover:bg-zinc-50/90 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-zinc-900 dark:text-zinc-100">
                              {org.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyOrgName(org)}
                              className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition ${
                                isCopied
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                              }`}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  <span>已复制</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>复制</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-zinc-600 tabular-nums dark:text-zinc-300">
                          {org.id}
                        </td>
                        <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">
                          {location}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                          {country ? (
                            <span className="inline-flex items-center gap-1.5">
                              <CountryFlag code={country.code} title={country.nameZh} />
                              <span className="font-mono text-[11px] text-zinc-500">
                                {country.code}
                              </span>
                              <span>{country.nameZh}</span>
                            </span>
                          ) : (
                            org.country ?? "—"
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                            <span>{formatOrgTypeLabel(org.type)}</span>
                            {org.type && (
                              <span className="font-mono text-[10px] text-zinc-400">
                                {org.type}
                              </span>
                            )}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="divide-y divide-zinc-200 md:hidden dark:divide-zinc-800">
              {organizations.map((org) => {
                const orgKey = String(org.idExtended ?? org.id);
                const country = getCountryInfo(org.country);
                const location = extractLocationFromOrg(org);
                const isCopied = copiedId === orgKey;

                return (
                  <div key={orgKey} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {org.name}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyOrgName(org)}
                        className="shrink-0 rounded-md border border-zinc-200 bg-zinc-50 p-1.5 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        title="复制学校标准全称"
                      >
                        {isCopied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="font-mono">ID: {org.id}</span>
                      {location !== "—" && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {location}
                        </span>
                      )}
                      {country && (
                        <span className="inline-flex items-center gap-1">
                          <CountryFlag code={country.code} title={country.nameZh} size="sm" />
                          <span className="font-mono">{country.code}</span>
                          <span>{country.nameZh}</span>
                        </span>
                      )}
                      {org.type && (
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-zinc-800">
                          {org.type}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
