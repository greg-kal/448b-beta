import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import encoded from "../src/catalog.js";
import encodedFlowPeriods from "../src/flow-periods.js";

const {totals, series, codes, ages, body, diagnosis} =
  JSON.parse(gunzipSync(Buffer.from(encoded, "base64")));
const paths = JSON.parse(gunzipSync(Buffer.from(encodedFlowPeriods, "base64")));
const first = 2006;
const last = first + totals.length - 1;
const ages75 = ages.indexOf("75+");
const eligible = (cases, weight) => cases >= 20 && weight >= 1200;
const visits = (year, age) => totals[year - first][age];
const rows = (year, age) => series[year - first][age].filter(([, cases, weight]) => eligible(cases, weight));
const product = (year, age, code) => {
  const row = rows(year, age).find(([index]) => codes[index] === code);
  assert(row, `Missing publishable estimate for ${year}, ${ages[age]}, product ${code}`);
  return row;
};
const sum = (rows, column) => rows.reduce((total, row) => total + (row[column] ?? 0), 0);
const n = value => Math.round(value).toLocaleString("en-US");
const pct = (part, whole) => `${(100 * part / whole).toFixed(1)}%`;
const millions = value => `${(value / 1e6).toFixed(1)}M`;

console.log(`Catalog ${first}–${last}. Display minimums: 20 cases and 1,200 weighted visits.`);
for (const age of [ages75, 6, 1, 2, 3, 4]) {
  const from = visits(first, age);
  const to = visits(last, age);
  const change = age >= 6 ? `${(to / from).toFixed(1)}×` : `${Math.round(100 * (to / from - 1))}%`;
  console.log(`${ages[age]} visits: ${n(from)} → ${n(to)} (${change})`);
}
console.log(`75+ chart caption: ${millions(visits(first, ages75))} → ${millions(visits(last, ages75))}`);
console.log(`75+ share of all visits: ${pct(visits(first, ages75), visits(first, 0))} → ${pct(visits(last, ages75), visits(last, 0))}`);
const floor = product(last, ages75, 1807);
console.log(`Floors, 75+: ${[first, 2019, last].map(y => `${y} ${n(product(y, ages75, 1807)[2])}`).join(" → ")}; ${pct(floor[2], visits(last, ages75))} of 75+ visits in ${last}`);
console.log(`All-age visits: ${[2023, 2024, last].map(y => `${y} ${n(visits(y, 0))} (${millions(visits(y, 0))})`).join(" → ")}`);

const outcomes = list => list.filter(([, , , cases, weight]) => eligible(cases, weight));
console.log(`Admitted or transferred, ${last}: ${[ages75, 6, 2].map(age => {
  const list = rows(last, age);
  return `${ages[age]} ${pct(sum(outcomes(list), 4), sum(list, 2))}`;
}).join("; ")}; floors at 75+ ${pct(sum(outcomes([floor]), 4), floor[2])}`);
const rank = outcomes(rows(last, 0)).filter(row => row[2] >= 20_000).sort((a, b) => b[4] / b[2] - a[4] / a[2]);
const examples = [[649, "Toilets"], [670, "Recliners"], [1807, "Floors"], [464, "Knives"], [1205, "Basketball"]];
console.log(`All-age outcomes, ${last} (rank among products with at least 20,000 visits):`);
for (const [code, name] of examples) {
  const row = product(last, 0, code);
  assert(eligible(row[3], row[4]));
  console.log(`  ${name} ${pct(row[4], row[2])} (#${rank.indexOf(row) + 1})`);
}

const routes = paths.at(-1)[ages75].filter(([p, , , cases, weight]) =>
  codes[p] === 1807 && eligible(cases, weight)).sort((a, b) => b[4] - a[4]);
for (const [, region, injury, , weight] of routes.slice(0, 2)) {
  console.log(`Floors, 75+, ${last - 1}–${last}: ${body[region]} → ${diagnosis[injury]}, ${n(weight)} visits`);
}

// Catalog totals have no population or raw row counts. The Census inputs sum the July 1
// resident population ages 75+ in US-EST00INT-01 (2006) and NC-EST2025-AGESEX (2025).
const census2006 = 17_961_080;
const census2025 = 27_928_937;
console.log(`Census, 75+: ${n(census2006)} → ${n(census2025)} (${(census2025 / census2006).toFixed(1)}×)`);
console.log("CPSC methodology: about 100 EDs; 2019 coding change added a third product field and expanded narratives from 142 to 400 characters.");
const annualFile = process.argv[2];
if (annualFile) {
  const [header, ...records] = readFileSync(annualFile, "utf8").trimEnd().split(/\r?\n/);
  assert(header.includes('"CPSC_Case_Number"') && header.endsWith('"Weight"'), "Expected the CPSC annual TSV");
  console.log(`CPSC ${last} annual file: ${n(records.length)} rows; sample record matches the displayed row.`);
  const row = records[0].split("\t");
  assert.deepEqual([row[1], row[2], row[3], row[7], row[8], row[13], row[16], row[17], ...row.slice(-3)],
    ["01/01/2025", "47", "2", "36", "59", "1", "4076", "1807", "M", "200", "46.4246"]);
}
