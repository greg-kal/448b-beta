// Smoke check: every chart draws, and scatter dots land inside the plot. Run: npm run check
import assert from "node:assert";
import zlib from "node:zlib";
import catalog from "./src/catalog.js";
import {makeExplorer} from "./src/charts.js";

const model = makeExplorer(JSON.parse(zlib.gunzipSync(Buffer.from(catalog, "base64"))));
const width = 900;
for (const spec of model.charts) {
  for (const scale of spec.id === "scatter" ? ["log", "linear"] : [undefined]) {
    const state = {...spec.defaults, scale: scale ?? spec.defaults.scale, products: model.defaults, frame: spec.frames.length - 1};
    const {plot} = spec.draw(width, state);
    assert(plot.startsWith("<svg"), `${spec.id} drew no SVG`);
    for (const [, cx] of plot.matchAll(/<circle cx="([-\d.]+)"/g)) assert(+cx >= 0 && +cx <= width, `${spec.id}/${scale} dot off-canvas at x=${cx}`);
  }
}
// Flow height is fixed per filter set (no page jump while scrubbing) and grows with the selection.
const flow = model.charts.find(c => c.id === "flow");
const flowHeight = products => new Set(flow.frames.map((_, frame) =>
  +flow.draw(width, {...flow.defaults, products, frame}).plot.match(/height="(\d+)"/)[1]));
const storyPicks = flowHeight(model.defaults);
assert.equal(storyPicks.size, 1, `flow height changes across periods: ${[...storyPicks]}`);
assert([...flowHeight(model.all.slice(0, 60))][0] >= [...storyPicks][0], "flow did not grow for a larger selection");
const fitted = +flow.draw(width, {...flow.defaults, products: model.all.slice(0, 60), frame: 3}, undefined, 420).plot.match(/height="(\d+)"/)[1];
assert.equal(fitted, 420, `flow ignored the viewport fit (got ${fitted}px)`);
// Drill-down: a product → body pair lights its routes on the right; a route isolates one of them.
const base = {...flow.defaults, products: model.defaults, frame: 3};
const firstPair = flow.draw(width, base).plot.match(/data-mark="link:0-(\d+)-(\d+)"/);
const pairPlot = flow.draw(width, base, `0-${firstPair[1]}-${firstPair[2]}`).plot;
const legs = [...pairPlot.matchAll(/data-mark="link:r-(\d+-\d+-\d+)"/g)].map(m => m[1]);
assert(legs.length > 0, "selecting a product stream lit no diagnosis routes");
const routePlot = flow.draw(width, base, `r-${legs[0]}`).plot;
assert.equal((routePlot.match(/opacity="0\.9"[^>]*data-mark="link:r-/g) || []).length, 1, "isolating a route should leave exactly one bright route");
assert(!/data-mark="link:1-[^"]*" data-tooltip/.test(pairPlot), "unselected right-side streams should not carry hover boxes");
assert(/data-mark="link:r-[^"]*" data-tooltip/.test(pairPlot), "the selected product's right-side routes should keep hover boxes");
assert(/data-mark="link:0-[^"]*" data-tooltip/.test(pairPlot), "left-side flow streams should keep hover boxes");
assert(/data-mark="link:1-[^"]*" data-tooltip/.test(flow.draw(width, base).plot), "with nothing selected, right-side streams should have hover boxes");
// Views use concise product names (no ellipsis cuts); full titles stay on hover.
const heat = model.charts.find(c => c.id === "heat");
const heatPlot = heat.draw(width, {...heat.defaults, products: model.defaults, frame: 19}).plot;
assert(heatPlot.includes(">Stairs</tspan>") && !heatPlot.includes("…"), "heatmap rows should show concise names without ellipses");
assert.equal(model.all.length, 616, `picker should list the 616 items with publishable estimates, got ${model.all.length}`);
console.log("ok");
