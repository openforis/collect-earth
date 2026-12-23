import { describe, expect, it } from "vitest";
import { moveItem, pivotTable, reportHtml, REPORT_ROWS, type ReportItem } from "./analysisReport";

describe("the report", () => {
  it("takes the pivot as a table: its levels, its measures, and a total row said in words", () => {
    const table = pivotTable(
      { __ROW_PATH__: [[], ["Forest"], ["Forest", "North"]], "2020|Number of plots": [10, 6, 4], "2021|Number of plots": [8, null, 3] },
      { "Land use": "string", Region: "string", "Number of plots": "integer" },
      ["Land use", "Region"],
      "Total",
    );
    expect(table.header).toEqual(["Land use", "Region", "2020 / Number of plots", "2021 / Number of plots"]);
    expect(table.rows).toEqual([
      ["Total", null, 10, 8],
      ["Forest", null, 6, null],
      ["Forest", "North", 4, 3],
    ]);
    expect(table.more).toBe(0);
    // no rows field: the columns as they are
    expect(pivotTable({ Plots: [3] }, { Plots: "integer" }, [], "Total")).toEqual({ header: ["Plots"], rows: [[3]], more: 0 });
    // a long table is cut, and says by how much
    const long = pivotTable({ __ROW_PATH__: Array.from({ length: REPORT_ROWS + 5 }, (_, i) => [`v${i}`]), n: Array.from({ length: REPORT_ROWS + 5 }, () => 1) }, { A: "string", n: "integer" }, ["A"], "Total");
    expect(long.rows).toHaveLength(REPORT_ROWS);
    expect(long.more).toBe(5);
  });

  it("moves an item up or down, not past either end", () => {
    expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
    expect(moveItem(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveItem(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });

  it("is one HTML file, its texts escaped, its pictures only those held in it", () => {
    const items: ReportItem[] = [
      { id: "1", kind: "image", title: "Land use <2025>", note: "Results & filters", src: "data:image/png;base64,AAAA" },
      { id: "2", kind: "image", title: "Elsewhere", note: "", src: "https://example.org/x.png" },
      { id: "3", kind: "table", title: "Table", note: "", header: ["Land use", "Plots"], rows: [["Forest \"old\"", 1234.567], [null, null]], more: 7 },
    ];
    const html = reportHtml("Report 'A' & B", items, { more: (n) => `${n} more rows`, made: "Demo, 2 December 2026" }, "en");
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>Report &#39;A&#39; &amp; B</title>");
    expect(html).toContain("<h2>Land use &lt;2025&gt;</h2><p class=\"note\">Results &amp; filters</p><img src=\"data:image/png;base64,AAAA\"");
    expect(html).toContain('<h2>Elsewhere</h2><img src="" alt="Elsewhere">');
    expect(html).not.toContain("example.org");
    expect(html).toContain('<td>Forest &quot;old&quot;</td><td class="n">1,234.57</td>');
    expect(html).toContain('<p class="note">7 more rows</p>');
    expect(html).toContain('<p class="made">Demo, 2 December 2026</p>');
  });
});

describe("a saved report's words", () => {
  it("are paragraphs, escaped, before what is drawn; a part with nothing drawn keeps them", () => {
    const html = reportHtml("R", [{ id: "1", kind: "words", title: "Later", note: "No answers yet", text: "One <b>\nline\n\nTwo" }], { more: String, made: "today", intro: "Hello & welcome" }, "en");
    expect(html).toContain('<p class="made">today</p><p class="words">Hello &amp; welcome</p>');
    expect(html).toContain('<h2>Later</h2><p class="words">One &lt;b&gt;<br>line</p><p class="words">Two</p><p class="note">No answers yet</p></section>');
  });
});
