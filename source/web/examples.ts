// The example programs offered on the page, bundled in as text.
import bounce from "../../testcases/examples/bounce.sk" with { type: "text" };
import filters from "../../testcases/examples/filters.sk" with { type: "text" };
import life from "../../testcases/examples/life.sk" with { type: "text" };
import mandelbrot from "../../testcases/examples/mandelbrot.sk" with { type: "text" };
import paint from "../../testcases/examples/paint.sk" with { type: "text" };
import particles from "../../testcases/examples/particles.sk" with { type: "text" };
import snowflake from "../../testcases/examples/snowflake.sk" with { type: "text" };
import tree from "../../testcases/examples/tree.sk" with { type: "text" };
import waves from "../../testcases/examples/waves.sk" with { type: "text" };

const FIRST = `// The example from the assignment brief.
int a;
int b;
a = 10;
b = a + 20 * 2;
println(b);
`;

export const HERO = bounce;

export const EXAMPLES = [
  { name: "Bouncing circle", source: bounce },
  { name: "Mandelbrot set", source: mandelbrot },
  { name: "Recursive tree", source: tree },
  { name: "Koch snowflake", source: snowflake },
  { name: "Particle fountain", source: particles },
  { name: "Noise hills", source: waves },
  { name: "Game of Life", source: life },
  { name: "Paint", source: paint },
  { name: "Image filters", source: filters },
  { name: "First program", source: FIRST },
];
