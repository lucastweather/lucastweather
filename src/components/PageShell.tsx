import Header from "./Header";
import type { ReactNode } from "react";

export default function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="dashboard-main flex-1 max-w-[1400px] w-full mx-auto px-4 lg:px-8">
        {children}
      </main>
      <footer className="border-t border-border mt-12 py-7 text-center text-[11px] tracking-wide text-muted-foreground">
        <span className="font-semibold text-foreground/80">Lucast Weather</span>
        <span className="mx-2 text-border">·</span>
        AI hyperlocal forecasts
        <span className="mx-2 text-border">·</span>
        ECMWF IFS/ENS/AIFS (CC BY 4.0), NOAA/NCEP GFS/GEFS/HRRR/RRFS, and ECCC HRDPS model data
        <span className="mx-2 text-border">·</span>
        NOAA and NWS observations
        <span className="mx-2 text-border">·</span>
        USGS seismic data
      </footer>
    </div>
  );
}
