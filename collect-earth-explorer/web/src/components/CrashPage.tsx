import { Component, type ReactNode } from "react";
import { t } from "../lib/i18n";

/**
 * The Explorer's last guard: a part that fails to draw would otherwise leave the window blank. It says so and offers to
 * load the window again. The error is reported by React's hooks of the root (errorReports.ts), not here.
 */
export default class CrashPage extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="crash-page">
        <strong>{t("crash.title")}</strong>
        <span>{t("crash.text")}</span>
        <button type="button" onClick={() => window.location.reload()}>
          {t("crash.reload")}
        </button>
      </div>
    );
  }
}
