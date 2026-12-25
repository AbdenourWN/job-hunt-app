import { describe, expect, it } from "vitest";
import { applyMigrations, openDb } from "@/db/client";
import { registerCountriesOf, registerStale, saveRegister, sponsorMatch } from "@/db/sponsors";
import { csvRows, fetchRegister, matchKey, parseInd, parseUk, ukFileLink } from "./registers";

// Shaped like the real pages, with neutral names.
const IND_PAGE = `<html><body><p>The overview was last updated on 3 November 2026.</p>
<div class="ind-table-wrapper"><table><thead><tr><th scope="col">Organisation</th><th scope="col">KVK (Chamber of Commerce) number</th></tr></thead><tbody>
<tr><th scope="row">Acme Software B.V.</th><td>12345678</td></tr>
<tr><th scope="row">Globex &amp; Partners N.V.</th><td>23456789</td></tr>
<tr><th scope="row">Coöperatieve Initech U.A.</th><td>34567890</td></tr>
<tr><th scope="row">Staatstoezicht Test</th><td>&nbsp;</td></tr>
</tbody></table></div></body></html>`;

const UK_CSV = `Organisation Name,Town/City,County,Type & Rating,Route
 Acme Software Ltd,London,,Worker (A rating),Skilled Worker
 Acme Software Ltd,London ,,Worker (A rating),Global Business Mobility: Senior or Specialist Worker
"Globex, Hooli & Co Limited",Manchester,,Worker (A rating),Skilled Worker
Initech Choir,Leeds,,Worker (A rating),Religious Worker
TEST PERSON T/A UMBRELLA CAFE,Bristol,,Worker (A rating),Skilled Worker
`;

describe("reading the registers", () => {
  it("reads the Dutch register's table, its KvK numbers and the day it was updated", () => {
    const reading = parseInd(IND_PAGE);
    expect(reading.listedOn).toBe("2026-11-03");
    expect(reading.sponsors).toEqual([
      { name: "Acme Software B.V.", number: "12345678", town: null },
      { name: "Globex & Partners N.V.", number: "23456789", town: null },
      { name: "Coöperatieve Initech U.A.", number: "34567890", town: null },
      { name: "Staatstoezicht Test", number: null, town: null },
    ]);
  });

  it("says so when the Dutch page has no table any more", () => {
    expect(() => parseInd("<html><body>Page moved</body></html>")).toThrow("no sponsors table");
  });

  it("reads quoted CSV fields with commas in them", () => {
    expect(csvRows('a,"b, c",d\r\n"say ""hi""",2,3\n')).toEqual([
      ["a", "b, c", "d"],
      ['say "hi"', "2", "3"],
    ]);
  });

  it("keeps the UK register's Skilled Worker sponsors, each once, with the file's date", () => {
    const reading = parseUk(UK_CSV, "https://assets.example/SP_-_Worker_and_Temporary_Worker_Web_Register_-_2026-11-19.csv");
    expect(reading.listedOn).toBe("2026-11-19");
    expect(reading.sponsors).toEqual([
      { name: "Acme Software Ltd", number: null, town: "London" },
      { name: "Globex, Hooli & Co Limited", number: null, town: "Manchester" },
      { name: "TEST PERSON T/A UMBRELLA CAFE", number: null, town: "Bristol" },
    ]);
  });

  it("says so when the UK file's columns change", () => {
    expect(() => parseUk("Name,Place\nAcme,London\n")).toThrow("usual columns");
  });

  it("finds the CSV link on the UK page, which changes with each update", () => {
    expect(ukFileLink('<a href="https://assets.publishing.service.gov.uk/media/abc123/SP_-_Register_-_2026-11-19.csv">CSV</a>')).toBe(
      "https://assets.publishing.service.gov.uk/media/abc123/SP_-_Register_-_2026-11-19.csv",
    );
    expect(ukFileLink("<p>No file</p>")).toBeNull();
  });

  it("fetches the UK page, then the file it links", async () => {
    const asked: string[] = [];
    const fetcher = async (url: string) => {
      asked.push(url);
      const body = url.endsWith(".csv") ? UK_CSV : '<a href="https://assets.publishing.service.gov.uk/media/x/SP_-_Register_-_2026-11-19.csv">CSV</a>';
      return new Response(body, { status: 200 });
    };
    const reading = await fetchRegister("gb", fetcher);
    expect(asked).toEqual(["https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers", "https://assets.publishing.service.gov.uk/media/x/SP_-_Register_-_2026-11-19.csv"]);
    expect(reading.sponsors).toHaveLength(3);
  });

  it("fails plainly when the site answers with an error", async () => {
    await expect(fetchRegister("nl", async () => new Response("", { status: 503 }))).rejects.toThrow("ind.nl answered 503.");
  });
});

describe("matching a company with the register", () => {
  it("cleans names the way both sides write them", () => {
    expect(matchKey("Acme Software B.V.")).toBe("acme software");
    expect(matchKey("Coöperatieve Initech U.A.")).toBe("initech");
    expect(matchKey("Globex Technologies (Netherlands) B.V.")).toBe("globex technologies");
    expect(matchKey("TEST PERSON T/A UMBRELLA CAFE")).toBe("umbrella cafe");
  });

  it("finds a listed company, a similar name for you to confirm, and nothing for a short name", () => {
    const db = openDb(":memory:");
    applyMigrations(db);
    saveRegister(db, "nl", parseInd(IND_PAGE));
    expect(sponsorMatch(db, "nl", "Acme Software")).toMatchObject({ sponsor: "register", name: "Acme Software B.V.", number: "12345678" });
    expect(sponsorMatch(db, "nl", "Initech")).toMatchObject({ sponsor: "register", name: "Coöperatieve Initech U.A." });
    expect(sponsorMatch(db, "nl", "Acme")).toMatchObject({ sponsor: "similar", name: "Acme Software B.V." });
    expect(sponsorMatch(db, "nl", "Hooli")).toBeNull();
    expect(sponsorMatch(db, "gb", "Acme Software")).toBeNull();
  });

  it("knows when its copy is old", () => {
    const db = openDb(":memory:");
    applyMigrations(db);
    expect(registerStale(db, "nl")).toBe(true);
    saveRegister(db, "nl", parseInd(IND_PAGE), new Date("2026-11-01T00:00:00Z"));
    expect(registerStale(db, "nl", new Date("2026-11-20T00:00:00Z"))).toBe(false);
    expect(registerStale(db, "nl", new Date("2026-12-02T00:00:00Z"))).toBe(true);
  });

  it("only checks the register for a job in one or two places", () => {
    expect(registerCountriesOf(["nl"])).toEqual(["nl"]);
    expect(registerCountriesOf(["gb", "nl"])).toEqual(["nl", "gb"]);
    expect(registerCountriesOf(["de", "nl", "gb"])).toEqual([]);
  });
});
