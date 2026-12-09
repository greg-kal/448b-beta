// Smoke check: every chart draws, and scatter dots and labels stay in bounds. Run: npm run check
import assert from "node:assert";
import zlib from "node:zlib";
import catalog from "./src/catalog.js";
import {makeExplorer} from "./src/charts.js";

const model = makeExplorer(JSON.parse(zlib.gunzipSync(Buffer.from(catalog, "base64"))));
const width = 900;
assert.deepEqual(model.charts.map(spec => spec.id), ["life", "flow", "scatter"]);
for (const spec of model.charts) {
  const state = {...spec.defaults, products: model.defaults, frame: spec.frames.length - 1};
  const {plot} = spec.draw(width, state);
  assert(plot.startsWith("<svg"), `${spec.id} drew no SVG`);
  for (const [, cx] of plot.matchAll(/<circle cx="([-\d.]+)"/g)) assert(+cx >= 0 && +cx <= width, `${spec.id} dot off-canvas at x=${cx}`);
  const intro = spec.draw(width, {...state, intro: true}).plot;
  if (spec.id === "flow") {
    assert.match(intro, /data-mark="body:/);
    for (const heading of ["Product", "Body region", "Diagnosis"]) assert(intro.includes(`>${heading}</text>`));
    assert.doesNotMatch(intro, /data-mark="link:/);
  } else {
    assert.match(intro, /class="gridline"/);
    assert.equal([...intro.matchAll(/axis-label/g)].length, 2, `${spec.id} should label both axes before the data reveal`);
    assert.doesNotMatch(intro, /<(circle|path)\b/);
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
const compactFlow = flow.draw(312, {...flow.defaults, products: model.all, frame: 3}, undefined, 260).plot;
assert(!/(?:height|stroke-width)="-/.test(compactFlow), "flow nodes and bands need positive dimensions in a short viewport");
const productColors = new Map([...compactFlow.matchAll(/<rect[^>]+fill="([^"]+)"[^>]+data-mark="focus:(\d+)"/g)]
  .map(([, fill, product]) => [product, fill]));
assert(productColors.size > 6, "color check should cover more products than the shared palette");
assert.equal(new Set(productColors.values()).size, productColors.size, "flow products should have unique colors");
for (const [, stroke, product] of compactFlow.matchAll(/<path[^>]+stroke="([^"]+)"[^>]+data-mark="link:0-(\d+)-/g)) {
  assert.equal(stroke, productColors.get(product), "outgoing bands should use the product color");
}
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
const floor = model.codes.indexOf(1807);
const guided = {...base, age: 7, storyRoutes: [[floor, 0, 5], [floor, 1, 0]]};
for (const w of [312, 900]) {
  const {plot, table} = flow.draw(w, guided);
  assert.equal([...plot.matchAll(/data-mark="link:0-/g)].length, 2, "guide should show only two routes from floors");
  assert(plot.indexOf('data-mark="diagnosis:5"') < plot.indexOf('data-mark="diagnosis:0"'), "guided diagnoses should follow the body region order");
  assert.match(table(), /876,067/);
  assert.match(table(), /548,083/);
  assert.match(flow.draw(w, guided, `r-${floor}-1-0`).detail, /Fracture · 548,083/);
}
assert.equal(model.all.length, 616, `picker should list the 616 items with publishable estimates, got ${model.all.length}`);

// Check the editorial scatter labels with the default selection and with both contrasts added.
const scatter = model.charts.find(c => c.id === "scatter");
assert.deepEqual(scatter.filters.map(filter => filter.key), ["age"]);
const contrasts = [464, 1205].map(code => model.codes.indexOf(code));
for (const w of [360, 900]) {
  for (const products of [model.defaults, [...model.defaults, ...contrasts], model.all]) {
    const {plot} = scatter.draw(w, {...scatter.defaults, products, frame: 19});
    const labels = [...plot.matchAll(/<text x="([\d.]+)" y="([\d.]+)" [^>]*class="[^"]*scatter-label"[^>]*>([^<]+)<\/text>/g)];
    assert.deepEqual(labels.map(label => label[3]).sort(),
      products === model.defaults ? ["Floors", "Recliners", "Toilets"] : ["Basketball", "Floors", "Knives", "Recliners", "Toilets"],
      `unexpected scatter labels at ${w}px`);
    for (const [, x, y, name] of labels) {
      assert(+x >= 47 && +x + 8 * name.length <= w - 35 && +y - 12 >= 25 && +y <= 269,
        `${name} label off-plot at ${w}px`);
    }
  }
}
console.log("ok");
