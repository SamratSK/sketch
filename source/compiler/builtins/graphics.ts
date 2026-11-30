// Drawing built-ins.
import type { Painter } from "../../runtime/painter.ts";
import type { Pos } from "../diagnostics.ts";
import { RuntimeError } from "../env.ts";
import type { Type } from "../types.ts";
import { packColor } from "./core.ts";
import { define } from "./registry.ts";

function draws(name: string, params: Type[], run: (p: Painter, args: any[], pos: Pos) => void): void {
  define(name, params, "void", (env, args, pos) => run(env.painter, args, pos), true);
}

draws("size", ["int", "int"], (p, [w, h], pos) => {
  if (w < 1 || h < 1 || w > 4096 || h > 4096) throw new RuntimeError(`size(${w}, ${h}) is outside 1 to 4096`, pos);
  p.size(w, h);
});

// background, fill and stroke accept a gray level, red-green-blue or a colour.
for (const name of ["background", "fill", "stroke"] as const) {
  draws(name, ["float"], (p, [v]) => p[name](packColor(v, v, v)));
  draws(name, ["float", "float", "float"], (p, [r, g, b]) => p[name](packColor(r, g, b)));
  draws(name, ["color"], (p, [c]) => p[name](c));
}
for (const name of ["fill", "stroke"] as const) {
  draws(name, ["float", "float", "float", "float"], (p, [r, g, b, a]) => p[name](packColor(r, g, b, a)));
}
draws("noFill", [], (p) => p.fill(null));
draws("noStroke", [], (p) => p.stroke(null));
draws("strokeWeight", ["float"], (p, [w], pos) => {
  if (!(w >= 0)) throw new RuntimeError(`strokeWeight(${w}) must not be negative`, pos);
  p.strokeWeight(w);
});
const FOUR: Type[] = ["float", "float", "float", "float"];
draws("point", ["float", "float"], (p, [x, y]) => p.point(x, y));
draws("line", FOUR, (p, [a, b, c, d]) => p.line(a, b, c, d));
draws("rect", FOUR, (p, [x, y, w, h]) => p.rect(x, y, w, h));
draws("circle", ["float", "float", "float"], (p, [x, y, d]) => p.ellipse(x, y, d, d));
draws("ellipse", FOUR, (p, [x, y, w, h]) => p.ellipse(x, y, w, h));
