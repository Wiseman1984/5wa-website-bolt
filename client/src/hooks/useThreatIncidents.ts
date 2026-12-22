import { useCallback, useEffect, useState } from "react";
import { type ThreatIncident } from "@/components/ThreatDashboard";
import { supabase } from "@/lib/supabase";
import { filterPhysicalSecurityIncidents } from "@shared/threatRelevance";

const INCIDENT_PAGE_SIZE = 1000;

// Syndicated stories (different URLs, identical headline) arrive as separate rows;
// keep only the earliest row per normalized title so one event appears once.
function dedupeByTitle(incidents: ThreatIncident[]): ThreatIncident[] {
  const seenTitles = new Map<string, ThreatIncident>();
  for (const incident of incidents) {
    const titleKey = incident.title.trim().toLowerCase().replace(/\s+/g, " ");
    const existing = seenTitles.get(titleKey);
    if (!existing || incident.published_at.localeCompare(existing.published_at) < 0) {
      seenTitles.set(titleKey, incident);
    }
  }
  return Array.from(seenTitles.values());
}

async function fetchAllIncidents(): Promise<ThreatIncident[]> {
  const allIncidents: ThreatIncident[] = [];
  let pageStart = 0;

  while (true) {
    const { data, error } = await supabase
      .from("threat_incidents")
      .select("id, country, published_at, attack_type, title, source_url, latitude, longitude, severity, ai_summary")
      .neq("country", "Unknown")
      .order("published_at", { ascending: false })
      .range(pageStart, pageStart + INCIDENT_PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const page = (data ?? []) as ThreatIncident[];
    allIncidents.push(...page);

    if (page.length < INCIDENT_PAGE_SIZE) {
      return allIncidents;
    }

    pageStart += INCIDENT_PAGE_SIZE;
  }
}

interface UseThreatIncidentsResult {
  incidents: ThreatIncident[];
  timelineIncidents: ThreatIncident[];
  filteredIncidents: ThreatIncident[];
  setTimelineIncidents: (nextIncidents: ThreatIncident[]) => void;
  setFilteredIncidents: (nextIncidents: ThreatIncident[]) => void;
  loading: boolean;
  error: boolean;
}

export function useThreatIncidents(): UseThreatIncidentsResult {
  const [incidents, setIncidents] = useState<ThreatIncident[]>([]);
  const [timelineIncidents, setTimelineIncidents] = useState<ThreatIncident[]>([]);
  const [filteredIncidents, setFilteredIncidents] = useState<ThreatIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    setError(false);

    void fetchAllIncidents()
      .then((data) => {
        if (cancelled) return;

        const nextIncidents = dedupeByTitle(filterPhysicalSecurityIncidents(data));
        setIncidents(nextIncidents);
        setTimelineIncidents(nextIncidents);
        setFilteredIncidents(nextIncidents);
        setLoading(false);
      })
      .catch((loadError: unknown) => {
        console.error("Failed to load threat incidents", loadError);
        if (cancelled) return;
        setError(true);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleTimeFilter = useCallback((nextIncidents: ThreatIncident[]) => {
    setTimelineIncidents(nextIncidents);
    setFilteredIncidents(nextIncidents);
  }, []);

  const handleFilterChange = useCallback((nextIncidents: ThreatIncident[]) => {
    setFilteredIncidents(nextIncidents);
  }, []);

  return {
    incidents,
    timelineIncidents,
    filteredIncidents,
    setTimelineIncidents: handleTimeFilter,
    setFilteredIncidents: handleFilterChange,
    loading,
    error,
  };
}
