import { expect, test } from "bun:test";
import { Diagnostics } from "../compiler/shared/diagnostics.ts";
import { lex } from "../compiler/lexer/lexer.ts";

test("lexes keywords, literals, operators and skips comments", () => {
  const d = new Diagnostics();
  const t = lex("int a = 10; // c\n/* x */ a = a + .5;", d);
  expect(t.map((x) => x.type)).toEqual([
    "int", "ident", "=", "intLit", ";", "ident", "=", "ident", "+", "floatLit", ";", "eof",
  ]);
  expect(t[5]!.pos).toEqual({ line: 2, col: 9 });
  expect(d.items).toEqual([]);
});

test.each(["@", "1.", "12abc", "2147483648", "#12", "/* open", '"open', "'ab'", '"\\q"', "'"])("lexical error: %s", (bad) => {
  const d = new Diagnostics();
  lex(bad, d);
  expect(d.items[0]?.kind).toBe("lexical");
});

test("lexes strings, characters and long operators", () => {
  const d = new Diagnostics();
  const t = lex(`s = "a\\n\\"b" + 'c'; x >>>= 1;`, d);
  expect(d.items).toEqual([]);
  expect(t[2]).toMatchObject({ type: "stringLit", text: 'a\n"b' });
  expect(t[4]).toMatchObject({ type: "charLit", text: "c" });
  expect(t[7]!.type).toBe(">>>=");
});

test("accepts BOM, CRLF and tabs, and renders a caret", () => {
  const d = new Diagnostics();
  const source = "\uFEFFint a;\r\n\t@";
  lex(source, d);
  expect(d.items.length).toBe(1);
  expect(d.render(source)).toBe("lexical error at 2:2: unknown character '@'\n    \t@\n    \t^\n");
});
