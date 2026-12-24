import { createServerFn } from "@tanstack/react-start";

export type ClimateMonth = { temperature: number | null; high: number | null; low: number | null; rainMmPerDay: number | null };
export type ClimateNormals = { source: string; months: ClimateMonth[] } | null;

export const getClimateNormals = createServerFn({ method: "GET" })
  .validator((input: { lat: number; lon: number }) => input)
  .handler(async ({ data }): Promise<ClimateNormals> => {
    try {
      const url = new URL("https://power.larc.nasa.gov/api/temporal/climatology/point");
      url.search = new URLSearchParams({ parameters: "T2M,T2M_MAX,T2M_MIN,PRECTOTCORR", community: "AG", longitude: String(data.lon), latitude: String(data.lat), format: "JSON" }).toString();
      const response = await fetch(url);
      if (!response.ok) return null;
      const json = await response.json() as { properties?: { parameter?: Record<string, Record<string, number>> } };
      const params = json.properties?.parameter;
      if (!params) return null;
      const keys = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      const value = (name: string, key: string) => {
        const n = params[name]?.[key];
        return n == null || !Number.isFinite(n) || n <= -900 ? null : n;
      };
      return { source: "NASA POWER long-term monthly climatology", months: keys.map((key) => ({ temperature: value("T2M", key), high: value("T2M_MAX", key), low: value("T2M_MIN", key), rainMmPerDay: value("PRECTOTCORR", key) })) };
    } catch {
      return null;
    }
  });
