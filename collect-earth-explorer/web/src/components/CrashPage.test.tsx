import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import CrashPage from "./CrashPage";
import { resetErrorReports, rootErrorOptions } from "../lib/errorReports";

afterEach(() => {
  resetErrorReports();
  vi.restoreAllMocks();
});

function Broken(): never {
  throw new TypeError("a part failed to draw");
}

describe("the page's last guard", () => {
  it("shows a page in place of what failed to draw, and the error is reported once, with where it was", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sent: { message: string; componentStack: string }[] = [];
    let context: { componentStack: string } | undefined;
    const sentry = {
      withScope: (fn: (s: unknown) => void) => fn({ setTag: () => undefined, setContext: (_: string, c: { componentStack: string }) => (context = c) }),
      captureException: (error: Error) => sent.push({ message: error.message, componentStack: context?.componentStack ?? "" }),
    };
    resetErrorReports(sentry as unknown as typeof import("@sentry/react"));
    const host = document.createElement("div");
    const root = createRoot(host, rootErrorOptions);
    await act(async () => {
      root.render(
        <CrashPage>
          <Broken />
        </CrashPage>,
      );
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Something went wrong in this window");
    expect(host.querySelector("button")?.textContent).toBe("Load again");
    expect(sent).toHaveLength(1);
    expect(sent[0].message).toBe("a part failed to draw");
    expect(sent[0].componentStack).toContain("Broken");
    root.unmount();
  });
});
