import NextApp from "next/app";
import "../styles/globals.scss";
import { SettingsProvider } from "../utils/useSettings.js";

export default function App({ Component, pageProps, initialSettings }) {
  const getLayout = Component.getLayout || ((page) => page);
  return (
    <SettingsProvider initial={initialSettings}>
      {getLayout(<Component {...pageProps} />)}
    </SettingsProvider>
  );
}

// Reads the settings on the server so pages arrive already themed
App.getInitialProps = async (context) => {
  const appProps = await NextApp.getInitialProps(context);
  let initialSettings = null;
  if (typeof window === "undefined") {
    try {
      const { getSettings } = await import("../utils/serverSettings.js");
      initialSettings = await getSettings();
    } catch (err) {
      // The page still renders with default styling
      console.error("Could not load settings:", err.message);
    }
  }
  return { ...appProps, initialSettings };
};
