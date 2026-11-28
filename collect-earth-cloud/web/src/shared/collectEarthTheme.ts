// The look of Collect Earth, shared by its pages (collect-earth/collect-earth-app/src/main/frontend: the plots map, the
// menus and the panel) and by the dashboard (this web app, local and cloud), so that both read as one product.
//
// It lives here because the dashboard's Docker build sees only collect-earth-cloud; Collect Earth's frontend imports it
// from here (its builds see the whole repository). It imports nothing, MUI included: each app passes these options to
// createTheme with its own copy of MUI, so neither resolves a package from the other's node_modules. A change here
// changes both apps.

/**
 * Collect Earth's colours, light and dark: those of its website (collectearth.org, after openforis.org), green buttons and
 * selections, blue links and accents, on sand. Contrast (WCAG AA, 4.5:1): white on the green 4.68, the links 5.57 on white
 * and 4.72 on the sand, the grey text 6.10 and 5.17; dark: the green 7.98 on the paper and its text 8.62 on it, the blue 5.72.
 */
export const collectEarthColors = {
  light: {
    primary: { main: "#587F2E", dark: "#476825", contrastText: "#ffffff" },
    // light: the website's blue bands and accents (#4A9CD5, 3:1 on white: not for text)
    secondary: { main: "#0066CC", light: "#4A9CD5", contrastText: "#ffffff" },
    text: { primary: "#161922", secondary: "#626262" },
    background: { default: "#EFECE6", paper: "#ffffff" },
  },
  dark: {
    primary: { main: "#8fbf5f", contrastText: "#0b1420" },
    secondary: { main: "#4A9CD5", contrastText: "#0b1420" },
    background: { default: "#101418", paper: "#171c22" },
  },
} as const;

export const collectEarthShape = { borderRadius: 10 } as const;

export const collectEarthTypography = {
  // bundled by each app (@fontsource/poppins): Collect Earth also works offline
  fontFamily: "Poppins, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  button: { textTransform: "none", fontWeight: 500 },
} as const;

/** The defaults and overrides of MUI's components that both apps share. */
export const collectEarthComponents = {
  MuiToggleButton: { styleOverrides: { root: { textTransform: "none" } } },
  MuiTooltip: { defaultProps: { arrow: true } },
  // links blue, as on the website; buttons and selections stay green (primary)
  MuiLink: { defaultProps: { color: "secondary" } },
} as const;

/** The app bar: light, with the Collect Earth logo. */
export const collectEarthAppBar = {
  color: "default",
  elevation: 1,
  logoSx: { height: 40, flexShrink: 0 },
} as const;
