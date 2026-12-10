# NEISS Injury Explorer

Open `index.html` directly in a current browser. The compiled script, D3, and compressed NEISS aggregates are included, so opening the page does not require a local server or internet access.

To edit the project, use Node.js 22 or later with npm:

```sh
npm ci
npm run build
```

Refresh `index.html` after rebuilding. `npm run watch` rebuilds the browser bundle as JavaScript sources change. HTML and CSS changes only require a refresh.

- `index.html` and `styles.css` define the browser page and its light and dark palettes.
- `src/main.js` defines Lenis smooth scrolling, item presets, the shared picker, chart controls, and tooltips.
- `src/charts.js` contains the three chart renderers and product taxonomy.
- `src/catalog.js` contains the compressed aggregates carried over from the 2006–2025 visualization.
- `src/flow-periods.js` contains overlapping two-year injury route estimates from the same annual files. Regenerate with `python3 scripts/build-flow-periods.py <directory-with-cleaned-neissYYYY.csv>`.
- `fonts/` holds the self-hosted Manrope and Newsreader files.
- `npm run check` draws every chart from the real data and fails if scatter dots land off-canvas.
- `assets/app.js` is the generated browser bundle. Keep the assets directory next to `index.html`.
