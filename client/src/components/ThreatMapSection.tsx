import { Suspense, lazy, useMemo, type ReactNode } from "react";
import { Activity, Globe2, MapPinned, ShieldAlert, Siren } from "lucide-react";
import ThreatDashboard, { type ThreatIncident } from "@/components/ThreatDashboard";
import TimelineSlider from "@/components/TimelineSlider";

const ThreatGlobe = lazy(() => import("@/components/ThreatGlobe"));

interface ThreatMapSectionProps {
  incidents: ThreatIncident[];
  timelineIncidents: ThreatIncident[];
  filteredIncidents: ThreatIncident[];
  onTimeFilter: (nextIncidents: ThreatIncident[]) => void;
  onFilterChange: (nextIncidents: ThreatIncident[]) => void;
  loading: boolean;
  error: boolean;
}

function GlobeFallback() {
  return (
    <div className="flex h-[420px] items-center justify-center rounded-2xl border border-[var(--brand-cyan)]/20 bg-[#060b14]">
      <p className="text-sm uppercase tracking-[0.18em] text-[var(--text-muted)]">Loading threat globe…</p>
    </div>
  );
}

export default function ThreatMapSection({ incidents, timelineIncidents, filteredIncidents, onTimeFilter, onFilterChange, loading, error }: ThreatMapSectionProps) {
  const recentThreats = useMemo(
    () => filteredIncidents.filter((incident) => new Date(incident.published_at).getTime() > Date.now() - 30 * 86400000).length,
    [filteredIncidents],
  );
  const countryData = useMemo(() => countBy(filteredIncidents, (incident) => incident.country).slice(0, 5), [filteredIncidents]);
  const attackData = useMemo(() => countBy(filteredIncidents, (incident) => incident.attack_type).slice(0, 5), [filteredIncidents]);
  const severityData = useMemo(() => {
    const counts = { high: 0, medium: 0, low: 0 };
    for (const incident of filteredIncidents) {
      if (incident.severity == null || incident.severity >= 7) counts.high += 1;
      else if (incident.severity >= 4) counts.medium += 1;
      else counts.low += 1;
    }
    return counts;
  }, [filteredIncidents]);
  const zones = countryData.length;

  return (
    <section id="threat-map" className="container max-w-7xl scroll-mt-20 px-4 py-10 md:py-14">
      <div className="mb-7 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--brand-cyan)]">Live Threat Intelligence</p>
          <h2 className="mt-2 text-3xl font-black tracking-tight md:text-5xl">The Wrench Attack Map</h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[var(--text-secondary)]">A living archive of real-world physical security incidents targeting crypto holders — including kidnappings, robberies, assaults, and home invasions.</p>
        </div>
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
          Live global monitoring
        </div>
      </div>

      {error && (
        <div className="mb-5 rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">
          Incidents could not be loaded right now. Please try again later.
        </div>
      )}

      {!error && !loading && incidents.length > 0 && (
        <>
          <TimelineSlider incidents={incidents} onTimeFilter={onTimeFilter} />
          <div className="relative overflow-hidden rounded-2xl border border-cyan-500/25 bg-[#040914] p-3 shadow-[0_0_40px_rgba(6,182,212,0.06)] md:p-4">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(8,72,105,0.18),transparent_52%)]" />
            <div className="relative grid items-stretch gap-3 lg:grid-cols-[208px_minmax(0,1fr)_208px]">
              <div className="order-2 grid gap-3 sm:grid-cols-2 lg:order-1 lg:grid-cols-1">
                <InsightPanel icon={<Activity className="h-4 w-4" />} title="Threat Pulse" accent="cyan">
                  <BigStat label="Tracked incidents" value={filteredIncidents.length} />
                  <PanelRow label="Last 30 days" value={recentThreats} />
                  <PanelRow label="Active zones" value={zones} />
                </InsightPanel>
                <InsightPanel icon={<ShieldAlert className="h-4 w-4" />} title="Severity Mix" accent="red">
                  <PanelRow label="High · 7–10" value={severityData.high} tone="red" />
                  <PanelRow label="Medium · 4–6" value={severityData.medium} tone="amber" />
                  <PanelRow label="Low · 1–3" value={severityData.low} tone="yellow" />
                </InsightPanel>
              </div>

              <div className="order-1 min-w-0 lg:order-2">
                <Suspense fallback={<GlobeFallback />}>
                  <ThreatGlobe incidents={filteredIncidents} />
                </Suspense>
              </div>

              <div className="order-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <InsightPanel icon={<MapPinned className="h-4 w-4" />} title="Regional Hotspots" accent="rose">
                  <RankedRows rows={countryData} tone="rose" />
                </InsightPanel>
                <InsightPanel icon={<Siren className="h-4 w-4" />} title="Attack Types" accent="amber">
                  <RankedRows rows={attackData} tone="amber" />
                </InsightPanel>
              </div>
            </div>
            <div className="relative mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-cyan-500/15 px-2 pt-3 text-[10px] uppercase tracking-[0.14em] text-slate-500">
              <span className="inline-flex items-center gap-1.5"><Globe2 className="h-3.5 w-3.5 text-cyan-400" /> Drag to rotate · Scroll to zoom</span>
              <span>Showing <strong className="text-cyan-300">{filteredIncidents.length}</strong> of {incidents.length} incidents</span>
            </div>
          </div>
          <div className="mt-4">
            <ThreatDashboard incidents={timelineIncidents} filteredIncidents={filteredIncidents} onFilterChange={onFilterChange} />
          </div>
        </>
      )}

      {!error && loading && (
        <div className="flex h-64 items-center justify-center rounded-2xl border border-[var(--brand-cyan)]/20 bg-[var(--bg-surface)]">
          <p className="text-sm uppercase tracking-[0.18em] text-[var(--text-muted)]">Loading incidents…</p>
        </div>
      )}
    </section>
  );
}

