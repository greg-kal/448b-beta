import {select, easeCubicInOut, easeCubicOut} from "d3";
import encodedCatalog from "./catalog.js";
import encodedFlowPeriods from "./flow-periods.js";
import {storyPickCodes, scatterStoryLabels, makeExplorer, scatterStoryAges} from "./charts.js";
import Lenis from "lenis";

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Wheel motion settles quickly; touch, keyboard, and nested scrolling keep their native behavior.
const lenis = reduceMotion ? null : new Lenis({autoRaf: true, lerp: .14, anchors: {duration: .7}});

if (!reduceMotion) {
  const hero = document.querySelector(".hero");
  const stage = hero.querySelector(".hero-stage");
  const phases = [...stage.querySelectorAll(".hero-phase")];
  hero.style.setProperty("--hero-phase-count", phases.length);
  phases.forEach((phase, i) => phase.style.setProperty("--hero-phase-index", i));
  let frame = null;
  let progress = -1;
  function updateHero() {
    frame = null;
    const travel = hero.offsetHeight - stage.offsetHeight;
    const last = phases.length - 1;
    const next = travel > 0 ? Math.min(last, Math.max(0, -hero.getBoundingClientRect().top / travel * last)) : 0;
    if (next === progress) return;
    progress = next;
    hero.style.setProperty("--hero-progress", progress.toFixed(3));
    const active = Math.round(progress);
    phases.forEach((phase, i) => phase.toggleAttribute("data-current", i === active));
  }
  function scheduleHero() {
    if (frame === null) frame = requestAnimationFrame(updateHero);
  }
  hero.classList.add("is-scroll-driven");
  updateHero();
  addEventListener("scroll", scheduleHero, {passive: true});
  addEventListener("resize", scheduleHero);
}

const defaultPreset = "Story picks";
const presets = [
  [defaultPreset, storyPickCodes],
  ["Around the house", [1807,1842,4076,4074,611,4057,1893,679,649,1884]],
  ["Team sports", [1205,1211,1267,5041,1266,5034,1270,1212]],
  ["Wheels & motors", [5040,5045,5022,5024,1333,5036,3286]],
  ["Kids at play", [1233,1244,3246,1395,1333,5040]],
  ["Kitchen & sharp", [464,836,478,474,276,1864]],
];

const storageKey = "neiss-web-selected-codes";
const copyTimers = new WeakMap();

function swapCopy(element, html) {
  clearTimeout(copyTimers.get(element));
  if (html === undefined || element.innerHTML === html) {
    element.classList.remove("is-swapping");
    return;
  }
  element.classList.add("is-swapping");
  copyTimers.set(element, setTimeout(() => {
    element.innerHTML = html;
    element.classList.remove("is-swapping");
  }, reduceMotion ? 0 : 180));
}

