import { describe, it, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import Plot from "./Plot";

// Plotly's module stays pending until the test lets it through.
const gate = vi.hoisted(() => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open: () => open() };
});
vi.mock("./PlotlyPlot", async () => {
  await gate.opened;
  return { default: (props: { style?: { height?: number } }) => <div data-testid="plotly">{props.style?.height}</div> };
});

describe("Plot", () => {
  it("shows a box of the chart's height until Plotly is there, then the chart with the props given", async () => {
    render(<Plot data={[]} layout={{}} style={{ width: "100%", height: 260 }} />);
    const box = screen.getByText("Loading charts…");
    expect(box.className).toBe("chart-placeholder");
    expect(box.style.height).toBe("260px");
    expect(screen.queryByTestId("plotly")).toBeNull();
    await act(async () => gate.open());
    expect((await screen.findByTestId("plotly")).textContent).toBe("260");
    expect(screen.queryByText("Loading charts…")).toBeNull();
  });
});
