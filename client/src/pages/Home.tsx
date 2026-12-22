import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownRight, ShieldCheck } from "lucide-react";
import Navigation from "@/components/Navigation";
import Footer from "@/components/Footer";
import ThreatMapSection from "@/components/ThreatMapSection";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useThreatIncidents } from "@/hooks/useThreatIncidents";
import type { ThreatIncident } from "@/components/ThreatDashboard";

export default function Home() {
  usePageMeta({ title: "$5WA | Physical Threat Intelligence", description: "A live 3D threat map of physical security incidents targeting crypto holders, plus practical defense tools.", url: "https://5wa.io" });
  const {
    incidents,
    timelineIncidents,
    filteredIncidents,
    setTimelineIncidents,
    setFilteredIncidents,
    loading,
    error,
  } = useThreatIncidents();

  const latestIncidentDate = useMemo(() => {
    if (incidents.length === 0) return null;
    return incidents.reduce((latest, incident) => (incident.published_at > latest ? incident.published_at : latest), "");
  }, [incidents]);

  const topCountries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const incident of filteredIncidents) {
      counts.set(incident.country, (counts.get(incident.country) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [filteredIncidents]);

  const heroCountries = topCountries.slice(0, 3);

  useEffect(() => {
    if (window.location.hash === "#threat-map") {
      window.setTimeout(() => document.getElementById("threat-map")?.scrollIntoView({ behavior: "smooth" }), 150);
    }
  }, []);

  return <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]"><Navigation /><main>
    <section className="relative overflow-hidden border-b border-cyan-400/10 px-4 py-20 md:py-28"><div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(6,182,212,0.2),transparent_48%)]" /><div className="container relative z-10 max-w-5xl"><div className="grid items-center gap-10 lg:grid-cols-[1.18fr_0.82fr]"><div><div className="mb-6 inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-cyan-200"><ShieldCheck className="h-4 w-4" /> Proof of Build</div><h1 className="max-w-2xl text-5xl font-black leading-[1.05] tracking-tight sm:text-6xl lg:max-w-3xl lg:text-5xl">A $5 wrench beats a $500 hardware wallet.</h1><p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-400">Most meme coins have a JPEG. We have a 3D globe, physical threat intelligence, and tools that make the joke useful.</p><div className="mt-8 flex flex-wrap gap-3"><a href="#threat-map" className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-black text-black transition hover:bg-cyan-200"><Activity className="h-4 w-4" /> View the Threat Map</a><a href="/defense-hub" className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-5 py-3 text-sm font-bold text-cyan-100 transition hover:bg-cyan-400/20"><ShieldCheck className="h-4 w-4" /> Defense Hub</a></div></div><ThreatMapPreview incidents={filteredIncidents} loading={loading} error={error} latestIncidentDate={latestIncidentDate} topCountries={heroCountries} /></div></div></section>
    <ThreatMapSection incidents={incidents} timelineIncidents={timelineIncidents} filteredIncidents={filteredIncidents} onTimeFilter={setTimelineIncidents} onFilterChange={setFilteredIncidents} loading={loading} error={error} />
    <section className="container max-w-5xl px-4 py-10"><div className="rounded-2xl border border-[var(--brand-yellow)]/25 bg-[var(--brand-yellow)]/5 p-5 md:p-7"><p className="text-sm leading-relaxed text-yellow-100"><strong>The Pivot Story.</strong> We spent months building a serious B2B crypto security platform. Nobody cared. So we turned it into a 100% fair-launch meme token backed by actual Proof of Build.</p></div><div className="mt-6 grid gap-4 md:grid-cols-3"><Stat title="Supply" value="1,000,000,000 $5WA" /><Stat title="Circulation" value="100% fair launch" /><Stat title="Rules" value="0% Tax · No Mint" /></div></section>
    <section className="container max-w-5xl px-4 pb-16"><div className="rounded-2xl border border-[var(--brand-cyan)]/20 bg-[var(--bg-surface)] p-8 text-center"><p className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-300">Proof of Helmet</p><h2 className="mt-2 text-3xl font-black">How thick is your skull?</h2><p className="mt-3 text-slate-400">Take the Skull Check, get your defense tier, and share your result card on X.</p><a href="/defense-hub" className="mt-5 inline-block rounded-xl bg-cyan-300 px-5 py-3 text-sm font-black text-black">Take the Skull Check →</a></div></section>
  </main><Footer /></div>;
}

interface ThreatMapPreviewProps {
  incidents: ThreatIncident[];
  loading: boolean;
  error: boolean;
  latestIncidentDate: string | null;
  topCountries: Array<[string, number]>;
}

function ThreatMapPreview({ incidents, loading, error, latestIncidentDate, topCountries }: ThreatMapPreviewProps) {
  const total = incidents.length;
  const last30d = useMemo(() => incidents.filter((incident) => new Date(incident.published_at).getTime() > Date.now() - 30 * 86400000).length, [incidents]);
  const [pulseOn, setPulseOn] = useState(false);

  useEffect(() => {
    if (!loading && !error && total > 0) setPulseOn(true);
  }, [loading, error, total]);

  return (
    <a href="#threat-map" className="group relative block overflow-hidden rounded-2xl border border-[var(--brand-cyan)]/25 bg-[var(--bg-surface)] p-6 transition hover:border-[var(--brand-cyan)]/50 hover:shadow-[0_0_32px_rgba(6,182,212,0.15)]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--brand-cyan)]">Live Threat Intelligence</p>
        <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
          <span className={`h-2 w-2 rounded-full ${pulseOn ? "animate-pulse bg-emerald-400" : "bg-[var(--text-muted)]"}`} />
          {loading ? "Syncing" : error ? "Offline" : "Live"}
        </span>
      </div>
      <p className="mt-4 text-5xl font-black leading-none text-[var(--brand-cyan)]">{loading ? "—" : total}</p>
      <p className="mt-1 text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">Incidents tracked · {last30d} in last 30 days</p>
      <dl className="mt-5 space-y-2">
        {topCountries.map(([country, count]) => (
          <div key={country} className="flex items-center justify-between gap-3 border-b border-white/5 pb-2">
            <dt className="text-sm font-semibold text-[var(--text-primary)]">{country}</dt>
            <dd className="text-sm font-black text-[var(--brand-cyan)]">{count}</dd>
          </div>
        ))}
        {!loading && !error && topCountries.length === 0 && (
          <div className="border-b border-white/5 pb-2 text-sm text-[var(--text-muted)]">No incidents match the current filters.</div>
        )}
      </dl>
      <p className="mt-4 text-[11px] leading-relaxed text-[var(--text-muted)]">
        {latestIncidentDate ? `Latest incident: ${new Date(latestIncidentDate).toLocaleDateString()}` : "Monitoring global sources continuously."}
      </p>
      <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-[var(--brand-cyan)] transition group-hover:translate-x-0.5">
        Explore the map <ArrowDownRight className="h-4 w-4" />
      </span>
    </a>
  );
}

function Stat({ title, value }: { title: string; value: string }) { return <div className="rounded-xl border border-cyan-400/15 bg-[#07101d] p-5"><p className="text-xs uppercase tracking-[0.18em] text-slate-500">{title}</p><p className="mt-2 text-lg font-black text-cyan-100">{value}</p></div>; }
