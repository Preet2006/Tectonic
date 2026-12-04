"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Box,
  Cpu,
  ExternalLink,
  Flame,
  RefreshCw,
  Server,
  ShieldCheck,
  Skull,
  Sliders,
  Terminal,
} from "lucide-react";
import { apiFetch, type OpsStatus } from "@/lib/api";

export function LiveOpsStudio() {
  const [ops, setOps] = useState<OpsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Live hot-reloaded scaling policy controls
  const [policyLoaded, setPolicyLoaded] = useState(false);
  const [upCpu, setUpCpu] = useState(65);
  const [downCpu, setDownCpu] = useState(25);
  const [upLatMs, setUpLatMs] = useState(350);
  const [maxReplicas, setMaxReplicas] = useState(3);
  const [policySavedMsg, setPolicySavedMsg] = useState<string | null>(null);

  const fetchOps = useCallback(async () => {
    try {
      const data = await apiFetch<OpsStatus>("/api/ops/status");
      setOps(data);
      setError(null);
      if (!policyLoaded) {
        setUpCpu(Math.round(data.autoscaler.scale_up_threshold_pct ?? 65));
        setDownCpu(Math.round(data.autoscaler.scale_down_threshold_pct ?? 25));
        setUpLatMs(Math.round(data.autoscaler.scale_up_latency_ms ?? 350));
        setMaxReplicas(data.autoscaler.max_replicas ?? 3);
        setPolicyLoaded(true);
      }
    } catch {
      setError("Control plane (:8001) offline. Start `python api_server.py` inside WSL.");
    }
  }, [policyLoaded]);

  async function saveLivePolicy() {
    setBusyAction("policy");
    setPolicySavedMsg(null);
    try {
      await apiFetch("/api/ops/policy", {
        method: "POST",
        body: JSON.stringify({
          scale_up_cpu_pct: upCpu,
          scale_down_cpu_pct: downCpu,
          scale_up_latency_ms: upLatMs,
          max_replicas: maxReplicas,
        }),
      });
      setPolicySavedMsg("Policy hot-reloaded into autoscaler.py");
      await fetchOps();
      setTimeout(() => setPolicySavedMsg(null), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save policy");
    } finally {
      setBusyAction(null);
    }
  }

  useEffect(() => {
    fetchOps();
    const id = setInterval(fetchOps, 2000);
    return () => clearInterval(id);
  }, [fetchOps]);

  async function launchLoadBurst() {
    setBusyAction("load");
    try {
      await apiFetch("/api/ops/load-burst", {
        method: "POST",
        body: JSON.stringify({ duration_s: 25, concurrency: 10, rounds: 120000 }),
      });
      await fetchOps();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load burst failed");
    } finally {
      setBusyAction(null);
    }
  }

  async function triggerScale(replicas: number) {
    setBusyAction(`scale-${replicas}`);
    try {
      await apiFetch("/api/ops/scale", {
        method: "POST",
        body: JSON.stringify({ replicas }),
      });
      await fetchOps();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scale failed");
    } finally {
      setBusyAction(null);
    }
  }

  async function simulateOutage() {
    setBusyAction("outage");
    try {
      await apiFetch("/api/ops/simulate-outage", { method: "POST" });
      await fetchOps();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Outage injection failed");
    } finally {
      setBusyAction(null);
    }
  }

  const distEntries = Object.entries(ops?.load_burst.container_distribution || {});
  const totalServed = distEntries.reduce((acc, [, n]) => acc + n, 0) || 1;

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-panel border border-warning/40 bg-warning/10 px-4 py-3 text-xs font-mono text-warning-fg">
          {error}
        </div>
      )}

      {/* Top Action & Proof Header */}
      <div className="rounded-panel border border-line bg-surface p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-mono font-bold text-fg-strong flex items-center gap-2">
            <Activity className="w-4 h-4 text-accent-fg" />
            Real Docker Horizontal Auto-Scaler &amp; Nagios Core Active Watchdog
          </h2>
          <p className="text-xs text-fg-muted mt-0.5">
            Backed by live Linux cgroup stats (`container.stats()`), Nginx DNS round-robin (`:8085`), and Nagios Event Handler recovery (`:8080`).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={launchLoadBurst}
            disabled={busyAction !== null || ops?.load_burst.running}
            className="flex items-center gap-1.5 rounded-control bg-accent-strong hover:bg-accent px-3.5 py-1.5 text-xs font-mono font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>
              {ops?.load_burst.running
                ? `Load Running (${ops.load_burst.successful_requests} reqs)...`
                : "Launch Real Traffic Spike (25s)"}
            </span>
          </button>

          <button
            onClick={simulateOutage}
            disabled={busyAction !== null}
            className="flex items-center gap-1.5 rounded-control border border-danger/40 bg-danger/15 hover:bg-danger/25 px-3 py-1.5 text-xs font-mono font-semibold text-danger-fg disabled:opacity-50 cursor-pointer"
          >
            <Skull className="w-3.5 h-3.5" />
            <span>Kill Demo-App (Test Nagios)</span>
          </button>

          <div className="flex items-center rounded-control border border-line-strong bg-raised overflow-hidden">
            {[1, 2, 3].map((n) => (
              <button
                key={n}
                onClick={() => triggerScale(n)}
                disabled={busyAction !== null}
                className="px-2.5 py-1.5 text-xs font-mono text-fg-muted hover:text-fg-strong hover:bg-overlay border-r last:border-r-0 border-line cursor-pointer"
                title={`Manually scale demo-app to ${n} replica(s)`}
              >
                {n}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-panel border border-line bg-surface p-4">
          <div className="text-[11px] font-mono text-fg-muted flex items-center gap-1.5">
            <Box className="w-3.5 h-3.5 text-accent-fg" /> Active Replicas
          </div>
          <div className="text-2xl font-mono font-bold text-fg-strong mt-1">
            {ops?.active_replicas ?? 0}
            <span className="text-xs font-normal text-fg-subtle ml-1.5">
              / {ops?.autoscaler.max_replicas ?? 3} max
            </span>
          </div>
        </div>

        <div className="rounded-panel border border-line bg-surface p-4">
          <div className="text-[11px] font-mono text-fg-muted flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-warning-fg" /> Avg CPU Quota
          </div>
          <div className="text-2xl font-mono font-bold text-fg-strong mt-1">
            {(ops?.avg_quota_cpu_pct ?? 0).toFixed(1)}%
            <span className="text-[11px] font-normal text-fg-subtle ml-1.5">
              raw {(ops?.avg_raw_cpu_pct ?? 0).toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="rounded-panel border border-line bg-surface p-4">
          <div className="text-[11px] font-mono text-fg-muted flex items-center gap-1.5">
            <Server className="w-3.5 h-3.5 text-info" /> Avg RAM / Replica
          </div>
          <div className="text-2xl font-mono font-bold text-fg-strong mt-1">
            {(ops?.avg_memory_mb ?? 0).toFixed(1)}
            <span className="text-xs font-normal text-fg-subtle ml-1">MiB</span>
          </div>
        </div>

        <div className="rounded-panel border border-line bg-surface p-4">
          <div className="text-[11px] font-mono text-fg-muted flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 text-success-fg" /> Nginx LB (:8085)
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-mono font-bold border ${
                ops?.lb_health.ok
                  ? "bg-success/15 text-success-fg border-success/30"
                  : "bg-danger/15 text-danger-fg border-danger/30"
              }`}
            >
              {ops?.lb_health.ok ? `OK (${ops.lb_health.latency_ms}ms)` : "DOWN / CRITICAL"}
            </span>
            <a
              href="http://localhost:8085"
              target="_blank"
              rel="noreferrer"
              className="text-xs font-mono text-accent-fg hover:underline flex items-center gap-1"
            >
              Open <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <div className="rounded-panel border border-line bg-surface p-4">
          <div className="text-[11px] font-mono text-fg-muted flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-ai" /> Nagios Core (:8080)
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-mono font-bold border ${
                ops?.nagios.reachable
                  ? "bg-success/15 text-success-fg border-success/30"
                  : "bg-warning/15 text-warning-fg border-warning/30"
              }`}
            >
              {ops?.nagios.reachable ? "LIVE GUI" : "FALLBACK PROBE"}
            </span>
            <a
              href="http://localhost:8080/nagios/cgi-bin/status.cgi?host=all"
              target="_blank"
              rel="noreferrer"
              className="text-xs font-mono text-accent-fg hover:underline flex items-center gap-1"
            >
              Open <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {/* Main Split: Real Container Stats + Nginx Round-Robin Proof */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Live Docker Container Table (ground truth mirror of `docker stats`) */}
        <div className="rounded-panel border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-mono font-bold text-fg-strong">
              Live Docker Containers (Real cgroup Stats)
            </h3>
            <span className="text-[11px] font-mono text-fg-subtle">
              Threshold: &gt;{ops?.autoscaler.scale_up_threshold_pct ?? 65}% up / &lt;
              {ops?.autoscaler.scale_down_threshold_pct ?? 25}% down
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-line text-[11px] text-fg-subtle">
                <tr>
                  <th className="py-2 pr-3">Container ID</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Quota CPU</th>
                  <th className="py-2 pr-3">Raw Core</th>
                  <th className="py-2">RAM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {ops?.containers.length ? (
                  ops.containers.map((c) => (
                    <tr key={c.id} className="hover:bg-raised/60">
                      <td className="py-2 pr-3 text-accent-fg font-semibold">{c.id}</td>
                      <td className="py-2 pr-3 text-fg-soft">{c.name}</td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-2 rounded-full bg-canvas overflow-hidden border border-line">
                            <div
                              className={`h-full ${
                                c.quota_cpu_pct >= 65
                                  ? "bg-danger"
                                  : c.quota_cpu_pct >= 35
                                  ? "bg-warning"
                                  : "bg-success"
                              }`}
                              style={{ width: `${Math.min(100, c.quota_cpu_pct)}%` }}
                            />
                          </div>
                          <span>{c.quota_cpu_pct.toFixed(1)}%</span>
                        </div>
                      </td>
                      <td className="py-2 pr-3 text-fg-muted">{c.raw_cpu_pct.toFixed(1)}%</td>
                      <td className="py-2 text-fg-muted">{c.memory_mb.toFixed(1)} MiB</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-fg-subtle">
                      No running `demo-app` containers detected. Start `docker compose -f scaling/docker-compose.yml up -d`.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Autoscaler Decision History */}
          <div className="pt-2 border-t border-line">
            <div className="text-[11px] font-mono text-fg-muted mb-2">
              Auto-Scaler Decision Log ({ops?.autoscaler.events.length ?? 0})
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {ops?.autoscaler.events.length ? (
                ops.autoscaler.events.map((ev, i) => (
                  <div
                    key={i}
                    className="rounded-control border border-line bg-raised px-3 py-1.5 text-[11px] font-mono flex items-center justify-between gap-2"
                  >
                    <span
                      className={
                        ev.action === "scale_up" ? "text-warning-fg font-bold" : "text-info font-bold"
                      }
                    >
                      {ev.action === "scale_up" ? "SCALE-OUT" : "SCALE-IN"} {ev.from_replicas} →{" "}
                      {ev.to_replicas}
                    </span>
                    <span className="text-fg-muted truncate">{ev.reason}</span>
                  </div>
                ))
              ) : (
                <div className="text-[11px] font-mono text-fg-subtle">
                  No scaling events recorded yet. Launch a traffic spike with `scaling/autoscaler.py` running.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Real Nginx Round-Robin Container ID Proof */}
        <div className="rounded-panel border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-mono font-bold text-fg-strong">
              Nginx Round-Robin Trace Proof (`served_by` Container IDs)
            </h3>
            <span className="text-[11px] font-mono text-fg-muted">
              Avg latency: {ops?.load_burst.avg_latency_ms ?? 0} ms
            </span>
          </div>

          {distEntries.length > 0 ? (
            <div className="space-y-2">
              {distEntries.map(([cid, count]) => {
                const pct = Math.round((count / totalServed) * 100);
                return (
                  <div key={cid} className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-accent-fg font-semibold">container {cid}</span>
                      <span className="text-fg-muted">
                        {count} reqs ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-canvas border border-line overflow-hidden">
                      <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-control border border-dashed border-line-strong bg-canvas/50 p-4 text-xs font-mono text-fg-subtle text-center">
              Click &quot;Launch Real Traffic Spike&quot; to watch live HTTP requests split across multiple Docker Container IDs.
            </div>
          )}

          <div className="pt-2 border-t border-line">
            <div className="text-[11px] font-mono text-fg-muted mb-1.5">
              Latest HTTP `/compute` Traces
            </div>
            <div className="rounded-control border border-line bg-canvas p-2.5 font-mono text-[11px] max-h-44 overflow-y-auto space-y-1">
              {ops?.load_burst.recent_traces.length ? (
                [...ops.load_burst.recent_traces].reverse().map((t, idx) => (
                  <div key={idx} className="flex items-center justify-between text-fg-soft">
                    <span>
                      served_by=<span className="text-success-fg">{t.served_by}</span>
                    </span>
                    <span className="text-fg-muted">
                      compute={t.compute_ms}ms | wall={t.wall_ms}ms
                    </span>
                  </div>
                ))
              ) : (
                <div className="text-fg-subtle">Waiting for traffic burst...</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live Multi-Signal Policy Controls & Real Docker Daemon Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Hot-Reloaded Multi-Signal Policy Controls */}
        <div className="rounded-panel border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-mono font-bold text-fg-strong flex items-center gap-2">
              <Sliders className="w-3.5 h-3.5 text-info" />
              Live Multi-Signal Scaling Policy (CPU OR Latency)
            </h3>
            <button
              onClick={saveLivePolicy}
              disabled={busyAction !== null}
              className="rounded-control bg-accent-strong hover:bg-accent px-3 py-1 text-[11px] font-mono font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              Apply Live
            </button>
          </div>
          {policySavedMsg && (
            <div className="text-[11px] font-mono text-success-fg">{policySavedMsg}</div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
            <label className="space-y-1">
              <span className="text-[10px] text-fg-muted">Scale-Up CPU %</span>
              <input
                type="number"
                min={20}
                max={95}
                value={upCpu}
                onChange={(e) => setUpCpu(Number(e.target.value))}
                className="w-full rounded-control border border-line-strong bg-canvas px-2.5 py-1.5 text-fg"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-fg-muted">Scale-Down CPU %</span>
              <input
                type="number"
                min={5}
                max={60}
                value={downCpu}
                onChange={(e) => setDownCpu(Number(e.target.value))}
                className="w-full rounded-control border border-line-strong bg-canvas px-2.5 py-1.5 text-fg"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-fg-muted">Scale-Up Latency ms</span>
              <input
                type="number"
                min={50}
                max={3000}
                step={25}
                value={upLatMs}
                onChange={(e) => setUpLatMs(Number(e.target.value))}
                className="w-full rounded-control border border-line-strong bg-canvas px-2.5 py-1.5 text-fg"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-fg-muted">Max Replicas</span>
              <input
                type="number"
                min={1}
                max={5}
                value={maxReplicas}
                onChange={(e) => setMaxReplicas(Number(e.target.value))}
                className="w-full rounded-control border border-line-strong bg-canvas px-2.5 py-1.5 text-fg"
              />
            </label>
          </div>
          <p className="text-[11px] font-mono text-fg-subtle">
            Hot-reloaded from `scaling/policy.json` every 3s without restarting `autoscaler.py`. Current LB probe latency:{" "}
            <span className="text-info">{ops?.autoscaler.lb_latency_ms ?? 0} ms</span>.
          </p>
        </div>

        {/* Live Docker Daemon Lifecycle Events Stream */}
        <div className="rounded-panel border border-line bg-surface p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-mono font-bold text-fg-strong flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-success-fg" />
              Live Docker Daemon Events (`docker events`)
            </h3>
            <span className="text-[10px] font-mono text-fg-subtle">
              {ops?.docker_events?.length ?? 0} recent events
            </span>
          </div>
          <div className="rounded-control border border-line bg-canvas p-2.5 font-mono text-[11px] h-36 overflow-y-auto space-y-1">
            {ops?.docker_events && ops.docker_events.length > 0 ? (
              ops.docker_events.map((ev, idx) => {
                const col =
                  ev.action.startsWith("start") || ev.action.startsWith("create")
                    ? "text-success-fg"
                    : ev.action.startsWith("die") || ev.action.startsWith("kill") || ev.action.startsWith("destroy")
                    ? "text-danger-fg"
                    : "text-info";
                return (
                  <div key={idx} className="flex items-center justify-between gap-2">
                    <div className="truncate">
                      <span className={`font-bold uppercase mr-2 ${col}`}>{ev.action}</span>
                      <span className="text-accent-fg">{ev.container_id}</span>
                      <span className="text-fg-muted ml-2">{ev.name}</span>
                    </div>
                    <span className="text-[10px] text-fg-subtle shrink-0">
                      {ev.timestamp.slice(11, 19)}Z
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="text-fg-subtle">
                Listening to Docker Engine socket... Trigger a scale or outage to watch real create/start/die/destroy traces.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Nagios Core Active Monitoring & Event Handler Panel */}
      <div className="rounded-panel border border-line bg-surface p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-mono font-bold text-fg-strong flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-warning-fg" />
              Nagios Core Active Service Checks &amp; Event-Handler Self-Healing
            </h3>
            <p className="text-[11px] text-fg-muted">
              Nagios runs independent active probes every 15s and executes `tectonic_event_handler.sh` on CRITICAL outages.
            </p>
          </div>
          <a
            href="http://localhost:8080/nagios/cgi-bin/status.cgi?host=all"
            target="_blank"
            rel="noreferrer"
            className="rounded-control border border-line-strong bg-raised hover:bg-overlay px-3 py-1.5 text-xs font-mono text-accent-fg flex items-center gap-1.5"
          >
            Open Nagios Live Services (:8080) <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {(ops?.nagios.services || []).map((svc, idx) => {
            const st = svc.state.toUpperCase();
            const badge =
              st === "OK"
                ? "bg-success/15 text-success-fg border-success/30"
                : st === "WARNING"
                ? "bg-warning/15 text-warning-fg border-warning/30"
                : "bg-danger/15 text-danger-fg border-danger/30";
            return (
              <div
                key={`${svc.host}-${svc.service}-${idx}`}
                className="rounded-control border border-line bg-raised p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold text-fg-strong truncate">
                    {svc.service}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold border ${badge}`}>
                    {st}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-fg-muted line-clamp-2">
                  {svc.plugin_output || "Pending first probe..."}
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-fg-subtle">
                  <span>host: {svc.host}</span>
                  {svc.event_handler_enabled && (
                    <span className="text-ai">Event Handler ON</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {ops && ops.nagios_events.length > 0 && (
          <div className="pt-2 border-t border-line">
            <div className="text-[11px] font-mono text-fg-muted mb-1.5">
              Nagios Event-Handler Recovery Feed
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {ops.nagios_events.map((ev, i) => (
                <div
                  key={i}
                  className="rounded-control border border-line bg-canvas px-3 py-1.5 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="text-danger-fg font-semibold">
                    [{ev.state}] {ev.service}
                  </span>
                  <span className="text-fg-soft">{ev.detail}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