function savedCodes() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function decodeCatalog(encoded) {
  const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

async function startExplorer() {
  const [catalog, flowPeriods] = await Promise.all([decodeCatalog(encodedCatalog), decodeCatalog(encodedFlowPeriods)]);
  const model = makeExplorer(catalog, flowPeriods);
  const saved = savedCodes();
  let selected = new Set(saved ? model.all.filter(p => saved.includes(model.codes[p])) : model.defaults);
  const explorer = select("#explorer").property("hidden", false);
  const updates = model.charts.map(spec => mountChart(explorer.select("#charts"), spec, model));
  const setLifePreset = mountLifeStory(model);
  const setScrollyPreset = mountFlowStory(model);
  const setScatterPreset = mountScatterStory(model);
  const picker = orderCharts();
  const toggleCustomItems = mountPickerRail(picker);
  function updateProducts() {
    const products = [...selected];
    explorer.selectAll("[data-item-count]").text(`(${products.length})`);
    explorer.selectAll("[data-selection-status]").text(`${products.length} of ${model.all.length} items selected across all charts.`);
    updates.forEach(update => update(products));
  }
  const presetSets = presets.map(([name, codes]) => [name, codes.map(code => model.codes.indexOf(code)).filter(p => p >= 0)]);
  const presetButtons = explorer.selectAll("[data-presets]").selectAll("button.preset").data(presetSets).join("button")
    .attr("type","button").attr("class","preset").text(([name]) => name)
    .on("click", (_, [, products]) => setSelected(new Set(products)));
  // "Custom" opens the item picker and reads as chosen when the selection matches no preset.
  const customButtons = explorer.selectAll("[data-presets]").append("button")
    .attr("type","button").attr("class","preset preset-custom").attr("aria-controls","items")
    .text("Custom").on("click", toggleCustomItems);
  const syncPresets = () => {
    let matched = false;
    presetButtons.attr("aria-pressed", ([, products]) => {
      const on = products.length === selected.size && products.every(p => selected.has(p));
      matched ||= on;
      return on;
    });
    customButtons.attr("aria-pressed", !matched && selected.size > 0);
    // A preset changes the narration alongside the charts.
    const active = presetSets.find(([, products]) => products.length === selected.size && products.every(p => selected.has(p)))?.[0];
    setScrollyPreset(active);
    setLifePreset(active);
    setScatterPreset(active);
  };
  const refreshPicker = mountPicker(select(picker.querySelector(".item-picker")), model, () => selected, setSelected);
  function setSelected(next) {
    selected = next;
    updateProducts();
    syncPresets();
    refreshPicker();
    try {
      localStorage.setItem(storageKey, JSON.stringify([...selected].map(p => model.codes[p])));
    } catch {
      // The page remains usable when local file storage is disabled.
    }
  }
  updateProducts();
  syncPresets();
  select("#loading").property("hidden", true);
  lenis?.resize(); // The first anchor needs the full page height as soon as the charts mount.
  mountTooltip(explorer);
}

function orderCharts() {
  const charts = document.querySelector("#charts");
  const picker = document.querySelector("#items-bar");
  const group = document.createElement("div");
  group.className = "chart-group";
  const view = id => charts.querySelector(`[data-view="${id}"]`);
  group.append(
    view("life").closest(".scrolly"),
    view("flow").closest(".scrolly"),
    view("scatter").closest(".scrolly"),
  );
  charts.append(picker, group);
  return picker;
}

function mountPickerRail(picker) {
  const trigger = picker.querySelector(".picker-trigger");
  const panel = picker.querySelector(".picker-panel");
  const editor = picker.querySelector(".item-picker");
  let pinned = false;
  function setOpen(open) {
    trigger.setAttribute("aria-expanded", String(open));
    panel.inert = !open;
  }
  function close() {
    pinned = false;
    setOpen(false);
  }
  trigger.addEventListener("click", () => {
    pinned = !pinned;
    setOpen(pinned);
  });
  picker.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") setOpen(true);
  });
  picker.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse" && !pinned && !panel.contains(document.activeElement)) setOpen(false);
  });
  picker.addEventListener("focusout", event => {
    if (!pinned && !picker.contains(event.relatedTarget) && !picker.matches(":hover")) setOpen(false);
  });
  document.addEventListener("pointerdown", event => {
    if (!panel.inert && !picker.contains(event.target)) close();
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || panel.inert) return;
    if (picker.contains(document.activeElement)) trigger.focus({preventScroll: true});
    close();
  });
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) close();
  }).observe(trigger);
  return () => {
    editor.open = panel.inert || !editor.open;
    if (editor.open) {
      pinned = true;
      setOpen(true);
      requestAnimationFrame(() => {
        if (!editor.open || panel.inert) return;
        const search = editor.querySelector("[data-item-search]");
        const field = search.getBoundingClientRect();
        const bounds = panel.getBoundingClientRect();
        if (field.top < bounds.top) panel.scrollTop += field.top - bounds.top - 8;
        else if (field.bottom > bounds.bottom) panel.scrollTop += field.bottom - bounds.bottom + 8;
        search.focus({preventScroll: true});
      });
    }
  };
}

// A scroll story: the copy's paragraphs scroll past a pinned chart and each one sets the chart's view.
// While the story is being read the chart's filters and playback are tucked away; once the last
// paragraph has passed, the chart slides to the centre and its controls unfold. Scrolling back up
// reverses both. Narrow screens keep the chart above the copy.
function scrollStory({copy, chart, onIntro, onStep, onDone, stacked = false}) {
  const scrolly = document.createElement("div");
  const steps = document.createElement("div");
  scrolly.className = "scrolly";
  scrolly.classList.toggle("scrolly-stacked", stacked);
  steps.className = "scrolly-steps";
  const intro = document.createElement("div");
  intro.className = "scrolly-intro";
  intro.setAttribute("aria-hidden", "true");
  chart.before(scrolly);
  steps.append(intro, ...copy.children);
  copy.remove();
  scrolly.append(steps, chart);
  const wide = matchMedia("(min-width: 1100px)");
  const paragraphs = [...steps.querySelectorAll(":scope > p")];
  const controls = [...chart.querySelectorAll(".toolbar-wrap, .data")];
  const story = {paragraphs, active: -1, done: null, intro: null, refresh, finish};
  let frame = null;
  let centredWidth = 0;
  function refresh() {
    if (frame === null) frame = requestAnimationFrame(check);
  }
  const isStacked = () => stacked || !wide.matches;
  const endLine = () => innerHeight * (isStacked() ? .53 : .32);
  function finish() {
    const last = paragraphs.filter(p => !p.hidden).at(-1);
    const target = scrollY + last.getBoundingClientRect().bottom - endLine() + 2;
    if (lenis) lenis.scrollTo(target, {immediate: true});
    else window.scrollTo(0, target);
    check();
  }
  function check() {
    frame = null;
    const shown = paragraphs.filter(p => !p.hidden);
    const lastBottom = shown.at(-1).getBoundingClientRect().bottom;
    const done = lastBottom < endLine();
    const readingLine = innerHeight * (isStacked() ? .76 : .52);
    let active = -1;
    if (!done && shown[0].getBoundingClientRect().top <= readingLine) {
      const paragraph = shown.find(p => p.getBoundingClientRect().bottom > readingLine) ?? shown.at(-1);
      active = paragraphs.indexOf(paragraph);
    }
    if (done && (done !== story.done || centredWidth !== innerWidth)) {
      const bounds = scrolly.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(scrolly).columnGap) || 0;
      const centre = isStacked()
        ? bounds.left + bounds.width / 2
        : steps.getBoundingClientRect().right + gap + chart.offsetWidth / 2;
      chart.style.setProperty("--shift", `${document.documentElement.clientWidth / 2 - centre}px`);
      centredWidth = innerWidth;
    }
    if (done !== story.done) {
      story.done = done;
      scrolly.classList.toggle("is-done", done);
      controls.forEach(control => { control.inert = !done; });
      onDone(done);
    }
    const inIntro = !done && active === -1;
    if (inIntro !== story.intro) {
      story.intro = inIntro;
      scrolly.classList.toggle("is-intro", inIntro);
      if (inIntro) onIntro();
    }
    if (active === story.active) return;
    story.active = active;
    paragraphs.forEach((p, i) => p.classList.toggle("is-active", i === active));
    if (active >= 0) onStep(active);
  }
  lenis?.on("scroll", refresh);
  addEventListener("scroll", refresh, {passive: true});
  addEventListener("resize", refresh);
  new ResizeObserver(() => {
    scrolly.style.setProperty("--pinned-chart-height", `${chart.offsetHeight}px`);
  }).observe(chart, {box: "border-box"});
  check();
  return story;
}

