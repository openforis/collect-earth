import { Component, type ReactNode } from "react";
import { initialLanguage, translator } from "../i18n";

/**
 * The dashboard's last guard: a part that fails to draw would otherwise leave the page blank. It says so and offers to
 * load the page again or to go to the projects. The error is reported by React's hooks of the root (telemetry.ts
 * rootErrorOptions), not here, so it is sent once. Plain elements and styles: the theme may be what failed.
 */
export class CrashPage extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const t = translator(initialLanguage());
    const button = { font: "inherit", fontWeight: 600, padding: "8px 20px", borderRadius: 8, cursor: "pointer", textDecoration: "none" } as const;
    return (
      <div role="alert" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center", font: "15px/1.5 Poppins, 'Segoe UI', sans-serif", color: "#1f2933", background: "#f4f3ee" }}>
        <strong style={{ fontSize: 20 }}>{t("crash.title")}</strong>
        <span style={{ maxWidth: 480, color: "#52606d" }}>{t("crash.text")}</span>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
          <button type="button" onClick={() => window.location.reload()} style={{ ...button, border: 0, background: "#4f7c2a", color: "#fff" }}>
            {t("crash.reload")}
          </button>
          <a href="/" style={{ ...button, border: "1px solid #4f7c2a", color: "#4f7c2a" }}>
            {t("crash.home")}
          </a>
        </div>
      </div>
    );
  }
}
