import { useEffect, useState } from "react";
import { fetchCollectionByProgrammes, type DashboardRecord } from "@/lib/dashboard-api";

export function useCollectionByProgrammes<T = Record<string, unknown>>(path: string, programmes: string[], options?: { limit?: number }) {
  const [records, setRecords] = useState<DashboardRecord<T>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchCollectionByProgrammes<T>(path, programmes, options)
      .then((rows) => active && setRecords(rows))
      .catch((reason) => active && setError(reason instanceof Error ? reason : new Error(String(reason))))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [path, programmes.join(","), options?.limit]);
  return { records, loading, error, refresh: () => undefined };
}