// Life-cycle story: one dot walks each product through the age groups. Each preset brings its own
// three products and copy; Story picks and custom selections use the default trio.
function mountLifeStory(model) {
  const spec = model.charts.find(chart => chart.id === "life");
  const product = code => model.codes.indexOf(code);
  const casts = {
    [defaultPreset]:    [1807, 649, 1211],  // floors, toilets, football
    "Around the house": [1807, 4057, 649],  // floors, tables, toilets
    "Team sports":      [1211, 5041, 1212], // football, baseball, golf
    "Wheels & motors":  [5024, 5022, 5040], // scooters, powered scooters, bicycles
    "Kids at play":     [1395, 1233, 1333], // toys, trampolines, skateboards
    "Kitchen & sharp":  [1864, 464, 478],   // counters, knives, drinking glasses
  };
  const copy = document.querySelector("#life-copy");
  const templates = new Map([...copy.querySelectorAll("template[data-life]")].map(t =>
    [t.dataset.life, [...t.content.querySelectorAll("p")].map(p => p.innerHTML)]));
  let name = defaultPreset;
  const cast = () => casts[name].map(product);
  // Steps: each of the three products walks its own line (the labelled dot appears at the youngest age,
  // then sets off), then all three appear together.
  const view = index => {
    const [a, b, c] = cast();
    return [{trace: {p: a, play: true}}, {trace: {p: b, play: true}}, {trace: {p: c, play: true}}, {trace: null}][index];
  };
  spec.setStory(cast());
  const show = index => spec.apply({metric: "share", ...view(index), intro: false, frame: spec.frames.length - 1});
  const showIntro = () => spec.apply({metric: "share", ...view(0), intro: true, frame: spec.frames.length - 1});
  const story = scrollStory({
    copy, chart: document.querySelector('[data-view="life"]'), onIntro: showIntro, onStep: show,
    // Once read, the chart is the reader's: it shows their items (or a preset) with every control.
    onDone: done => {
      spec.setStory(done ? null : cast());
      spec.apply({trace: null, intro: false, frame: spec.frames.length - 1});
    },
  });
  const originals = story.paragraphs.map(p => p.innerHTML);
  return preset => {
    const next = templates.has(preset) ? preset : defaultPreset;
    if (next === name) return;
    name = next;
    story.paragraphs.forEach((p, i) => {
      const html = next === defaultPreset ? originals[i] : templates.get(next)[i];
      // A version without a closing paragraph hides that step (and the all-lines view that goes with it).
      p.hidden = html === undefined;
      swapCopy(p, html);
    });
    if (!story.done) {
      spec.setStory(cast());
      if (story.intro) showIntro();
      else if (story.active >= 0 && !story.paragraphs[story.active].hidden) show(story.active);
    }
    story.refresh();
  };
}

