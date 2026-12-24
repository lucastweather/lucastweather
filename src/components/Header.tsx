import { useEffect } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Cloud, Map, ShieldAlert, Heart, Moon, Sun, Crown, House, CalendarDays } from "lucide-react";
import CitySearch from "./CitySearch";
import { useCity, useHomeCity } from "@/lib/city-store";
import { updatePreferences, usePreferences } from "@/lib/preferences";

const tabs = [
  { to: "/", label: "Weather", icon: Cloud },
  { to: "/radar", label: "Radar & Maps", icon: Map },
  { to: "/alerts", label: "Alerts", icon: ShieldAlert },
  { to: "/climate", label: "Climate", icon: CalendarDays },
  { to: "/premium", label: "Premium", icon: Crown },
  { to: "/", hash: "donate", label: "Donate", icon: Heart },
] as const;

export default function Header() {
  const [city, setCity] = useCity();
  const [home, setHome] = useHomeCity();
  const loc = useLocation();
  const { theme, units } = usePreferences();

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  return (
    <header className="site-header sticky top-0 z-30 backdrop-blur-xl border-b">
      <div className="max-w-[1400px] mx-auto px-4 lg:px-6 min-h-[76px] py-3 flex items-center gap-4 flex-wrap">
        <Link to="/" className="flex items-center gap-3 font-semibold tracking-tight shrink-0 group">
          <span className="brand-mark size-10 rounded-2xl grid place-items-center transition-transform group-hover:-rotate-3 group-hover:scale-105">
            <Cloud className="size-5" strokeWidth={2.2} />
          </span>
          <span className="leading-tight">
            <span className="block text-[15px] tracking-[-0.04em] font-bold text-foreground">Lucast</span>
            <span className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-[0.16em]">Weather</span>
          </span>
        </Link>

        <div className="flex-1 min-w-[220px] max-w-xl">
          <CitySearch currentCity={city} />
        </div>

        <nav className="flex items-center gap-1.5 flex-wrap ml-auto">
          <button
            type="button"
            onClick={() => home ? setCity(home) : setHome(city)}
            title={home ? `Go to home: ${home.name}` : `Set ${city.name} as home`}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13px] font-semibold text-muted-foreground hover:text-foreground hover:bg-accent/70 border border-border"
          >
            <House className="size-4" />
            <span className="hidden md:inline">{home ? "Home" : "Set home"}</span>
          </button>
          {tabs.map(({ to, label, icon: Icon, ...linkProps }) => {
            const active = label === "Donate"
              ? loc.hash.includes("donate")
              : loc.pathname === to || (to !== "/" && loc.pathname.startsWith(to));
            return (
              <Link
                key={label}
                to={to}
                {...linkProps}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13px] font-semibold transition-all ${
                  active
                    ? "bg-primary text-primary-foreground border border-primary shadow-[0_5px_13px_-8px_var(--primary)]"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent/70 border border-transparent"
                }`}
              >
                <Icon className="size-4" />
                <span className="hidden md:inline">{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 w-full md:w-auto md:ml-2 md:pl-3 md:border-l border-border">
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-background/80 p-1" role="group" aria-label="Units">
            {(["imperial", "metric"] as const).map((system) => (
              <button
                key={system}
                type="button"
                onClick={() => updatePreferences({ units: system })}
                aria-pressed={units === system}
                aria-label={`${system === "imperial" ? "Imperial" : "Metric"} units`}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  units === system
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {system === "imperial" ? "°F · mph" : "°C · km/h"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => updatePreferences({ theme: theme === "dark" ? "light" : "dark" })}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            className="size-9 shrink-0 rounded-xl border border-border bg-background/80 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors grid place-items-center"
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
