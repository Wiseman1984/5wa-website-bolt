import { Suspense, lazy, useMemo } from "react";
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
    <div className="flex h-[420px] items-center justify-center rounded-2xl border border-[var(--brand-cyan)]/20 bg-[var(--bg-surface)]">
      <p className="text-sm uppercase tracking-[0.18em] text-[var(--text-muted)]">Loading threat globe…</p>
    </div>
  );
}

export default function ThreatMapSection({ incidents, timelineIncidents, filteredIncidents, onTimeFilter, onFilterChange, loading, error }: ThreatMapSectionProps) {
  const zones = useMemo(() => new Set(filteredIncidents.map((incident) => incident.country)).size, [filteredIncidents]);
  const recentThreats = useMemo(() => filteredIncidents.filter((incident) => new Date(incident.published_at).getTime() > Date.now() - 30 * 86400000).length, [filteredIncidents]);

  return (
    <section id="threat-map" className="container max-w-7xl scroll-mt-20 px-4 py-10 md:py-14">
      <div className="mb-7">
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--brand-cyan)]">Live Threat Intelligence</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight md:text-5xl">The Wrench Attack Map</h2>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-[var(--text-secondary)]">A living archive of physical security incidents targeting crypto holders — kidnappings, robberies, home invasions. Default view is 3D; switch to the flat map inside the globe controls.</p>
      </div>

      {error && (
        <div className="mb-5 rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">
          Incidents could not be loaded right now. Please try again later.
        </div>
      )}

      <div className="mb-5 grid gap-3 md:grid-cols-3">
        <Metric label="Total Incidents" value={loading ? null : filteredIncidents.length} />
        <Metric label="Recent Threat Index" value={loading ? null : recentThreats} />
        <Metric label="Active Threat Zones" value={loading ? null : zones} />
      </div>

      {!error && !loading && incidents.length > 0 && (
        <>
          <TimelineSlider incidents={incidents} onTimeFilter={onTimeFilter} />
          <Suspense fallback={<GlobeFallback />}>
            <ThreatGlobe incidents={filteredIncidents} />
          </Suspense>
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

function Metric({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-xl border border-[var(--brand-cyan)]/20 bg-[var(--bg-surface)] p-4">
      <p className="text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">{label}</p>
      <p className="mt-2 text-2xl font-black text-[var(--brand-cyan)]">{value === null ? "—" : value}</p>
    </div>
  );
}
