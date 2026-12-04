import { Component, type ReactNode } from "react";
import { translator } from "../i18n";

/**
 * The whole page's last guard: a part that fails to draw would otherwise leave it blank. It says so and offers to load
 * the page again. The error itself is reported by React's hooks of the root (errorReports.ts), not here, so it is sent
 * once. Plain elements and styles: the theme may be what failed.
 */
export class PageCrash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const t = translator(document.documentElement.lang || navigator.language.slice(0, 2));
    return (
      <div role="alert" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center", font: "15px/1.5 Poppins, 'Segoe UI', sans-serif", color: "#1f2933" }}>
        <strong style={{ fontSize: 18 }}>{t("crash.title")}</strong>
        <span style={{ maxWidth: 460, color: "#52606d" }}>{t("crash.text")}</span>
        <button type="button" onClick={() => window.location.reload()} style={{ font: "inherit", fontWeight: 600, padding: "8px 20px", borderRadius: 8, border: 0, background: "#4f7c2a", color: "#fff", cursor: "pointer" }}>
          {t("crash.reload")}
        </button>
      </div>
    );
  }
}
