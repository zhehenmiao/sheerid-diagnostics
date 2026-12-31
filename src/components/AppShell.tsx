"use client";

import React, { useState } from "react";
import { Activity, Moon, School, ShieldCheck, Sun } from "lucide-react";
import { useTheme } from "./ThemeProvider";
import { StatusDiagnosticsTab } from "./StatusDiagnosticsTab";
import { SchoolSearchTab, type PrefillProgramTarget } from "./SchoolSearchTab";

type ActiveTab = "diagnostics" | "schools";

export function AppShell() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("diagnostics");
  const [prefillProgram, setPrefillProgram] = useState<PrefillProgramTarget | null>(null);
  const { theme, toggleTheme } = useTheme();

  const handleJumpToProgramOrgs = (payload: {
    programId?: string | null;
    orgSearchUrl?: string | null;
  }) => {
    setPrefillProgram({
      programId: payload.programId,
      orgSearchUrl: payload.orgSearchUrl,
      nonce: Date.now(),
    });
    setActiveTab("schools");
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 transition-colors dark:bg-zinc-950 dark:text-zinc-100">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-20 border-b border-zinc-200/90 bg-white/85 backdrop-blur-md dark:border-zinc-800/90 dark:bg-zinc-950/85">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand Title */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-zinc-900 sm:text-base dark:text-zinc-50">
                SheerID 学生认证查校与进度诊断平台
              </h1>
              <div className="flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="h-3 w-3" />
                  直连官方公开接口
                </span>
                <span className="hidden sm:inline">·</span>
                <span className="hidden font-mono text-[10px] sm:inline">
                  services.sheerid.com / orgsearch.sheerid.net
                </span>
              </div>
            </div>
          </div>

          {/* Right Controls: Dual Tab Navigation + Theme Switch */}
          <div className="flex items-center gap-2.5">
            <nav
              aria-label="主导航"
              className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <button
                type="button"
                onClick={() => setActiveTab("diagnostics")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "diagnostics"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span>认证进度诊断</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("schools")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "schools"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                <School className="h-3.5 w-3.5" />
                <span>学校库查询</span>
              </button>
            </nav>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="切换浅色/深色模式"
              title={theme === "dark" ? "切换至浅色模式" : "切换至深色模式"}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area (keep both tabs mounted via hidden so state/history persists smoothly) */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className={activeTab === "diagnostics" ? "block" : "hidden"}>
          <StatusDiagnosticsTab onJumpToProgramOrgs={handleJumpToProgramOrgs} />
        </div>
        <div className={activeTab === "schools" ? "block" : "hidden"}>
          <SchoolSearchTab prefillProgram={prefillProgram} />
        </div>
      </main>

      {/* Minimal Technical Footer */}
      <footer className="mt-10 border-t border-zinc-200/80 py-5 text-center text-[11px] text-zinc-400 dark:border-zinc-800/80 dark:text-zinc-500">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4">
          <span>
            服务端代理严格域名白名单：
            <code className="ml-1 font-mono text-zinc-600 dark:text-zinc-400">
              services.sheerid.com
            </code>{" "}
            /{" "}
            <code className="font-mono text-zinc-600 dark:text-zinc-400">
              orgsearch.sheerid.net
            </code>
          </span>
          <span>·</span>
          <span>所有查询均为实时上游响应，不含任何本地伪造数据</span>
        </div>
      </footer>
    </div>
  );
}
