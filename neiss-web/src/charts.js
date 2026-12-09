import { scaleLinear, scaleLog, select as d3select, easeCubicInOut } from "d3";

export const greyWaveCodes = [1807, 1842, 4076, 649, 611, 4074, 670, 676, 1211, 1233];
const scatterLabels = new Map([[649, "Toilets"], [1807, "Floors"], [670, "Recliners"], [464, "Knives"], [1205, "Basketball"]]);

export function makeExplorer(D) {
  const empty = [-1, 0, 0, 0];
  const defaults = greyWaveCodes
    .map((code) => D.codes.indexOf(code))
    .filter((i) => i >= 0);
  D.series = D.series.map((year) =>
    year.map((records) => {
      const row = Array(D.codes.length).fill(empty);
      for (const [p, n, w, k = 0, ow = 0] of records) row[p] = [n, w, k, ow];
      return row;
    }),
  );
  const years = D.series.map((_, i) => 2006 + i);
  const periods = ["2006–2010", "2011–2015", "2016–2020", "2021–2025"];
  const yearOptions = years.map(String);
  const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const pct = (v) => `${v.toFixed(1)}%`;
  const num = (v) => fmt.format(v);
  // The aggregates only keep estimates that pass CPSC's floor (≥20 cases, ≥1,200 weighted visits).
  // Products that never pass it, in any year, age or route, can only ever show "Unavailable", so the picker leaves them out.
  const all = D.products
    .map((_, i) => i)
    .filter(
      (p) =>
        D.series.some((year) => year.some((row) => row[p][0] !== -1)) ||
        D.paths.some((f) => f.some((a) => a.some((r) => r[0] === p))),
    );
  const seriesColors = [1, 2, 3, 4, 5, 6, 2, 3, 4];
  const color = (i) =>
    `var(--viz-series-${seriesColors[i % seriesColors.length]}, var(--primary))`;
  const dash = (p) => ["", "7 4", "3 3", "9 3 2 3"][Math.floor(p / 6) % 4];
  const eligible = (n, w) => n >= 20 && w >= 1200;
  const adequate = (record) => eligible(record[0], record[1]);
  const show = (record, format) =>
    adequate(record) ? format(record[1]) : "Unavailable";
  const percent = (v, total) => (total > 0 ? (100 * v) / total : 0);
  const esc = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const items = (names) => names.map((name, i) => [i, name]);
  const select = (key, label, options) => ({ key, label, options });
  const table = (head, rows, caption) =>
    `<div class="table-responsive" data-lenis-prevent><table class="table table-sm"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
      .map(
        (row) =>
          `<tr><th scope="row">${esc(row[0])}</th>${row
            .slice(1)
            .map((v) => `<td>${esc(v)}</td>`)
            .join("")}</tr>`,
      )
      .join("")}</tbody></table></div>`;
  const svg = (w, h, label, contents) =>
    `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${contents}</svg>`;
  const line = (x1, y1, x2, y2, cls = "gridline", extra = "") =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}" ${extra}/>`;
  const label = (x, y, value, anchor = "start", cls = "", extra = "") =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}" ${extra}>${esc(value)}</text>`;
  const tooltip = (value) => `data-tooltip="${esc(value)}"`;
  const shareMax =
    Math.ceil(
      D.series.reduce(
        (max, year, y) =>
          Math.max(
            max,
            ...year.map((row, a) =>
              percent(Math.max(...row.map((r) => r[1])), D.totals[y][a]),
            ),
          ),
        0,
      ) / 10,
    ) * 10;
  const countMax =
    Math.ceil(
      D.series.reduce(
        (max, y) =>
          Math.max(max, ...y.map((a) => Math.max(...a.map((r) => r[1])))),
        0,
      ) / 500000,
    ) * 500000;
  const outcomeMax = Math.min(
    100,
    Math.max(
      10,
      Math.ceil(
        Math.max(
          ...D.series.flatMap((y) =>
            y.flatMap((a) =>
              a
                .filter((r) => adequate(r) && eligible(r[2], r[3]))
                .map((r) => percent(r[3], r[1])),
            ),
          ),
        ) / 10,
      ) * 10,
    ),
  );
  const filters = {
    age: () => select("age", "Age group", items(D.ages)),
    metric: () =>
      select("metric", "Show", [
        ["count", "Estimated visits"],
        ["share", "Share of visits"],
      ]),
    product: () => select("inspect", "Inspect product", []),
  };

  // Greedy word wrap; the last allowed line ends in an ellipsis when the name runs longer.
  const wrap = (text, width, maxLines) => {
    const lines = [];
    for (const word of text.split(" ")) {
      const last = lines.length - 1;
      if (last >= 0 && (lines[last] + " " + word).length <= width)
        lines[last] += " " + word;
      else lines.push(word);
    }
    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, width - 1)}…`;
    return kept;
  };
  const codeLabel = (p) => String(D.codes[p]).padStart(4, "0");
  // Concise display names. NEISS titles are long ("Sofas, couches, davenports, divans or studio couches"),
  // so views use a short name and keep the full title for hover. Rule: drop parentheticals and
  // "not elsewhere classified"-style tails, then keep the first item of a list ("A, B or C" → "A").
  // Hand-picked names cover titles the rule would garble or make ambiguous.
  const named = {
    679: "Sofas & couches",
    676: "Rugs & carpets",
    611: "Bathtubs & showers",
    1884: "Ceilings & walls",
    4056: "Cabinets & shelves",
    1819: "Nails & screws",
    5036: "Off-road motorbikes",
    3286: "ATVs",
    5045: "E-bikes",
    5022: "Powered scooters",
    5024: "Scooters",
    1244: "Climbing frames",
    478: "Drinking glasses",
    1864: "Counters",
    836: "Utility knives",
    670: "Recliners",
    1817: "Porches & balconies",
    4057: "Tables",
    1616: "Jewelry",
    3299: "Exercise",
    1395: "Toys",
  };
  const trimmed = D.products.map((title) => {
    let name = title.split(" -> ").pop();
    while (/\([^()]*\)/.test(name)) name = name.replace(/\s*\([^()]*\)/g, "");
    return (
      name
        .replace(
          /,?\s*(not elsewhere classified|other or not specified|not specified|unspecified)\b.*$/i,
          "",
        )
        .trim() || title
    );
  });
  const conciseName = D.products.map(
    (title, p) =>
      named[D.codes[p]] ??
      (trimmed[p].split(",")[0].split(" or ")[0].trim() || trimmed[p]),
  );
  // Two products must never share a name: colliding ones fall back to the fuller form, then the code.
  const counts = (names) =>
    names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map());
  let seen = counts(conciseName);
  conciseName.forEach((n, p) => {
    if (seen.get(n) > 1 && !named[D.codes[p]]) conciseName[p] = trimmed[p];
  });
  seen = counts(conciseName);
  conciseName.forEach((n, p) => {
    if (seen.get(n) > 1 && !named[D.codes[p]])
      conciseName[p] = `${n} (${String(D.codes[p]).padStart(4, "0")})`;
  });
  const shortProduct = (p, limit = 40) =>
    conciseName[p].length <= limit
      ? conciseName[p]
      : `${conciseName[p].slice(0, limit - 1)}…`;
  const families = {
    1: ["Household", "Laundry & cleaning appliances"],
    2: ["Household", "Kitchen appliances"],
    3: ["Household", "Heating, cooling & air"],
    4: ["Household", "Kitchenware & household equipment"],
    5: ["Household", "Electronics & media"],
    6: ["Household", "Furniture & fixtures"],
    7: ["Buildings & tools", "Safety & security"],
    8: ["Buildings & tools", "Workshop equipment & tools"],
    9: ["Chemicals & medicines", "Household chemicals & fuels"],
    10: ["Outdoors", "Farm & garden supplies"],
    11: ["Household", "Containers & packaging"],
    12: ["Sports & recreation", "Sports & activities"],
    13: ["Sports & recreation", "Play, toys & hobbies"],
    14: ["Outdoors", "Lawn & garden equipment"],
    15: ["Children & personal care", "Nursery & baby equipment"],
    16: ["Children & personal care", "Clothing & personal products"],
    17: ["Household", "Decorations, pets & miscellaneous supplies"],
    18: ["Buildings & tools", "Structures & materials"],
    19: ["Chemicals & medicines", "Medicines & cosmetics"],
    23: ["Other", "School equipment"],
    26: ["Children & personal care", "Oral hygiene"],
    32: ["Sports & recreation", "Recreation & mobility equipment"],
    40: ["Household", "Furnishings & equipment"],
    48: ["Other", "Straps"],
    50: ["Sports & recreation", "Recreation equipment & toys"],
    55: ["Other", "Other recorded associations"],
  };
  const taxonomy = new Map();
  for (const p of all) {
    const [group, subgroup] =
      /\bbicycles?\b/i.test(D.products[p]) &&
      !/excluding bicycles/i.test(D.products[p])
        ? ["Sports & recreation", "Bicycles & accessories"]
        : families[Math.floor(D.codes[p] / 100)] || [
            "Other",
            "Additional codes",
          ];
    if (!taxonomy.has(group)) taxonomy.set(group, new Map());
    const subgroups = taxonomy.get(group);
    if (!subgroups.has(subgroup)) subgroups.set(subgroup, []);
    subgroups.get(subgroup).push(p);
  }
  const groupNames = [...taxonomy.keys()].sort();
  const charts = [];
  charts.push({
    id: "heat",
    title: "How injuries change with age",
    note: "Share of emergency department visits within each age group, or estimated visit counts.",
    frames: yearOptions,
    frameLabel: "Year",
    defaults: { metric: "share", inspect: defaults[0], age: 7 },
    filters: [
      filters.metric(),
      filters.product(),
      select("age", "Inspect age group", items(D.ages).slice(1)),
    ],
    extraMark: "age",
    draw(w, s) {
      const ageGroups = D.ages.slice(1);
      const left = w < 490 ? 112 : 210;
      const cell = Math.max(1, (w - left - 2) / ageGroups.length);
      const titleH = 24;
      const header = titleH + (cell < 43 ? 44 : 27);
      // Full product names wrap in the label column; each row grows to fit its lines (at most 4).
      const lineH = 15,
        perLine = Math.floor((left - 12) / 6.4);
      const wrapped = s.products.map((p) => wrap(conciseName[p], perLine, 3));
      const rowH = wrapped.map((lines) =>
        Math.max(34, lines.length * lineH + 12),
      );
      const rowY = rowH.map(
        (_, i) => header + rowH.slice(0, i).reduce((a, b) => a + b, 0),
      );
      const h = header + 2 + rowH.reduce((a, b) => a + b, 0);
      // Colour scale tops out at the largest value among the products shown, over every year and age,
      // so small shares still read and the scale holds steady while the years play.
      const value0 = (y, a, p) => {
        const r = D.series[y][a][p];
        return adequate(r)
          ? s.metric === "share"
            ? percent(r[1], D.totals[y][a])
            : r[1]
          : 0;
      };
      let peak = 0;
      for (let y = 0; y < D.series.length; y++)
        for (let a = 1; a < D.ages.length; a++)
          for (const p of s.products) peak = Math.max(peak, value0(y, a, p));
      const max = Math.max(peak, s.metric === "share" ? 0.5 : 1000);
      const records = D.series[s.frame];
      const value = (r, a) =>
        s.metric === "share" ? percent(r[1], D.totals[s.frame][a]) : r[1];
      const full = (r, a) =>
        s.metric === "share" ? pct(value(r, a)) : num(r[1]);
      const display = (r, a) => show(r, () => full(r, a));
      const stacked = cell < 43;
      let marks =
        label(
          left + 1,
          14,
          "Age group (years) →",
          "start",
          "axis-label text-small",
        ) + label(0, header - 9, "Product ↓", "start", "axis-label text-small");
      marks += ageGroups
        .map((a, i) => {
          const x = left + cell * (i + 0.5);
          const [start, end] = a.split("–");
          return stacked && end
            ? label(x, titleH + 16, start + "–", "middle", "text-small") +
                label(x, titleH + 33, end, "middle", "text-small")
            : label(x, titleH + (stacked ? 25 : 18), a, "middle", "text-small");
        })
        .join("");
      const rows = s.products.map((p, i) => {
        const y = rowY[i],
          boxH = rowH[i] - 4,
          lines = wrapped[i];
        const first = y + boxH / 2 - ((lines.length - 1) * lineH) / 2 + 4;
        marks += `<text x="0" y="${first}" class="text-small" ${tooltip(`${D.products[p]} (${codeLabel(p)})`)}>${lines
          .map((t, k) => `<tspan x="0" dy="${k ? lineH : 0}">${esc(t)}</tspan>`)
          .join("")}</text>`;
        const values = ageGroups.map((_, j) => {
          const a = j + 1,
            r = records[a][p],
            x = left + cell * j;
          const level = adequate(r)
            ? Math.min(100, (100 * value(r, a)) / max)
            : 0;
          const selected = s.inspect === p && s.age === a;
          const text = adequate(r)
            ? s.metric === "share"
              ? pct(value(r, a))
              : compact.format(r[1])
            : "–";
          const tip = `${D.products[p]}, ages ${D.ages[a]}, ${years[s.frame]} · ${display(r, a)}`;
          const fill = `color-mix(in srgb, var(--viz-series-1, var(--primary)) ${level}%, var(--heat-low, var(--muted)))`;
          marks += `<g data-mark="inspect:${p}:${a}" class="cursor-interaction" ${tooltip(tip)}><rect x="${x + 1}" y="${y}" width="${Math.max(1, cell - 2)}" height="${boxH}" rx="2" fill="${fill}" ${selected ? 'stroke="var(--foreground)" stroke-width="1.5"' : ""}/>`;
          if (cell >= 56 || !adequate(r)) {
            const ink =
              level >= 53 ? "light-dark(#fff, #191b1a)" : "var(--foreground)"; // light text on dark cells
            marks += label(
              x + cell / 2,
              y + boxH / 2 + 4,
              text,
              "middle",
              "text-small",
              `style="fill:${ink};pointer-events:none"`,
            );
          }
          marks += "</g>";
          return display(r, a);
        });
        return [D.products[p], ...values];
      });
      const r = records[s.age][s.inspect];
      const detail = s.products.includes(s.inspect)
        ? `${D.products[s.inspect]} · ages ${D.ages[s.age]} · ${years[s.frame]} · ${adequate(r) ? `${num(r[1])} estimated visits (${pct(percent(r[1], D.totals[s.frame][s.age]))} of age-group visits)` : display(r, s.age)}`
        : "Choose a visible product to inspect a cell.";
      return {
        plot: svg(
          w,
          h,
          `Heatmap, ${years[s.frame]}, ${s.metric === "share" ? "share of visits" : "estimated visits"} by age and product. The data table lists every cell.`,
          marks,
        ),
        legend: `<div class="scale text-small"><span>0</span><span class="ramp" aria-hidden="true"></span><span>${s.metric === "share" ? pct(max) : compact.format(max) + " visits"}</span><span>· – Unavailable</span></div>`,
        detail,
        table: () =>
          table(
            ["Product", ...ageGroups],
            rows,
            `Age and product, ${years[s.frame]}`,
          ),
      };
    },
  });

  charts.push({
    id: "flow",
    title: "From product to injury",
    note: "Band width shows five years of estimated visits by primary body region and diagnosis. Click a product’s stream to follow it to its diagnoses, then click one diagnosis to isolate it. Routes below the display thresholds are omitted.",
    frames: periods,
    frameLabel: "Period",
    defaults: { age: 0, focus: -1, body: -1, diagnosis: -1 },
    filters: [
      filters.age(),
      select("focus", "Focus on product", []),
      select("body", "Body region", [[-1, "Any region"], ...items(D.body)]),
      select("diagnosis", "Diagnosis", [
        [-1, "Any diagnosis"],
        ...items(D.diagnosis),
      ]),
    ],
    draw(w, s, inspected, fit = Infinity) {
      const routes = (frame) =>
        D.paths[frame][s.age].filter(
          ([p, b, d]) =>
            s.products.includes(p) &&
            (s.focus === -1 || s.focus === p) &&
            (s.body === -1 || s.body === b) &&
            (s.diagnosis === -1 || s.diagnosis === d),
        );
      const shown = routes(s.frame);
      const bandGroups = [new Map(), new Map()];
      const totals = [new Map(), new Map(), new Map()];
      let overall = 0;
      const add = (map, k, value) => map.set(k, (map.get(k) || 0) + value);
      for (const [p, b, d, , v] of shown) {
        [p, b, d].forEach((node, i) => add(totals[i], node, v));
        add(bandGroups[0], `${p}-${b}`, v);
        add(bandGroups[1], `${b}-${d}`, v);
        overall += v;
      }
      const data = () =>
        shown.length
          ? table(
              [
                "Product",
                "Body region",
                "Diagnosis",
                "Est. visits",
                "Sample cases",
              ],
              [...shown]
                .sort((a, b) => b[4] - a[4])
                .map(([p, b, d, n, v]) => [
                  D.products[p],
                  D.body[b],
                  D.diagnosis[d],
                  num(v),
                  num(n),
                ]),
              `Routes, ${periods[s.frame]}, ${D.ages[s.age]}`,
            )
          : "<p>No available routes.</p>";
      if (!shown.length)
        return {
          plot: "",
          table: data,
          detail: "No routes meet the display thresholds for this selection.",
        };
      const top = 38,
        preferredGap = 21,
        nodeW = 8,
        thinnest = 5,
        tallest = 1600;
      const widest = Math.max(...totals.map((m) => m.size));
      // Height needed so the smallest node in a period is at least `thinnest` px tall.
      const needed = (frame) => {
        const sums = [new Map(), new Map(), new Map()];
        let sum = 0;
        for (const [p, b, d, , v] of routes(frame)) {
          [p, b, d].forEach((node, i) => add(sums[i], node, v));
          sum += v;
        }
        if (!sum) return 0;
        const fixed =
          top + 14 + (Math.max(...sums.map((m) => m.size)) - 1) * preferredGap;
        const smallest = Math.min(...sums.flatMap((m) => [...m.values()]));
        return (
          fixed +
          Math.max(
            Math.max(365, top + 100 + widest * preferredGap) - fixed,
            (sum * thinnest) / smallest,
          )
        );
      };
      // Tallest period sets the height, so scrubbing never resizes the page. `fit` is the room left in the
      // viewport once the chart's title and controls are on screen; streams thin out rather than overflow it.
      const height = Math.round(
        Math.max(
          260,
          Math.min(tallest, fit, Math.max(...periods.map((_, f) => needed(f)))),
        ),
      );
      const room = height - top - 14;
      // Leave room for the bands even when a large selection must fit a short viewport.
      const gap = Math.min(preferredGap, (room * 2) / (3 * Math.max(1, widest - 1)));
      const scale = (room - (widest - 1) * gap) / overall;
      const left = w < 475 ? 72 : 94,
        right = w < 475 ? 113 : 130;
      const xs = [left, (left + w - right) / 2, w - right];
      const names = [D.products, D.body, D.diagnosis];
      const short = [
        D.products,
        [
          "Head / face",
          "Torso / neck",
          "Arm",
          "Wrist / hand",
          "Leg / knee",
          "Ankle / foot",
          "Other",
        ],
        [
          "Fracture",
          "Sprain / strain",
          "Cut",
          "Bruise / scrape",
          "Concussion",
          "Internal injury",
          "Other",
        ],
      ];
      const layout = totals.map((map) => {
        let y = top + ((widest - map.size) * gap) / 2;
        const nodes = new Map();
        for (const [i, n] of [...map].sort((a, b) => a[0] - b[0])) {
          nodes.set(i, { y, n, in: 0, out: 0 });
          y += n * scale + gap;
        }
        return nodes;
      });
      let ribbons = "",
        marks = "",
        description = `${num(overall)} estimated product–visit associations shown · ${D.ages[s.age]}`;
      // Two-step drill-down. Click a product → body stream ("0-p-b") to light that pair's routes on the right;
      // then click one of those ("r-p-b-d") to isolate a single product → body → diagnosis route.
      const [kind, ...ids] = (inspected || "").split("-");
      const pair =
        kind === "0" || kind === "r" ? ids.slice(0, 2).map(Number) : null;
      const route = kind === "r" ? Number(ids[2]) : null;
      const bandTop = new Map();
      // With a product → body pair selected, only that pair's right-side routes keep hover boxes; the faded rest go quiet.
      bandGroups.forEach((bands, i) => {
        for (const [key, v] of [...bands].sort((a, b) =>
          a[0].localeCompare(b[0]),
        )) {
          const [a, b] = key.split("-").map(Number);
          const start = layout[i].get(a),
            end = layout[i + 1].get(b);
          const thick = v * scale,
            x1 = xs[i] + nodeW,
            x2 = xs[i + 1],
            mid = (x1 + x2) / 2;
          if (i) bandTop.set(key, [start.y + start.out, end.y + end.in]);
          const y1 = start.y + start.out + thick / 2,
            y2 = end.y + end.in + thick / 2;
          start.out += thick;
          end.in += thick;
          const text = `${names[i][a]} → ${names[i + 1][b]} · ${num(v)} estimated visits across the shown products`;
          const mark = `${i}-${key}`;
          if (inspected === mark) description = text;
          const lit = pair
            ? i === 0 && a === pair[0] && b === pair[1]
            : inspected === mark;
          const opacity = lit
            ? 0.88
            : pair
              ? i
                ? 0.1
                : 0.14
              : inspected
                ? 0.2
                : 0.32;
          ribbons += `<path d="M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}" fill="none" stroke="${i ? "var(--viz-series-2, var(--primary))" : color(a)}" stroke-width="${thick}" opacity="${opacity}" class="cursor-interaction" data-mark="link:${mark}" ${i && pair ? "" : tooltip(text)}/>`;
        }
      });
      if (pair) {
        const [p, b] = pair;
        const legs = shown.filter((r) => r[0] === p && r[1] === b);
        const pairTotal = legs.reduce((sum, r) => sum + r[4], 0);
        const x1 = xs[1] + nodeW,
          x2 = xs[2],
          mid = (x1 + x2) / 2;
        for (const [, , d, , v] of legs) {
          const [top1, top2] = bandTop.get(`${b}-${d}`),
            thick = v * scale;
          const chosen = route === d;
          const text = `${D.products[p]} → ${D.body[b]} → ${D.diagnosis[d]} · ${num(v)} estimated visits`;
          if (chosen) description = text;
          ribbons += `<path d="M${x1},${top1 + thick / 2} C${mid},${top1 + thick / 2} ${mid},${top2 + thick / 2} ${x2},${top2 + thick / 2}" fill="none" stroke="${color(p)}" stroke-width="${Math.max(1.5, thick)}" opacity="${route === null || chosen ? 0.9 : 0.16}" class="cursor-interaction" data-mark="link:r-${p}-${b}-${d}" ${tooltip(text)}/>`;
        }
        if (route === null)
          description = `${D.products[p]} → ${D.body[b]} · ${num(pairTotal)} estimated visits. Select a stream on the right to follow one diagnosis.`;
      }
      layout.forEach((nodes, i) => {
        for (const [k, node] of nodes) {
          const x = xs[i],
            y = node.y,
            h = node.n * scale;
          const title =
            i === 0
              ? shortProduct(k, w < 475 ? 10 : 14)
              : w < 475
                ? short[i][k]
                : names[i][k];
          const tip = `${names[i][k]} · ${num(node.n)} estimated product–visit associations shown`;
          marks +=
            `<rect x="${x}" y="${y}" width="${nodeW}" height="${h}" rx="1" fill="${i === 0 ? color(k) : "var(--foreground)"}" class="cursor-interaction" data-mark="${["focus", "body", "diagnosis"][i]}:${s.focus === k && i === 0 ? -1 : k}" ${tooltip(tip)}/>` +
            label(
              i === 0 ? x - 4 : i === 1 ? x + nodeW / 2 : x + nodeW + 4,
              y + h / 2 + 4,
              title,
              i === 0 ? "end" : i === 1 ? "middle" : "start",
              "flow-label text-small",
            );
        }
      });
      const heads = [
        label(left - 4, 17, "Product", "end", "text-small"),
        label(xs[1] + 4, 17, "Body region", "middle", "text-small"),
        label(w - 1, 17, "Diagnosis", "end", "text-small"),
      ].join("");
      return {
        plot: svg(
          w,
          height,
          `Product to body region to diagnosis, ${periods[s.frame]}, ${D.ages[s.age]}. ${description}. The table lists complete routes.`,
          heads + ribbons + marks,
        ),
        detail: description,
        table: data,
      };
    },
  });

  function axis(w, h, xTicks, yTicks, x, y, left, bottom, xName, yName) {
    let marks =
      label(left, 14, yName, "start", "axis-label text-small") +
      label((left + w) / 2, h - 3, xName, "middle", "axis-label text-small");
    for (const [v, name] of yTicks) {
      marks +=
        line(left, y(v), w - 15, y(v)) +
        label(left - 5, y(v) + 4, name, "end", "text-small");
    }
    for (const [v, name] of xTicks) {
      marks +=
        line(x(v), bottom, x(v), bottom + 4) +
        label(x(v), bottom + 17, name, "middle", "text-small");
    }
    return marks;
  }

  charts.push({
    id: "scatter",
    title: "Visit volume and hospital admission or transfer",
    note: "Each dot is one product. Compare the number of visits with the share ending in admission or transfer to another hospital.",
    frames: yearOptions,
    frameLabel: "Year",
    defaults: { age: 0, scale: "log", inspect: defaults[0] },
    filters: [
      filters.age(),
      select("scale", "Visits axis", [
        ["log", "Log scale"],
        ["linear", "Linear scale"],
      ]),
      filters.product(),
    ],
    draw(w, s) {
      const h = 313,
        bottom = h - 44,
        left = 47,
        right = 35;
      const x = (
        s.scale === "log"
          ? scaleLog().domain([1000, countMax])
          : scaleLinear().domain([0, countMax])
      ).range([left, w - right]);
      const y = scaleLinear([0, outcomeMax], [bottom, 25]);
      const xt =
        s.scale === "log"
          ? w < 390
            ? [1000, 100000, 1000000]
            : [1000, 10000, 100000, 1000000]
          : [0, countMax / 4, countMax / 2, (countMax * 3) / 4, countMax];
      const yt = Array.from({ length: 5 }, (_, i) => [
        (i * outcomeMax) / 4,
        `${(i * outcomeMax) / 4}%`,
      ]);
      const entries = s.products.map((p) => [p, D.series[s.frame][s.age][p]]);
      const valid = (r) => adequate(r) && eligible(r[2], r[3]);
      let marks = axis(
        w,
        h,
        xt.map((v) => [v, compact.format(v)]),
        yt,
        x,
        y,
        left,
        bottom,
        s.scale === "log" ? "Estimated visits (log scale)" : "Estimated visits",
        "Share admitted or transferred",
      );
      const plotted = entries.filter(([, r]) => valid(r));
      const points = plotted.map(([p, r]) => [
        p,
        r,
        x(r[1]),
        y(percent(r[3], r[1])),
      ]);
      const selected = entries.find(([p]) => p === s.inspect);
      const textBox = [];
      for (const [p, r, cx, cy] of points) {
        const active = p === s.inspect;
        const tip = `${D.products[p]} · ${num(r[1])} estimated visits · ${pct(percent(r[3], r[1]))} admitted or transferred`;
        marks += `<circle cx="${cx}" cy="${cy}" r="${active ? 7 : 5}" fill="${color(p)}" ${active ? 'stroke="var(--foreground)" stroke-width="1.5"' : ""} class="cursor-interaction" ${tooltip(tip)} data-mark="inspect:${p}"/>`;
      }
      for (const [p, , cx, cy] of points.filter(([p]) => scatterLabels.has(D.codes[p])).sort(
        (a, b) =>
          (b[0] === s.inspect) - (a[0] === s.inspect) || b[1][1] - a[1][1],
      )) {
        const name = scatterLabels.get(D.codes[p]);
        const width = 8 * name.length;
        const start = cx + width + 9 <= w - right ? cx + 9 : cx - 9 - width;
        if (start < left || start + width > w - right) continue;
        const positions = [-9, 17, -23, 31, -37, 45]
          .map(offset => cy + offset)
          .filter(yy =>
            yy >= 37 && yy <= bottom - 5 &&
            !textBox.some(
              ([tx, ty, tw]) =>
                Math.abs(yy - ty) < 14 && start < tx + tw && start + width > tx,
            ),
          );
        // In a dense selection, keep the label even if every available position crosses a dot.
        const yy = positions.find(yy =>
            !points.some(
              ([q, , xx, y0]) =>
                q !== p &&
                xx >= start - 5 &&
                xx <= start + width + 5 &&
                y0 >= yy - 12 &&
                y0 <= yy + 2,
            ),
          ) ?? positions[0];
        if (yy === undefined) continue;
        textBox.push([start, yy, width]);
        marks += label(start, yy, name, "start", "text-small flow-label scatter-label", `data-mark="label:${p}"`);
      }
      const withheld = entries.length - plotted.length;
      const detail = selected
        ? valid(selected[1])
          ? `${D.products[selected[0]]} · ${num(selected[1][1])} estimated visits · ${pct(percent(selected[1][3], selected[1][1]))} admitted or transferred`
          : `${D.products[selected[0]]} · Outcome share unavailable for this group`
        : "Choose a visible product to inspect its outcome.";
      return {
        plot: svg(
          w,
          h,
          `Scatterplot for ${years[s.frame]}, ${D.ages[s.age]}. ${plotted.length} products shown. The data table lists the plotted estimates.`,
          marks,
        ),
        legend: withheld
          ? `<p class="text-small text-muted">${withheld} of ${entries.length} selected products unavailable. Visit and outcome counts must both meet the display minimums.</p>`
          : "",
        detail,
        table: () =>
          table(
            [
              "Product",
              "Est. visits",
              "Admitted or transferred",
              "Sample cases",
            ],
            entries.map(([p, r]) => [
              D.products[p],
              show(r, num),
              valid(r) ? pct(percent(r[3], r[1])) : "Unavailable",
              adequate(r) ? num(r[0]) : "Unavailable",
            ]),
            `Treatment outcomes, ${years[s.frame]}, ${D.ages[s.age]}`,
          ),
      };
    },
  });

  charts.push({
    id: "trend",
    title: "Twenty years of change",
    note: "Annual estimates by product. Gaps indicate unavailable estimates.",
    frames: yearOptions,
    frameLabel: "Inspect through year",
    defaults: { age: 0, metric: "count" },
    filters: [filters.age(), filters.metric()],
    draw(w, s) {
      const h = 320,
        bottom = h - 45,
        left = 49,
        right = 23;
      const x = scaleLinear([0, years.length - 1], [left, w - right]);
      const val = (r, i) =>
        s.metric === "count" ? r[1] : percent(r[1], D.totals[i][s.age]);
      const max = s.metric === "count" ? countMax : shareMax;
      const formatter = s.metric === "count" ? num : pct;
      const y = scaleLinear([0, max], [bottom, 48]);
      const yt = Array.from({ length: 5 }, (_, i) => (i * max) / 4).map((v) => [
        v,
        s.metric === "count" ? compact.format(v) : v + "%",
      ]);
      const xt = (w < 480 ? [0, 8, 14, 19] : [0, 4, 8, 12, 16, 19]).map((i) => [
        i,
        years[i],
      ]);
      let marks = axis(
        w,
        h,
        xt,
        yt,
        x,
        y,
        left,
        bottom,
        "Treatment year",
        s.metric === "count" ? "Estimated ED visits" : "Share of ED visits",
      );
      marks +=
        line(x(13), 48, x(13), bottom, "gridline", 'stroke-dasharray="3 3"') +
        label(
          x(13) - 4,
          30,
          "2019: coding change",
          "end",
          "axis-label text-small",
        );
      marks +=
        line(
          x(s.frame),
          48,
          x(s.frame),
          bottom,
          "",
          'stroke="var(--foreground)" opacity=".5"',
        ) +
        label(
          x(s.frame),
          43,
          years[s.frame],
          s.frame > 16 ? "end" : "start",
          "text-small",
        );
      const point = (r, i) => x(i) + "," + y(val(r, i));
      for (const p of s.products) {
        let d = "";
        const rows = D.series.map((year) => year[s.age][p]);
        for (let i = 0; i < rows.length; i++) {
          if (adequate(rows[i]))
            d += (i && adequate(rows[i - 1]) ? "L" : "M") + point(rows[i], i);
        }
        const id = `neiss-trend-clip-${p}`;
        const stroke = `fill="none" stroke="${color(p)}" stroke-width="2.25" stroke-dasharray="${dash(p)}"`;
        marks += `<defs><clipPath id="${id}"><rect x="0" y="0" width="${x(s.frame) + 1}" height="${h}"/></clipPath></defs><path d="${d}" ${stroke} opacity=".23"/><path d="${d}" ${stroke} clip-path="url(#${id})"/>`;
        rows.forEach((r, i) => {
          if (adequate(r))
            marks += `<circle cx="${x(i)}" cy="${y(val(r, i))}" r="${i === s.frame ? 4.5 : 2.5}" fill="${color(p)}" opacity="${i > s.frame ? 0.39 : 1}" class="cursor-interaction" data-mark="frame:${i}" ${tooltip(`${D.products[p]} · ${years[i]} · ${formatter(val(r, i))}${s.metric === "count" ? " estimated visits" : ""}`)}/>`;
        });
      }
      const current = s.products.map((p) => [p, D.series[s.frame][s.age][p]]);
      const leader = current
        .filter(([, r]) => adequate(r))
        .sort((a, b) => b[1][1] - a[1][1])[0];
      const detail = leader
        ? `${years[s.frame]} · ${D.ages[s.age]} · ${D.products[leader[0]]} leads selected products with ${formatter(val(leader[1], s.frame))}${s.metric === "count" ? " estimated visits" : " of visits"}`
        : `${years[s.frame]} · No available estimates for the selected products.`;
      const legend =
        s.products.length > 15
          ? '<p class="text-small">Select a point to inspect its year, or open the data table for product values.</p>'
          : `<div class="viz-row text-small">${s.products
              .map(
                (p) =>
                  `<span class="series-label" ${tooltip(D.products[p])}><svg width="28" height="11" aria-hidden="true"><line x1="1" x2="26" y1="6" y2="6" stroke="${color(p)}" stroke-width="2.5" stroke-dasharray="${dash(p)}"/></svg> ${esc(shortProduct(p, 25))}</span>`,
              )
              .join("")}</div>`;
      return {
        plot: svg(
          w,
          h,
          `Twenty-year line chart, ${D.ages[s.age]}. Selected year ${years[s.frame]}. An exact values table is provided.`,
          marks,
        ),
        detail,
        legend: (s.age === 7
          ? `<p class="text-small">All 75+ visits: ${(D.totals[0][s.age] / 1e6).toFixed(1)}M in ${years[0]} → ${(D.totals.at(-1)[s.age] / 1e6).toFixed(1)}M in ${years.at(-1)}.</p>`
          : "") + legend,
        table: () =>
          s.products.length <= 15
            ? table(
                ["Year", ...s.products.map((p) => D.products[p])],
                years.map((year, i) => [
                  year,
                  ...s.products.map((p) =>
                    show(D.series[i][s.age][p], () =>
                      formatter(val(D.series[i][s.age][p], i)),
                    ),
                  ),
                ]),
                "Annual estimates for selected products",
              )
            : table(
                ["Product", String(years[s.frame])],
                current.map(([p, r]) => [
                  D.products[p],
                  show(r, () => formatter(val(r, s.frame))),
                ]),
                "Annual estimates at the selected year",
              ),
      };
    },
  });

  // Life cycle: one line per product across the age groups (straight segments), as a share of each
  // age group's visits or as estimated visits. In story mode (`s.trace`) a single labelled dot walks
  // the line from the youngest age group to the oldest.
  charts.unshift({
    id: "life",
    title: "The life cycle of a product",
    note: "Each line follows a product from the youngest age group to the oldest. Its height is the product’s share of all emergency department visits for people that age, or its estimated visits.",
    frames: yearOptions,
    frameLabel: "Year",
    defaults: { metric: "share", inspect: defaults[0], trace: null },
    filters: [filters.metric(), select("inspect", "Highlight product", [])],
    draw(w, s) {
      const ages = D.ages.slice(1);
      const h = 380,
        top = 30,
        bottom = h - 44,
        left = 54,
        right = w < 560 ? 96 : 200,
        right0 = right;
      const x = (i) => left + (i * (w - left - right)) / (ages.length - 1);
      const val = (y, a, p) => {
        const r = D.series[y][a][p];
        return adequate(r)
          ? s.metric === "share"
            ? percent(r[1], D.totals[y][a])
            : r[1]
          : null;
      };
      const fmt = (v) =>
        s.metric === "share" ? (s.trace ? `${v.toFixed(2)}%` : pct(v)) : num(v);
      const shown = s.trace ? [s.trace.p] : s.products;
      // Scale to the products on screen over every year, so playback never rescales mid-run.
      let peak = 0;
      for (let y = 0; y < D.series.length; y++)
        for (let a = 1; a < D.ages.length; a++)
          for (const p of shown) peak = Math.max(peak, val(y, a, p) ?? 0);
      const y = scaleLinear([0, peak || 1], [bottom, top]).nice(4);
      const points = (p) =>
        ages
          .map((age, i) => ({ i, age, v: val(s.frame, i + 1, p) }))
          .filter((d) => d.v !== null)
          .map((d) => ({ ...d, x: x(d.i), y: y(d.v) }));
      let marks =
        label(
          left,
          14,
          s.metric === "share"
            ? "Share of age-group visits"
            : "Estimated visits",
          "start",
          "axis-label text-small",
        ) +
        label(
          (left + w - right) / 2,
          h - 4,
          "Age group (years) →",
          "middle",
          "axis-label text-small",
        );
      for (const t of y.ticks(4))
        marks +=
          line(left, y(t), w - right + 8, y(t)) +
          label(
            left - 8,
            y(t) + 4,
            s.metric === "share" ? `${t}%` : compact.format(t),
            "end",
            "text-small",
          );
      ages.forEach((age, i) => {
        marks += label(x(i), bottom + 20, age, "middle", "text-small");
      });
      const path = (pts) =>
        pts
          .map((d, k) => `${k ? "L" : "M"}${d.x.toFixed(1)},${d.y.toFixed(1)}`)
          .join("");
      let detail = "",
        animate;
      if (s.trace) {
        const p = s.trace.p,
          pts = points(p),
          name = shortProduct(p, 26);
        const exact = (d) => `${D.products[p]} · ${fmt(d.v)} at ${d.age}`;
        // In the right half of the chart the peeked title opens leftward so it stays on screen.
        const side = (d) =>
          d.x > (left + w - right) / 2 ? 'x="-14" text-anchor="end"' : 'x="14"';
        const tip = (d) =>
          `${D.products[p]} · ages ${d.age} · ${years[s.frame]} · ${fmt(d.v)}`;
        marks += `<path class="trace-path" d="${path(pts)}" fill="none" stroke="${color(p)}" stroke-width="3" stroke-linejoin="round"/>`;
        pts.forEach((d, k) => {
          marks += `<circle class="trace-dot" cx="${d.x}" cy="${d.y}" r="4" fill="${color(p)}" opacity="${k ? 0 : 1}" ${tooltip(tip(d))}/>`;
        });
        // The walking dot carries only the short name; hovering it peeks the full title and exact value.
        marks +=
          `<g class="traveler peek" transform="translate(${pts[0].x},${pts[0].y})"><circle r="8" fill="${color(p)}" stroke="var(--paper)" stroke-width="3"/>` +
          `<text class="traveler-label peek-short" x="14" y="-12">${esc(name)}</text>` +
          `<text class="traveler-label peek-full" ${side(pts[0])} y="-12">${esc(exact(pts[0]))}</text></g>`;
        detail = `${D.products[p]} · ${years[s.frame]}`;
        animate = (root, reduce) => {
          const pathEl = root.querySelector(".trace-path"),
            traveler = d3select(root.querySelector(".traveler"));
          const dots = root.querySelectorAll(".trace-dot"),
            full = root.querySelector(".traveler .peek-full");
          const lens = pts.map((d, k) =>
            k ? Math.hypot(d.x - pts[k - 1].x, d.y - pts[k - 1].y) : 0,
          );
          const total = lens.reduce((a, b) => a + b, 0),
            at = (k) => lens.slice(0, k + 1).reduce((a, b) => a + b, 0);
          pathEl.setAttribute("stroke-dasharray", `${total} ${total}`);
          const land = (k) => {
            dots[k].setAttribute("opacity", 1);
            full.textContent = exact(pts[k]);
            const right = pts[k].x > (left + w - right0) / 2;
            full.setAttribute("x", right ? -14 : 14);
            if (right) full.setAttribute("text-anchor", "end");
            else full.removeAttribute("text-anchor");
          };
          if (!s.trace.play) {
            pathEl.setAttribute("stroke-dashoffset", total);
            return;
          }
          if (reduce) {
            pathEl.setAttribute("stroke-dashoffset", 0);
            pts.forEach((_, k) => land(k));
            traveler.attr(
              "transform",
              `translate(${pts.at(-1).x},${pts.at(-1).y})`,
            );
            return;
          }
          pathEl.setAttribute("stroke-dashoffset", total);
          let t = traveler.transition("trace").duration(0);
          let line = d3select(pathEl).transition("trace").duration(0);
          pts.slice(1).forEach((d, j) => {
            const k = j + 1;
            // Each age group is one leg: the dot glides there on a straight line while the line draws behind it.
            t = t
              .transition("trace")
              .delay(k === 1 ? 250 : 120)
              .duration(560)
              .ease(easeCubicInOut)
              .attr("transform", `translate(${d.x},${d.y})`)
              .on("end", () => land(k));
            line = line
              .transition("trace")
              .delay(k === 1 ? 250 : 120)
              .duration(560)
              .ease(easeCubicInOut)
              .attr("stroke-dashoffset", total - at(k));
          });
        };
      } else {
        const ends = [];
        for (const p of s.products) {
          const pts = points(p);
          if (!pts.length) continue;
          const on = s.products.includes(s.inspect) ? p === s.inspect : true;
          const op = on ? 1 : 0.28;
          // Unavailable ages break the line rather than being bridged.
          const runs = [];
          for (const d of pts) {
            const last = runs.at(-1);
            if (last && d.i === last.at(-1).i + 1) last.push(d);
            else runs.push([d]);
          }
          for (const run of runs)
            marks += `<path d="${path(run)}" fill="none" stroke="${color(p)}" stroke-width="${p === s.inspect ? 3.5 : 2}" opacity="${op}" class="cursor-interaction" data-mark="inspect:${p}" ${tooltip(D.products[p])}/>`;
          for (const d of pts)
            marks += `<circle cx="${d.x}" cy="${d.y}" r="${p === s.inspect ? 4.5 : 3}" fill="${color(p)}" opacity="${op}" class="cursor-interaction" data-mark="inspect:${p}" ${tooltip(`${D.products[p]} · ages ${d.age} · ${years[s.frame]} · ${fmt(d.v)}`)}/>`;
          ends.push({
            p,
            x: pts.at(-1).x,
            y: pts.at(-1).y,
            y0: pts.at(-1).y,
            op,
            last: pts.at(-1),
          });
        }
        // Labels sit in one column right of 75+, at each line's last height, nudged apart and kept
        // inside the plot. Past 12 lines only the highlighted product is labelled.
        const labelled = (
          ends.length > 12 ? ends.filter((e) => e.p === s.inspect) : ends
        ).sort((a, b) => a.y - b.y);
        const gap = 14,
          labelX = x(ages.length - 1) + 14;
        for (let k = 1; k < labelled.length; k++)
          labelled[k].y = Math.max(labelled[k].y, labelled[k - 1].y + gap);
        for (let k = labelled.length - 1; k >= 0; k--)
          labelled[k].y = Math.min(
            labelled[k].y,
            (labelled[k + 1]?.y ?? bottom + gap) - gap,
          );
        for (const e of labelled) {
          if (e.x < labelX - 14 || Math.abs(e.y - e.y0) > 2)
            marks += line(
              e.x + 5,
              e.y0,
              labelX - 4,
              e.y,
              "leader",
              `opacity="${e.op * 0.5}"`,
            );
          // Short name by default; hovering it peeks the full NEISS title and the exact last value.
          marks +=
            `<g class="peek" opacity="${e.op}">` +
            label(
              labelX,
              e.y + 4,
              shortProduct(e.p, w < 560 ? 12 : 24),
              "start",
              "text-small peek-short",
            ) +
            label(
              w,
              e.y + 4,
              `${D.products[e.p]} · ${fmt(e.last.v)} at ${e.last.age}`,
              "end",
              "text-small peek-full",
            ) +
            "</g>";
        }
        const p = s.products.includes(s.inspect) ? s.inspect : s.products[0];
        const pts = points(p),
          best = pts.reduce((m, d) => (d.v > m.v ? d : m), pts[0] ?? { v: 0 });
        detail = pts.length
          ? `${D.products[p]} · ${years[s.frame]} · peaks at ${best.age} with ${fmt(best.v)}${s.metric === "share" ? " of age-group visits" : " estimated visits"}`
          : `${D.products[p]} · no available estimates in ${years[s.frame]}`;
      }
      const rows = shown.map((p) => [
        D.products[p],
        ...ages.map((_, i) => {
          const v = val(s.frame, i + 1, p);
          return v === null ? "Unavailable" : fmt(v);
        }),
      ]);
      return {
        plot: svg(
          w,
          h,
          `Life cycle chart, ${years[s.frame]}: ${detail}`,
          marks,
        ),
        legend: "",
        detail,
        animate,
        table: () =>
          table(
            ["Product", ...ages],
            rows,
            `Life cycle by age, ${years[s.frame]}`,
          ),
      };
    },
  });
  return {
    charts,
    codes: D.codes,
    products: D.products,
    shortName: shortProduct,
    defaults,
    all,
    taxonomy,
    groupNames,
    codeLabel,
  };
}
