// Smoke check: every chart draws, and scatter dots and labels stay in bounds. Run: npm run check
import assert from "node:assert";
import zlib from "node:zlib";
import catalog from "./src/catalog.js";
import flowPeriods from "./src/flow-periods.js";
import {makeExplorer, scatterStoryAges, scatterStoryLabels} from "./src/charts.js";

const decode = encoded => JSON.parse(zlib.gunzipSync(Buffer.from(encoded, "base64")));
const original = decode(catalog);
const paths = decode(flowPeriods);
const model = makeExplorer(original, paths);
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
    assert.match(intro, /data-mark="link:/);
  } else {
    assert.match(intro, /class="gridline"/);
    assert.equal([...intro.matchAll(/axis-label/g)].length, 2, `${spec.id} should label both axes before the data reveal`);
    assert.doesNotMatch(intro, /<(circle|path)\b/);
  }
}
// Flow height is fixed per filter set (no page jump while scrubbing) and grows with the selection.
const flow = model.charts.find(c => c.id === "flow");
assert.deepEqual(flow.frames, Array.from({length: 19}, (_, i) => `${2006 + i}–${2007 + i}`));
assert.equal(paths.length, flow.frames.length);
assert(paths.every(period => period.length === original.ages.length));
assert(paths.every(period => period.every(age => age.every(([product, , , cases, weight]) =>
  model.all.includes(product) && cases >= 20 && weight >= 1200))));
const latestPeriod = flow.frames.length - 1;
const flowHeight = products => new Set(flow.frames.map((_, frame) =>
  +flow.draw(width, {...flow.defaults, products, frame}).plot.match(/height="(\d+)"/)[1]));