// Flow story: the injury paragraphs; presets swap paragraphs 2–4 and the views that go with them.
function mountFlowStory(model) {
  const spec = model.charts.find(chart => chart.id === "flow");
  const chart = document.querySelector('[data-view="flow"]');
  const product = code => model.codes.indexOf(code);
  // Flow indices — body: 0 Head & face, 2 Shoulder & arm, 3 Wrist & hand, 5 Ankle & foot;
  // diagnosis: 0 Fracture, 1 Sprain / strain, 2 Cut. `route` keeps only that product → body → diagnosis.
  const all = {};
  const headInjury = [1807, 0, 5];
  const fracture = [1807, 1, 0];
  const featuredRoutes = [headInjury, fracture].map(([code, body, diagnosis]) => [product(code), body, diagnosis]);
  const featuredProducts = [product(1807)];
  const featuredPlan = [all, {route: headInjury}, {route: fracture}, all];
  const plans = {
    [defaultPreset]:    featuredPlan,
    "Around the house": [all, {body: 0}, {focus: 1842}, {route: [4057, 0, 2]}],
    "Team sports":      [all, {body: 5}, {focus: 1211}, {route: [1205, 5, 1]}],
    "Wheels & motors":  [all, {body: 0}, {focus: 1333}, {route: [5036, 2, 0]}],
    "Kids at play":     [all, {body: 0}, {focus: 1233}, {route: [1244, 2, 0]}],
    "Kitchen & sharp":  [all, {body: 3}, {focus: 276},  {route: [478, 3, 2]}],
  };
  const copy = document.querySelector("#injury-copy");
  const otherOpening = copy.querySelector("template[data-flow-opening]").content.querySelector("p").innerHTML;
  const templates = new Map(Array.from(copy.querySelectorAll("template[data-scrolly]"), t => [
    t.dataset.scrolly, [otherOpening, ...Array.from(t.content.querySelectorAll("p"), p => p.innerHTML)],
  ]));
  let plan = featuredPlan;
  function apply(view, guided, intro = false) {
    chart.classList.toggle("is-guided", guided);
    spec.setStory(guided ? featuredProducts : null);
    const [code, body, diagnosis] = view.route ?? [];
    spec.apply({
      age: plan === featuredPlan ? 7 : 0,
      intro,
      storyRoutes: guided ? featuredRoutes : view.route ? [[product(code), body, diagnosis]] : undefined,
      focus: view.focus ? product(view.focus) : -1,
      body: body ?? view.body ?? -1,
      diagnosis: diagnosis ?? -1,
      frame: spec.frames.length - 1,
    });
  }
  const show = index => apply(plan[index], plan === featuredPlan);
  const showIntro = () => apply(all, false, true);
  const explore = () => apply(all, false);
  const story = scrollStory({copy, chart, onIntro: showIntro, onStep: show, onDone: done => {
    if (done) explore();
  }});
  const exploreButton = document.createElement("button");
  exploreButton.type = "button";
  exploreButton.className = "text-button flow-explore";
  exploreButton.textContent = "Explore all selected products";
  exploreButton.addEventListener("click", () => {
    story.finish();
    chart.querySelector(".toolbar select").focus({preventScroll: true});
  });
  chart.querySelector(".data").before(exploreButton);
  const originals = story.paragraphs.map(p => p.innerHTML);
  return name => {
    const next = templates.has(name) ? name : defaultPreset;
    if (plan === plans[next]) return;
    const wasGuided = plan === featuredPlan;
    plan = plans[next];
    const captions = templates.get(next) ?? originals;
    story.paragraphs.forEach((p, i) => swapCopy(p, captions[i]));
    if (story.intro) showIntro();
    else if (!story.done && story.active >= 0) show(story.active);
    else if (plan === featuredPlan || wasGuided) explore();
  };
}

function mountScatterStory(model) {
  const spec = model.charts.find(chart => chart.id === "scatter");
  const frame = spec.frames.length - 1;
  const copy = document.querySelector("#scatter-copy");
  const templates = new Map([...copy.querySelectorAll("template[data-scatter]")].map(t =>
    [t.dataset.scatter, [...t.content.querySelectorAll("p")].map(p => p.innerHTML)]));
  const story = scrollStory({
    copy,
    chart: document.querySelector('[data-view="scatter"]'),
    stacked: true,
    onIntro: () => spec.apply({intro: true, frame, age: scatterStoryAges[0], guided: true}),
    onStep: index => spec.apply({intro: false, frame, age: scatterStoryAges[index], guided: true, storyLabels: scatterStoryLabels[name]}),
    onDone: done => { if (done) spec.apply({intro: false, age: 0, guided: false}); },
  });
  const originals = story.paragraphs.map(p => p.innerHTML);
  let name = defaultPreset;
  return preset => {
    name = templates.has(preset) ? preset : defaultPreset;
    const captions = templates.get(name) ?? originals;
    story.paragraphs.forEach((p, i) => swapCopy(p, captions[i]));
    spec.apply({storyLabels: scatterStoryLabels[name]});
    story.refresh();
  };
}

