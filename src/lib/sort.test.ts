import { describe, expect, it } from "vitest";
import { nextDir, readSort, sorted, type SortList } from "./sort";

const LIST: SortList = { list: "test", sortParam: "sort", dirParam: "dir", pageParams: ["page"], columns: { found: "desc", score: "desc", job: "asc" }, fallback: "found" };

describe("sorting a list", () => {
  it("starts newest first, unless the address or your last pick says otherwise", () => {
    expect(readSort(LIST, undefined, undefined, undefined)).toMatchObject({ key: "found", dir: "desc" });
    expect(readSort(LIST, undefined, undefined, "score:asc")).toMatchObject({ key: "score", dir: "asc" });
    expect(readSort(LIST, "job", undefined, "score:asc")).toMatchObject({ key: "job", dir: "asc" });
    expect(readSort(LIST, "job", "desc", "score:asc")).toMatchObject({ key: "job", dir: "desc" });
  });

  it("leaves out what it doesn't know, from an old link or an old cookie", () => {
    expect(readSort(LIST, "nonsense", "sideways", "gone:up")).toMatchObject({ key: "found", dir: "desc" });
    expect(readSort(LIST, "score", "sideways", undefined)).toMatchObject({ key: "score", dir: "desc" });
    expect(readSort(LIST, undefined, undefined, "job:sideways")).toMatchObject({ key: "job", dir: "asc" });
  });

  it("turns round on a second click, and starts a new column its own way", () => {
    const sort = readSort(LIST, "score", "desc", undefined);
    expect(nextDir(sort, "score")).toBe("asc");
    expect(nextDir({ ...sort, dir: "asc" }, "score")).toBe("desc");
    expect(nextDir(sort, "job")).toBe("asc");
    expect(nextDir(sort, "found")).toBe("desc");
  });

  const rows = [
    { name: "beta", score: 50 as number | null, at: "2026-11-02" },
    { name: "Alpha", score: null, at: "2026-11-04" },
    { name: "gamma 10", score: 90, at: "2026-11-01" },
    { name: "gamma 9", score: 50, at: "2026-11-03" },
  ];
  const values = { name: (r: (typeof rows)[number]) => r.name, score: (r: (typeof rows)[number]) => r.score, at: (r: (typeof rows)[number]) => r.at };

  it("sorts words whatever their case and numbers in them by value, and keeps blanks last either way", () => {
    expect(sorted(rows, { key: "name", dir: "asc" }, values).map((r) => r.name)).toEqual(["Alpha", "beta", "gamma 9", "gamma 10"]);
    expect(sorted(rows, { key: "at", dir: "desc" }, values).map((r) => r.at)).toEqual(["2026-11-04", "2026-11-03", "2026-11-02", "2026-11-01"]);
    expect(sorted(rows, { key: "score", dir: "desc" }, values).map((r) => r.score)).toEqual([90, 50, 50, null]);
    expect(sorted(rows, { key: "score", dir: "asc" }, values).map((r) => r.score)).toEqual([50, 50, 90, null]);
  });

  it("keeps the order of rows that tie, and doesn't change the list it was given", () => {
    expect(sorted(rows, { key: "score", dir: "asc" }, values).map((r) => r.name).slice(0, 2)).toEqual(["beta", "gamma 9"]);
    expect(rows[0].name).toBe("beta");
    expect(sorted(rows, { key: "nothing", dir: "asc" }, values)).toEqual(rows);
  });
});