const storyPicks = flowHeight(model.defaults);
assert.equal(storyPicks.size, 1, `flow height changes across periods: ${[...storyPicks]}`);
assert([...flowHeight(model.all.slice(0, 60))][0] >= [...storyPicks][0], "flow did not grow for a larger selection");
const fitted = +flow.draw(width, {...flow.defaults, products: model.all.slice(0, 60), frame: latestPeriod}, undefined, 420).plot.match(/height="(\d+)"/)[1];
assert.equal(fitted, 420, `flow ignored the viewport fit (got ${fitted}px)`);
const compactFlow = flow.draw(312, {...flow.defaults, products: model.all, frame: latestPeriod}, undefined, 260).plot;
assert(!/(?:height|stroke-width)="-/.test(compactFlow), "flow nodes and bands need positive dimensions in a short viewport");
const productColors = new Map([...compactFlow.matchAll(/<rect[^>]+fill="([^"]+)"[^>]+data-mark="focus:(\d+)"/g)]
  .map(([, fill, product]) => [product, fill]));
assert(productColors.size > 6, "color check should cover more products than the shared palette");
assert.equal(new Set(productColors.values()).size, productColors.size, "flow products should have unique colors");
for (const [, stroke, product] of compactFlow.matchAll(/<path[^>]+stroke="([^"]+)"[^>]+data-mark="link:0-(\d+)-/g)) {
  assert.equal(stroke, productColors.get(product), "outgoing bands should use the product color");
}
// Drill-down: a product → body pair lights its routes on the right; a route isolates one of them.
const base = {...flow.defaults, products: model.defaults, frame: latestPeriod};
const rareRoute = {...base, age:7, focus:model.codes.indexOf(649), body:5, diagnosis:4};
const empty = flow.draw(312, rareRoute);
assert.match(empty.plot, /^<svg/);
assert.match(empty.plot, /Product<\/text>.*Body region<\/text>.*Diagnosis<\/text>/);
assert.match(empty.plot, /No routes match these filters/);
assert.doesNotMatch(empty.plot, /data-mark="link:/);
assert.match(empty.table(), /No available routes/);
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
  const preview = flow.draw(w, {...base, age: 7, intro: true}).plot;
  assert([...preview.matchAll(/data-mark="focus:/g)].length > 1, "the opening network should show more than floors");
  assert([...preview.matchAll(/data-mark="link:0-/g)].length > 2, "the opening network should include the bands");
  assert.equal([...plot.matchAll(/data-mark="link:0-/g)].length, 2, "guide should show only two routes from floors");
  assert(plot.indexOf('data-mark="diagnosis:5"') < plot.indexOf('data-mark="diagnosis:0"'), "guided diagnoses should follow the body region order");
  assert.match(table(), /388,033/);
  assert.match(table(), /266,600/);
  assert.match(flow.draw(w, guided, `r-${floor}-1-0`).detail, /Fracture · 266,600/);
  for (const [body, diagnosis, visits] of [[0, 5, "388,033"], [1, 0, "266,600"]]) {
    const focused = flow.draw(w, {...guided, body, diagnosis});
    assert.deepEqual([...focused.plot.matchAll(/data-mark="link:0-([\d-]+)"/g)].map(([, id]) => id), [`${floor}-${body}`]);
    assert.match(focused.table(), new RegExp(visits));
    const band = new RegExp(`stroke-width="([\\d.]+)"[^>]+data-mark="link:0-${floor}-${body}"`);
    assert.equal(+focused.plot.match(band)[1], +plot.match(band)[1], "focused bands keep their width");
  }
}
assert.equal(model.all.length, 616, `picker should list the 616 items with publishable estimates, got ${model.all.length}`);

// Check the editorial scatter labels with the default selection and with both contrasts added.
const scatter = model.charts.find(c => c.id === "scatter");
assert.deepEqual(scatter.filters.map(filter => filter.key), ["age"]);
const dotColors = plot => new Map([...plot.matchAll(/<circle [^>]+fill="([^"]+)"[^>]+data-mark="inspect:(\d+)"/g)]
  .map(([, fill, product]) => [+product, fill]));
const contrasts = [464, 1205].map(code => model.codes.indexOf(code));
for (const w of [360, 900]) {
  for (const products of [model.defaults, [...model.defaults, ...contrasts], model.all]) {
    const {plot} = scatter.draw(w, {...scatter.defaults, products, frame: 19});
    const colors = dotColors(plot);
    assert.equal(new Set(colors.values()).size, colors.size, "every visible product should have a distinct fill");
    const labels = [...plot.matchAll(/<text x="([\d.]+)" y="([\d.]+)" [^>]*class="[^"]*scatter-label"[^>]*>([^<]+)<\/text>/g)];
    const expected = [[649, "Toilets"], [1807, "Floors"], [670, "Recliners"], [464, "Knives"], [1205, "Basketball"]]
      .filter(([code]) => products.includes(model.codes.indexOf(code))).map(([, name]) => name).sort();
    assert.deepEqual(labels.map(label => label[3]).sort(), expected, `unexpected scatter labels at ${w}px`);
    for (const [, x, y, name] of labels) {
      assert(+x >= 47 && +x + 8 * name.length <= w - 35 && +y - 12 >= 25 && +y <= 269,
        `${name} label off-plot at ${w}px`);
    }
  }
  const state = {...scatter.defaults, products: model.defaults, frame: 19};
  const older = scatter.draw(w, {...state, age: 7}).plot;
  const youngest = scatter.draw(w, {...state, age: 1}).plot;
  const gridLabels = plot => [...plot.matchAll(/class="text-small"[^>]*>([^<]+)/g)].map(([, tick]) => tick);
  assert.deepEqual(gridLabels(older), gridLabels(youngest), "scatter scale should stay fixed across ages");
  const agePlots = scatterStoryAges.map(age => scatter.draw(w, {...state, age, guided: true}).plot);
  const allAgeColors = dotColors(agePlots.at(-1));
  const yTicks = plot => [...plot.matchAll(/data-mark="axis-y:([\d.]+)"/g)].map(([, tick]) => tick);
  for (const [i, age] of scatterStoryAges.entries()) {
    const plot = agePlots[i];
    assert.deepEqual(yTicks(plot), yTicks(agePlots[0]), "story beats should share a vertical scale");
    const dots = [...plot.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"[^>]+fill="([^"]+)"[^>]+data-mark="inspect:(\d+)"/g)];
    const eligible = state.products.filter(p => {
      const [cases, visits, admits, outcomeVisits] = original.series[state.frame][age][p];
      return cases >= 20 && visits >= 1200 && admits >= 20 && outcomeVisits >= 1200;
    });
    assert.deepEqual(dots.map(([, , , , product]) => +product), eligible);
    assert(dots.every(([, x, y, fill]) => fill !== "none" && +x >= 47 && +x <= w - 35 && +y >= 25 && +y <= 269));
    for (const [product, fill] of dotColors(plot)) {
      assert.equal(fill, allAgeColors.get(product), "the same product should keep its color across ages");
    }
  }
  assert.deepEqual(gridLabels(agePlots[0]), gridLabels(agePlots[2]), "story beats should share one scale");
}
for (const [preset, codes] of Object.entries(scatterStoryLabels)) {
  assert(codes.length <= 5, `${preset} has too many scatter labels`);
  const products = codes.map(code => model.codes.indexOf(code)).filter(p => p >= 0);
  for (const age of scatterStoryAges) {
    const plot = scatter.draw(360, {
      ...scatter.defaults, products, frame: 19, age, guided: true, storyLabels: codes,
    }).plot;
    const labels = [...plot.matchAll(/<text x="([\d.]+)" y="([\d.]+)" [^>]*class="[^"]*scatter-label"[^>]*>([^<]+)<\/text>/g)];
    assert(labels.length <= 5, `${preset} has more than five visible labels`);
    const labeledCodes = [...plot.matchAll(/data-mark="label:(\d+)"/g)].map(([, p]) => +model.codes[+p]);
    assert(labeledCodes.every(code => codes.includes(code)), `${preset} labels an unselected product`);
    for (const [, x, y, name] of labels) {
      assert(+x >= 47 && +x + 8 * name.length <= 325 && +y - 12 >= 25 && +y <= 269,
        `${preset}: ${name} label off-plot at 360px`);
    }
  }
}
console.log("ok");
