import { createContext, createElement, useContext, useEffect, useState } from "react";

export const DEFAULT_SETTINGS = {
  tournament_name: "Bowling Bracket Tournament",
  tournament_tagline: "",
  tournament_date: "",
  tournament_location: "",
  tournament_welcome: "",
  tournament_logo_url: "",
  primary_color: "#f59e0b",
};

const SettingsContext = createContext(null);

// Only a hex color is allowed into the page's style tag
const safeColor = (color) =>
  /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color || "")
    ? color
    : DEFAULT_SETTINGS.primary_color;

/**
 * Holds the tournament settings for the whole app. `initial` comes from the
 * server, so the first paint already uses the chosen colors, name and logo.
 */
export function SettingsProvider({ initial, children }) {
  const [settings, setSettings] = useState(() => ({ ...DEFAULT_SETTINGS, ...initial }));
  const color = safeColor(settings.primary_color);

  return createElement(
    SettingsContext.Provider,
    { value: { settings, setSettings } },
    // "html:root" outranks the stylesheet's default regardless of load order
    createElement("style", {
      dangerouslySetInnerHTML: { __html: `html:root{--color-amber:${color}}` },
    }),
    children
  );
}

export function useSettings() {
  const { settings, setSettings } = useContext(SettingsContext);
  const [loaded, setLoaded] = useState(false);

  // Pick up changes made since this page was loaded
  useEffect(() => {
    fetch("/api/public/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setSettings({ ...DEFAULT_SETTINGS, ...d.settings });
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, [setSettings]);

  return { settings, setSettings, loaded };
}