function mountPicker(picker, model, getSelection, setSelection) {
  const search = picker.select("[data-item-search]");
  const selectedButton = picker.select('[data-selection="selected"]');
  const groups = picker.select("[data-groups]");
  const subgroups = picker.select("[data-subgroups]");
  const choices = picker.select("[data-items]");
  const ordered = [...model.all].sort((a, b) => model.products[a].localeCompare(model.products[b]));
  let group = model.groupNames[0];
  let subgroup;
  let selectedOnly = false;

  function chooseCategory() {
    search.property("value", "");
    selectedOnly = false;
    refresh();
  }
  function categoryButtons(container, names, active, onChoose) {
    container.selectAll("button").data(names, name => name).join("button")
      .attr("type","button").attr("aria-pressed", name => name === active).text(name => name)
      .on("click", (_, name) => onChoose(name));
  }
  function refresh() {
    const branch = model.taxonomy.get(group);
    const names = [...branch.keys()].sort();
    if (!branch.has(subgroup)) subgroup = names[0];
    categoryButtons(groups, model.groupNames, group, name => { group = name; chooseCategory(); });
    categoryButtons(subgroups, names, subgroup, name => { subgroup = name; chooseCategory(); });
    selectedButton.attr("aria-pressed", selectedOnly);
    const picked = getSelection();
    const query = search.property("value").trim().toLowerCase();
    const category = new Set(branch.get(subgroup));
    const filtered = ordered.filter(p =>
      (query || selectedOnly || category.has(p)) && (!selectedOnly || picked.has(p)) &&
      (!query || model.products[p].toLowerCase().includes(query) || model.codeLabel(p).includes(query)));
    const entries = choices.selectAll("label").data(filtered, p => p)
      .join(enter => {
        const item = enter.append("label").attr("class","item-choice");
        item.append("input").attr("type","checkbox");
        item.append("span").attr("class","item-name");
        item.append("span").attr("class","item-code");
        return item;
      });
    entries.select("input").property("checked", p => picked.has(p)).on("change", (event, p) => {
      const next = new Set(getSelection());
      if (event.target.checked) next.add(p);
      else next.delete(p);
      const neighbor = event.target.closest("label").nextElementSibling?.querySelector("input") ||
        event.target.closest("label").previousElementSibling?.querySelector("input");
      setSelection(next);
      refresh();
      if (selectedOnly && !next.has(p)) (neighbor || selectedButton.node()).focus();
    });
    entries.select(".item-name").text(p => model.products[p]);
    // Selected items as removable chips above the search field.
    const chosen = [...picked].sort((a, b) => model.products[a].localeCompare(model.products[b]));
    picker.select("[data-chosen]").property("hidden", !chosen.length)
      .selectAll("button").data(chosen, p => p).join("button")
      .attr("type","button").attr("class","chip").attr("aria-label", p => `Remove ${model.products[p]}`)
      .html(p => `<span>${model.products[p].replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"})[c])}</span><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`)
      .on("click", (_, p) => { const next = new Set(getSelection()); next.delete(p); setSelection(next); refresh(); });
    entries.select(".item-code").text(p => model.codeLabel(p));
    choices.selectAll(".empty-items").data(filtered.length ? [] : ["No matching items."])
      .join("p").attr("class","empty-items text-muted").text(message => message);
  }
  search.on("input", refresh);
  selectedButton.on("click", () => { selectedOnly = !selectedOnly; refresh(); });
  picker.select('[data-selection="clear"]').on("click", () => { setSelection(new Set()); refresh(); });
  refresh();
  return refresh;
}

const icon = path => `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const icons = {
  Play: icon('<path d="M6.5 4.5v11l9-5.5z" fill="currentColor"/>'),
  Pause: icon('<path d="M7 4.5v11M13 4.5v11" stroke-width="2.4"/>'),
  Restart: icon('<path d="M4.5 10a5.5 5.5 0 1 0 1.8-4.1"/><path d="M4.5 3.5v3h3"/>'),
  Previous: icon('<path d="M12.5 5 7.5 10l5 5"/>'),
  Next: icon('<path d="M7.5 5l5 5-5 5"/>'),
};

// Charts render as fresh SVG strings. To keep frame changes fluid, every mark is matched to its
// counterpart in the previous render (same tag, same data-mark, same position among those) and its
// geometry, colour and opacity are tweened from the old value. Marks with no counterpart fade in.
const tweened = ["x","y","x1","x2","y1","y2","cx","cy","r","width","height","d","stroke-width","opacity","fill","viewBox"];
function markKeys(root) {
  const keys = new Map(), seen = new Map();
  for (const el of root.querySelectorAll("svg, svg *")) {
    if (el.tagName === "tspan") continue;
    const base = `${el.tagName}|${el.closest("[data-mark]")?.dataset.mark ?? ""}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    keys.set(`${base}|${n}`, el);
  }
  return keys;
}
function morph(before, root, duration, ease) {
  if (reduceMotion || !before.size) return;
  const svg = root.querySelector("svg");
  if (!svg) return;
  const after = markKeys(root);
  for (const [key, el] of after) {
    const old = before.get(key);
    const mark = select(el);
    if (!old) {
      const fade = el.closest("[data-fade]");
      if (el.closest("defs") || (fade && fade !== el) || (!fade && el.tagName === "text")) continue;
      const opacity = el.getAttribute("opacity") ?? 1;
      mark.attr("opacity", 0).transition().duration(fade ? duration / 2 : duration).ease(easeCubicOut).attr("opacity", opacity);
      continue;
    }
    if (el.hasAttribute("data-fade") && old.hasAttribute("opacity") && !el.hasAttribute("opacity")) el.setAttribute("opacity", 1);
    const changed = tweened.filter(a => old.hasAttribute(a) && el.hasAttribute(a) && old.getAttribute(a) !== el.getAttribute(a));
    if (!changed.length) continue;
    const next = Object.fromEntries(changed.map(a => [a, el.getAttribute(a)]));
    for (const a of changed) mark.attr(a, old.getAttribute(a));
    const t = mark.transition().duration(duration).ease(ease);
    for (const a of changed) t.attr(a, next[a]);
  }
  for (const [key, old] of before) {
    if (after.has(key) || !old.hasAttribute("data-fade")) continue;
    const exiting = old.cloneNode(true);
    exiting.setAttribute("aria-hidden", "true");
    exiting.style.pointerEvents = "none";
    svg.prepend(exiting);
    select(exiting).transition().duration(duration / 2).ease(easeCubicOut).attr("opacity", 0).remove();
  }
}

