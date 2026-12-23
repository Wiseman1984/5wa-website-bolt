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
    <section className="relative overflow-hidden border-b border-cyan-400/10 px-4 py-20 md:py-28"><div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(6,182,212,0.2),transparent_48%)]" /><div className="container relative z-10 max-w-7xl"><div className="grid items-center gap-10 lg:grid-cols-[1.18fr_0.82fr]"><div><div className="mb-6 inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-cyan-200"><ShieldCheck className="h-4 w-4" /> Proof of Build</div><h1 className="max-w-2xl text-5xl font-black leading-[1.05] tracking-tight sm:text-6xl lg:max-w-3xl lg:text-5xl">A $5 wrench beats a $500 hardware wallet.</h1><p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-400">Most meme coins have a JPEG. We have a 3D globe, real-world threat intelligence, and tools that make the joke useful.</p><div className="mt-8 flex flex-wrap gap-3"><a href="#threat-map" className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-black text-black transition hover:bg-cyan-200"><Activity className="h-4 w-4" /> View the Threat Map</a><a href="/defense-hub" className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-5 py-3 text-sm font-bold text-cyan-100 transition hover:bg-cyan-400/20"><ShieldCheck className="h-4 w-4" /> Defense Hub</a></div></div><ThreatMapPreview incidents={filteredIncidents} loading={loading} error={error} latestIncidentDate={latestIncidentDate} topCountries={heroCountries} /></div></div></section>
    <ThreatMapSection incidents={incidents} timelineIncidents={timelineIncidents} filteredIncidents={filteredIncidents} onTimeFilter={setTimelineIncidents} onFilterChange={setFilteredIncidents} loading={loading} error={error} />
    <section className="container max-w-7xl px-4 py-10"><div className="rounded-2xl border border-[var(--brand-yellow)]/25 bg-[var(--brand-yellow)]/5 p-5 md:p-7"><p className="text-sm leading-relaxed text-yellow-100"><strong>The Pivot Story.</strong> We spent months building a serious B2B crypto security platform. Nobody cared. So we turned it into a 100% fair-launch meme token backed by actual Proof of Build.</p></div><div className="mt-6 grid gap-4 md:grid-cols-3"><Stat title="Supply" value="1,000,000,000 $5WA" /><Stat title="Circulation" value="100% fair launch" /><Stat title="Rules" value="0% Tax · No Mint" /></div></section>
    <section className="container max-w-7xl px-4 pb-16"><div className="rounded-2xl border border-[var(--brand-cyan)]/20 bg-[var(--bg-surface)] p-8 text-center"><p className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-300">Proof of Helmet</p><h2 className="mt-2 text-3xl font-black">How thick is your skull?</h2><p className="mt-3 text-slate-400">Take the Skull Check, get your defense tier, and share your result card on X.</p><a href="/defense-hub" className="mt-5 inline-block rounded-xl bg-cyan-300 px-5 py-3 text-sm font-black text-black">Take the Skull Check →</a></div></section>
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
    <a href="#threat-map" className="group relative block overflow-hidden rounded-2xl border border-[var(--brand-cyan)]/25 bg-[var(--bg-surface)] p-3 transition hover:border-[var(--brand-cyan)]/50 hover:shadow-[0_0_32px_rgba(6,182,212,0.15)] sm:p-4">
      <div className="relative aspect-[1.15/1] overflow-hidden rounded-xl border border-cyan-300/15 bg-[#020916]">
        <img src="/threat-map-preview.webp" alt="Futuristic globe showing global physical security threat locations" className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.03]" loading="eager" decoding="async" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#020916]/90 via-transparent to-[#020916]/15" />
        <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full border border-cyan-300/25 bg-[#02101dcc] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-200 backdrop-blur-sm">
          <span className={`h-1.5 w-1.5 rounded-full ${pulseOn ? "animate-pulse bg-emerald-400" : "bg-slate-500"}`} />
          {loading ? "Syncing" : error ? "Offline" : "Live threat map"}
        </div>
        <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-2xl font-black leading-none text-white">{loading ? "—" : total}</p>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-cyan-100/75">Incidents tracked</p>
          </div>
          <span className="rounded-full border border-red-300/30 bg-red-400/15 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-red-100">Physical threats</span>
        </div>
      </div>
      <div className="px-1 pt-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-[var(--text-primary)]">Live Threat Map Preview</p>
          <ArrowDownRight className="h-4 w-4 text-[var(--brand-cyan)] transition group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]">
          <span>{last30d} in last 30 days</span>
          {topCountries.slice(0, 2).map(([country, count]) => <span key={country} className="rounded-full border border-white/10 px-2 py-1">{country} · {count}</span>)}
        </div>
        <p className="mt-2 text-[11px] text-[var(--text-muted)]">
          {latestIncidentDate ? `Latest incident: ${new Date(latestIncidentDate).toLocaleDateString()}` : "Monitoring global sources continuously."}
        </p>
      </div>
    </a>
  );
}

function Stat({ title, value }: { title: string; value: string }) { return <div className="rounded-xl border border-cyan-400/15 bg-[#07101d] p-5"><p className="text-xs uppercase tracking-[0.18em] text-slate-500">{title}</p><p className="mt-2 text-lg font-black text-cyan-100">{value}</p></div>; }
