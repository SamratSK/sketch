// Every built-in has a description, and nothing describes a built-in that is gone.
import { expect, test } from "bun:test";
import { DOCS } from "../web/docs.ts";
import { referenceSections } from "../web/reference-data.ts";

const sections = referenceSections();

test("the docs files and the reference list the same names", () => {
  const listed = Object.fromEntries(sections.map((s) => [s.id, s.entries.map((e) => e.name).sort()]));
  const written = Object.fromEntries(Object.entries(DOCS).map(([id, docs]) => [id, Object.keys(docs).sort()]));
  expect(written).toEqual(listed);
});

test("each description is short plain text", () => {
  for (const entry of sections.flatMap((s) => s.entries)) {
    const doc = entry.doc ?? "";
    expect([entry.name, doc.length > 0 && doc.length <= 200]).toEqual([entry.name, true]);
    expect([entry.name, /[<>`*#]{2}|processing/i.test(doc)]).toEqual([entry.name, false]);
  }
});

test("parameter names match the signatures", () => {
  for (const section of sections) {
    for (const entry of section.entries.filter((e) => e.kind === "function")) {
      const names = DOCS[section.id]![entry.name]!.params;
      expect([entry.name, names?.map((p) => p.length)]).toEqual([entry.name, entry.overloads.map((o) => o.params.length)]);
      for (const param of entry.overloads.flatMap((o) => o.params)) {
        expect([entry.name, /^\S+ [A-Za-z]\w*$/.test(param)]).toEqual([entry.name, true]);
      }
    }
  }
});