function countBy(incidents: ThreatIncident[], getKey: (incident: ThreatIncident) => string): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const incident of incidents) {
    const key = getKey(incident) || "Unknown";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort(([, first], [, second]) => second - first);
}

function InsightPanel({ icon, title, accent, children }: { icon: ReactNode; title: string; accent: "cyan" | "red" | "rose" | "amber"; children: ReactNode }) {
  const accentClasses = {
    cyan: "border-cyan-400/25 text-cyan-300",
    red: "border-red-400/25 text-red-300",
    rose: "border-rose-400/25 text-rose-300",
    amber: "border-amber-400/25 text-amber-300",
  }[accent];
  return (
    <div className={`rounded-xl border bg-[#0a111e]/90 p-3 backdrop-blur-sm ${accentClasses}`}>
      <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em]">
        {icon}
        <h3>{title}</h3>
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function BigStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border-b border-white/10 pb-2">
      <p className="text-3xl font-black leading-none text-cyan-100">{value}</p>
      <p className="mt-1 text-[10px] uppercase tracking-[0.1em] text-slate-500">{label}</p>
    </div>
  );
}

function PanelRow({ label, value, tone = "cyan" }: { label: string; value: number; tone?: "cyan" | "red" | "amber" | "yellow" }) {
  const valueColor = { cyan: "text-cyan-300", red: "text-red-300", amber: "text-amber-300", yellow: "text-yellow-300" }[tone];
  return (
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span className="truncate text-slate-400">{label}</span>
      <span className={`font-black ${valueColor}`}>{value}</span>
    </div>
  );
}

function RankedRows({ rows, tone }: { rows: Array<[string, number]>; tone: "rose" | "amber" }) {
  const max = rows[0]?.[1] ?? 1;
  const barColor = tone === "rose" ? "from-rose-500/70 to-red-400/80" : "from-amber-500/70 to-yellow-400/80";
  if (rows.length === 0) return <p className="text-[11px] text-slate-500">No data</p>;
  return rows.map(([label, count], index) => (
    <div key={label} className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="flex min-w-0 items-center gap-1.5 text-slate-400"><span className="text-slate-600">{index + 1}</span><span className="truncate">{label}</span></span>
        <span className="font-bold text-slate-300">{count}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-slate-900">
        <div className={`h-full rounded-full bg-gradient-to-r ${barColor}`} style={{ width: `${(count / max) * 100}%` }} />
      </div>
    </div>
  ));
}
