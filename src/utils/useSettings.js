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

// The theme color plus the tint and hover shades derived from it. Computed here
// (not with CSS color-mix) so that older kiosk and TV browsers can show them.
function themeCss(color) {
  let hex = color.slice(1);
  if (hex.length < 6) hex = [...hex].map((c) => c + c).join("");
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = rgb.map((v) => Math.round(v + (255 - v) * 0.2));
  return [
    `--color-amber:${color}`,
    `--color-amber-rgb:${rgb.join(",")}`,
    `--color-amber-light:rgb(${light.join(",")})`,
  ].join(";");
}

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
      dangerouslySetInnerHTML: { __html: `html:root{${themeCss(color)}}` },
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