function mountChart(container, spec, model) {
  const section = container.append("section").attr("class","chart").attr("data-view",spec.id)
    .attr("aria-labelledby",`${spec.id}-title`);
  section.append("h2").attr("id",`${spec.id}-title`).text(spec.title);
  if (spec.note) section.append("p").attr("class","view-note").text(spec.note);
  const state = {...spec.defaults, products: [], frame: spec.frames.length - 1};
  const playbackInterval = 850;
  let timer = null;
  let inspected;
  let result;
  let previousWidth = 0;

  // One toolbar row: filters on the left, playback on the right, so the plot gets the vertical room.
  const toolbarWrap = section.append("div").attr("class","toolbar-wrap");
  const toolbarInner = toolbarWrap.append("div").attr("class","toolbar-inner");
  toolbarInner.append("p").attr("class","customize-hint").text("Change these filters and/or timeline to customize this chart.");
  if (spec.id === "flow") {
    toolbarInner.append("div").attr("class","presets flow-presets").attr("data-presets","")
      .attr("role","group").attr("aria-label","Product category presets");
  }
  const toolbar = toolbarInner.append("div").attr("class","toolbar");
  const fields = toolbar.append("div").attr("class","controls");
  const controls = toolbar.append("div").attr("class","controls playback");
  const timeField = controls.append("label").attr("class","field time-field");
  const timeLabel = timeField.append("span").attr("data-frame","");
  let scrubbing = false;
  const range = timeField.append("input").attr("type","range").attr("min",0)
    .attr("max",spec.frames.length-1).attr("step","any").attr("aria-label",spec.frameLabel)
    .on("input", event => {
      pause();
      scrubbing = true;
      const frame = Math.round(+event.target.value);
      if (frame !== state.frame) { state.frame = frame; draw(); }
    })
    .on("change", () => { scrubbing = false; settleThumb(); })
    .on("keydown", event => {
      // Arrow keys step whole frames, as before.
      const delta = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1}[event.key];
      if (delta === undefined) return;
      event.preventDefault();
      step(delta);
    });
  // On release the thumb eases onto the frame it chose instead of jumping.
  function settleThumb() {
    const from = +range.property("value"), to = state.frame;
    if (reduceMotion || from === to) return range.property("value", to);
    const t0 = performance.now();
    const tick = now => {
      if (scrubbing) return;
      const k = Math.min(1, (now - t0) / 180);
      range.property("value", from + (to - from) * easeCubicOut(k));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  const dropdowns = new Map();
  function addDropdown(parent, config) {
    const field = parent.append("label").attr("class","field");
    field.append("span").text(config.label);
    const menu = field.append("select").attr("aria-label",config.label).on("change", event => {
      pause();
      state[config.key] = typeof state[config.key] === "number" ? +event.target.value : event.target.value;
      inspected = undefined;
      draw();
    });
    dropdowns.set(config.key, menu);
    setOptions(menu, config.options);
  }
  function setOptions(menu, options) {
    menu.selectAll("option").data(options, ([key]) => key).join("option")
      .attr("value", ([value]) => value).text(([, label]) => label);
  }
  spec.filters.forEach(config => addDropdown(fields, config));
  const buttons = controls.append("div").attr("class","buttons").attr("role","group").attr("aria-label","Playback controls");
  const addButton = (label, action) => buttons.append("button").attr("type","button").attr("class","icon-button")
    .attr("aria-label",label).attr("data-tooltip",label).html(icons[label]).on("click",action);
  const play = addButton("Play", () => {
    if (timer === null) start(false);
    else { pause(); draw(); }
  }).classed("primary",true);
  addButton("Restart", () => start(true));
  const previous = addButton("Previous", () => step(-1));
  const next = addButton("Next", () => step(1));
  const keyboardHelp = `${spec.id}-keyboard-help`;
  const plot = section.append("div").attr("class","plot").on("click", event => {
    const mark = event.target.closest("[data-mark]");
    if (!mark) {
      // Clicking empty chart space clears a flow selection.
      if (inspected && event.target.closest("svg")) { inspected = undefined; draw(); }
      return;
    }
    const [key,value] = mark.dataset.mark.split(":");
    pause();
    // Clicking the selected stream again steps back: a route returns to its product → body pair, a pair clears.
    if (key === "link" && value === inspected) inspected = value.startsWith("r-") ? `0-${value.split("-").slice(1,3).join("-")}` : undefined;
    else inspected = key === "link" ? value : undefined;
    if (dropdowns.has(key) || (spec.id === "scatter" && key === "inspect")) {
      state[key] = state[key] === +value && (key === "body" || key === "diagnosis") ? -1 : +value;
    }
    draw();
  }).on("keydown", event => {
    const mark = event.target;
    if (!mark.matches('[role="button"][data-mark]')) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      mark.dispatchEvent(new MouseEvent("click", {bubbles:true}));
      return;
    }
    if (event.key === "Escape" && inspected) {
      event.preventDefault();
      inspected = undefined;
      draw();
      return;
    }
    const marks = [...plot.node().querySelectorAll('[role="button"][data-mark]')];
    const index = marks.indexOf(mark);
    const route = event.key === "ArrowRight" && mark.dataset.mark.startsWith("link:0-")
      && marks.find(el => el.dataset.mark.startsWith(`link:r-${mark.dataset.mark.slice(7)}-`));
    const delta = {ArrowLeft:-1, ArrowUp:-1, ArrowRight:1, ArrowDown:1}[event.key];
    const target = route || (event.key === "Home" ? marks[0] : event.key === "End" ? marks.at(-1)
      : delta === undefined ? null : marks[(index + delta + marks.length) % marks.length]);
    if (target) {
      event.preventDefault();
      mark.tabIndex = -1;
      target.tabIndex = 0;
      target.focus({preventScroll:true});
    }
  }).on("focusin", () => {
    if (timer !== null) { pause(); draw(false); }
  });
  if (spec.id !== "life") {
    section.append("p").attr("id",keyboardHelp).attr("class","sr-only")
      .text(spec.id === "flow"
        ? "Use the arrow keys to move between bands and Enter to select. After selecting a product and body region, Right Arrow moves to its diagnoses. Escape clears the selection."
        : "Use the arrow keys to move between products and Enter to inspect one.");
  }
  const legend = section.append("div").attr("class","legend");
  const detail = section.append("p").attr("class","detail").attr("aria-live","polite").attr("aria-atomic","true");
  const data = section.append("details").attr("class","data").on("toggle", showTable);
  data.append("summary").text("View data table");
  const table = data.append("div");

  function showTable() {
    if (data.property("open") && result?.table) table.html(result.table());
  }
  function draw(announce = true) {
    const width = Math.floor(plot.node().getBoundingClientRect().width);
    if (width < 1) return;
    previousWidth = width;
    for (const [key,menu] of dropdowns) menu.property("value", String(state[key]));
    if (!scrubbing) range.property("value",state.frame);
    range.attr("aria-valuetext",spec.frames[state.frame]);
    timeLabel.text(`${spec.frameLabel} · ${spec.frames[state.frame]}`);
    const playLabel = timer === null ? "Play" : "Pause";
    if (play.attr("aria-label") !== playLabel) play.attr("aria-label",playLabel).attr("data-tooltip",playLabel).html(icons[playLabel]);
    previous.property("disabled",state.frame === 0);
    next.property("disabled",state.frame === spec.frames.length-1);
    result = state.products.length || (state.intro && spec.id !== "flow")
      ? spec.draw(width,state,inspected,spec.id === "flow" ? fitHeight() : undefined) : {
      plot:'<div class="empty-notice" role="status"><p>Please select at least one item.</p><span>Pick a preset above, or open Edit items.</span></div>',
      legend:"", detail:"",
      table:() => "<p>Choose products to see estimates.</p>",
    };
    const plotNode = plot.node();
    const focused = document.activeElement;
    const hadFocus = plotNode.contains(focused);
    const tabStop = plotNode.querySelector('[role="button"][tabindex="0"]')?.dataset.mark;
    const before = markKeys(plotNode);
    plot.html(result.plot);
    // A chart can run its own entrance (the life-cycle dot); everything else morphs from the last frame.
    if (result.animate) result.animate(plot.node(), reduceMotion);
    else if (!hadFocus && (!state.intro || spec.id === "flow")) {
      morph(before, plot.node(), scrubbing ? 260 : timer === null ? 420 : 700, spec.id === "flow" ? easeCubicOut : easeCubicInOut);
    }
    if (spec.id !== "life" && section.node().closest(".is-done")) {
      const marks = [...plotNode.querySelectorAll('[data-tooltip][data-mark]:not([aria-hidden])')]
        .filter(mark => mark.dataset.mark.startsWith(spec.id === "flow" ? "link:" : "inspect:"));
      const activeMark = spec.id === "flow" ? `link:${inspected}` : `inspect:${state.inspect}`;
      const previousMark = hadFocus ? focused.dataset.mark : tabStop;
      const parentMark = previousMark?.replace(/^link:r-(\d+-\d+)-\d+$/, "link:0-$1");
      const target = marks.find(mark => mark.dataset.mark === previousMark)
        ?? marks.find(mark => mark.dataset.mark === parentMark)
        ?? marks.find(mark => mark.dataset.mark === activeMark) ?? marks[0];
      if (target) {
        const svg = plotNode.querySelector("svg");
        svg.setAttribute("role","group");
        svg.setAttribute("aria-describedby",keyboardHelp);
        for (const mark of marks) {
          mark.setAttribute("role","button");
          mark.setAttribute("aria-label",mark.dataset.tooltip);
          mark.setAttribute("aria-pressed",String(mark.dataset.mark === activeMark));
          mark.tabIndex = mark === target ? 0 : -1;
        }
      }
      if (hadFocus) (target ?? data.select("summary").node()).focus({preventScroll:true});
    }
    legend.html(result.legend || "").property("hidden",!result.legend);
    detail.attr("aria-live",announce ? "polite" : "off");
    if (detail.text() !== result.detail) detail.text(result.detail);
    showTable();
  }
  // Plot height that keeps title, controls, plot and readout in the viewport.
  function fitHeight() {
    const box = getComputedStyle(section.node());
    const wrap = toolbarWrap.node();
    const target = getComputedStyle(wrap).getPropertyValue("--open").trim() === "0" ? 0 : toolbarInner.node().scrollHeight;
    const chrome = section.node().offsetHeight - parseFloat(box.paddingTop) - parseFloat(box.paddingBottom)
      - plot.node().offsetHeight - wrap.offsetHeight + target;
    return innerHeight - chrome - (box.position === "sticky" ? 64 : 32);
  }
  function pause() {
    clearInterval(timer);
    timer = null;
  }
  function step(direction) {
    pause();
    state.frame = Math.max(0,Math.min(spec.frames.length-1,state.frame+direction));
    draw();
  }
  function start(reset) {
    pause();
    if (reset || state.frame === spec.frames.length-1) state.frame = 0;
    timer = setInterval(() => {
      state.frame++;
      const finished = state.frame === spec.frames.length-1;
      if (finished) pause();
      draw(finished);
    },playbackInterval);
    draw();
  }
  if (spec.id === "flow") {
    let lastViewport = innerHeight;
    addEventListener("resize", () => { if (innerHeight !== lastViewport) { lastViewport = innerHeight; draw(false); } });
  }
  new ResizeObserver(() => {
    if (Math.floor(plot.node().getBoundingClientRect().width) !== previousWidth) draw(false);
  }).observe(plot.node());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && timer !== null) { pause(); draw(false); }
  });
  // Scroll steps set filters directly; a product that isn't selected falls back to "any".
  spec.apply = ({inspected: highlight, ...patch}) => {
    pause();
    inspected = highlight;
    Object.assign(state, patch);
    if (state.focus !== -1 && !state.products.includes(state.focus)) state.focus = -1;
    draw();
  };
  let selection = [];
  let story = null;
  spec.setStory = list => {
    if (story === list) return;
    story = list;
    setProducts(story ?? selection);
  };
  return products => { selection = products; setProducts(story ?? selection); };
  function setProducts(products) {
    pause();
    inspected = undefined;
    state.products = products;
    if (spec.id === "scatter" && !products.includes(state.inspect)) state.inspect = products[0] ?? -1;
    for (const key of ["inspect","focus"]) {
      const menu = dropdowns.get(key);
      if (!menu) continue;
      const options = products.map(p => [p,`${model.shortName(p, 30)} (${model.codeLabel(p)})`]);
      if (!products.includes(state[key])) state[key] = key === "focus" ? -1 : products[0] ?? -1;
      setOptions(menu,key === "focus" ? [[-1,"Any selected product"],...options] : options);
      menu.property("disabled",!products.length);
    }
    draw();
  }
}

function mountTooltip(explorer) {
  const tooltip = select("#chart-tooltip");
  const hide = () => tooltip.property("hidden",true);
  explorer.on("pointermove.tooltip", event => {
    const mark = event.target.closest("[data-tooltip]");
    if (!mark || event.pointerType === "touch") { hide(); return; }
    tooltip.text(mark.dataset.tooltip).property("hidden",false);
    const box = tooltip.node().getBoundingClientRect();
    const left = Math.max(8,Math.min(event.clientX+12,window.innerWidth-box.width-8));
    const top = event.clientY+16+box.height < window.innerHeight ? event.clientY+16 : Math.max(8,event.clientY-box.height-12);
    tooltip.style("left",`${left}px`).style("top",`${top}px`);
  }).on("pointerleave.tooltip pointerdown.tooltip",hide);
  document.addEventListener("scroll",hide,{passive:true,capture:true});
}

startExplorer().catch(error => {
  console.error(error);
  select("#explorer").property("hidden",true);
  select("#loading").attr("role","alert").text("The injury data could not load. Open this page in a current browser and keep its assets folder alongside it.");
});
