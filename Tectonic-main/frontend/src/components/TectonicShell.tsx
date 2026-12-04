"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  ExternalLink,
  Layers,
  Wrench,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { RepairStudio } from "./RepairStudio";
import { LiveOpsStudio } from "./LiveOpsStudio";
import { RagStudio } from "./RagStudio";
import { EvaluationStudio } from "./EvaluationStudio";

type StudioTab = "repair" | "ops" | "rag" | "eval";

const STUDIOS: Array<{
  id: StudioTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
}> = [
  {
    id: "repair",
    label: "Repair",
    icon: Wrench,
    activeClass: "bg-selected text-accent-fg border border-accent/35 shadow-md",
  },
  {
    id: "ops",
    label: "Auto-Scaling",
    icon: Activity,
    activeClass: "bg-selected text-info border border-info/35 shadow-md",
  },
  {
    id: "rag",
    label: "RAG Chat",
    icon: BookOpen,
    activeClass: "bg-selected text-ai border border-ai/40 shadow-md",
  },
  {
    id: "eval",
    label: "Evaluation",
    icon: BarChart3,
    activeClass: "bg-selected text-success-fg border border-success/40 shadow-md",
  },
];

export function TectonicShell() {
  const [tab, setTab] = useState<StudioTab>("ops");
  const [apiOnline, setApiOnline] = useState(false);

  useEffect(() => {
    const check = () => {
      apiFetch<{ status: string }>("/api/health")
        .then((d) => setApiOnline(d.status === "ok"))
        .catch(() => setApiOnline(false));
    };
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="min-h-screen bg-canvas text-fg flex flex-col">
      {/* Archon-style Universal Studio Header — clean, no scrollbar */}
      <header className="border-b border-line-subtle bg-canvas/95 backdrop-blur-md sticky top-0 z-50 select-none">
        <div className="max-w-[1400px] mx-auto px-3 sm:px-6 h-[56px] flex items-center justify-between gap-3">
          {/* Brand */}
          <button
            onClick={() => setTab("ops")}
            className="flex items-center gap-2.5 cursor-pointer shrink-0"
          >
            <div className="w-8 h-8 rounded-panel bg-raised border border-line flex items-center justify-center text-accent-fg">
              <Layers className="w-4 h-4" />
            </div>
            <span className="text-base sm:text-lg font-semibold text-fg-strong tracking-tight">
              Tectonic
            </span>
          </button>

          {/* Center Segmented Studio Switcher (exact Archon StudioHeader pattern) */}
          <nav
            aria-label="Studios"
            className="flex items-center p-1 bg-surface border border-line rounded-panel shadow-inner gap-0.5 sm:gap-1"
          >
            {STUDIOS.map(({ id, label, icon: Icon, activeClass }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  aria-current={active ? "page" : undefined}
                  title={label}
                  className={`flex items-center gap-2 px-2.5 sm:px-3.5 py-1.5 rounded-panel text-xs sm:text-sm font-mono font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? activeClass
                      : "text-fg-subtle hover:text-fg-soft border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Status + Grafana only (Nagios button lives on its card) */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-control border border-line bg-surface text-xs font-mono text-fg-muted"
              title="FastAPI Control Plane (:8001)"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  apiOnline ? "bg-success" : "bg-danger"
                }`}
              />
              <span className="hidden sm:inline">{apiOnline ? "Online" : "Offline"}</span>
            </div>

            <a
              href="http://localhost:3009"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-control border border-line bg-surface text-xs font-mono text-fg-muted hover:text-fg-soft hover:border-line-strong transition"
            >
              <span>Grafana</span>
              <ExternalLink className="w-3 h-3 text-fg-subtle" />
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1400px] w-full mx-auto px-3 sm:px-6 py-6">
        {tab === "repair" && <RepairStudio />}
        {tab === "ops" && <LiveOpsStudio />}
        {tab === "rag" && <RagStudio />}
        {tab === "eval" && <EvaluationStudio />}
      </main>
    </div>
  );
}
