// HPSA Shortage Explorer - basic D3 version
// Reads data/county_discipline.csv and data/designations.csv made by prepare_data.py

const DISC = { mh: "Mental Health", pc: "Primary Care", dn: "Dental Health" };
let counties = [], designations = [], geo = null;
let selected = null;
let brushBox = null;   // {x0, x1, y0, y1} in data units, from the scatterplot brush
let home = null;       // county row picked as "home"
let zoomK = 1;         // current map zoom, used to keep the home dot the same size
let lastState = "";    // so we only zoom when the state dropdown changes
let projection, path;  // the map projection, shared with zoomTo()


// tooltip div
const tooltip = d3.select("body").append("div").attr("id", "tooltip");

// load the three files
Promise.all([
  d3.csv("../data/county_discipline.csv"),
  d3.csv("../data/designations.csv"),
  d3.json("../data/geojson-counties-fips.json"),
  d3.text("../data/DATA_SOURCE.txt").catch(() => "")
]).then(([c, d, g, src]) => {
  counties = c;
  designations = d;
  geo = g;
  if (src.startsWith("MOCK")) d3.select("#note").text("Test data - not the real HRSA numbers yet");
  // a few poverty values in the raw file are not real percents (over 100), treat them as missing
  counties.forEach(r => { if (r.poverty !== "" && +r.poverty > 100) r.poverty = ""; });
  // fill the state dropdown
  const states = [...new Set(counties.map(r => r.state))].sort();
  d3.select("#state").selectAll("option.s").data(states).enter()
    .append("option").attr("class", "s").attr("value", s => s).text(s => s);
  // home county autocomplete list
  d3.select("#countyList").selectAll("option").data(counties.filter(r => r.lat !== "")).enter()
    .append("option").attr("value", r => r.county_name);
  // draw the map once, then color it in update()
  projection = d3.geoAlbersUsa().scale(1300).translate([487, 305]);
  path = d3.geoPath(projection);
  const zg = d3.select("#map").append("g").attr("id", "zoomg");   // a group we can zoom
  zg.selectAll("path").data(geo.features).enter()
    .append("path").attr("class", "county").attr("d", path)
    .on("mousemove", showTooltip)
    .on("mouseout", () => tooltip.style("display", "none"))
    .on("click", (e, f) => { selected = f.id; update(); });
  zg.append("circle").attr("id", "homeDot").attr("display", "none");
  // filters
  d3.selectAll("#disc, #state, #area, #measure").on("change", update);
  d3.select("#min").on("input", function () { d3.select("#minVal").text(this.value); update(); });
  d3.select("#dist").on("input", function () {
    let txt = +this.value === 0 ? "any distance" : this.value + " miles";
    if (!home && +this.value > 0) txt += " (pick a home county first)";
    d3.select("#distVal").text(txt);
    update();
  });
  d3.select("#home").on("change", function () {
    home = counties.find(r => r.county_name === this.value && r.lat !== "") || null;
    update();
  });
  d3.select("#useSelected").on("click", () => {
    const r = counties.find(c => c.fips === selected && c.lat !== "");
    if (!r) return;
    home = r;
    d3.select("#home").property("value", r.county_name);
    update();
  });
    d3.select("#clearBrush").on("click", () => { brushBox = null; update(); });
    d3.select("#reset").on("click", resetAll);
  update();
});

// rough distance in miles between a county and home:
// 1 degree of latitude is about 69 miles, and a degree of longitude
// gets shorter further north, so it is scaled by cos(latitude)
function distFromHome(r) {
  if (!home || r.lat === "") return null;
  const dy = (+r.lat - +home.lat) * 69;
  const dx = (+r.lon - +home.lon) * 69 * Math.cos(+home.lat * Math.PI / 180);
  return Math.sqrt(dx * dx + dy * dy);
}

// value the map and bar chart are showing (score or years designated)
function value(r, disc) {
  const m = d3.select("#measure").property("value");
  return m === "years" ? +r["years_designated_" + disc] : +r["score_" + disc];
}
// put every control back to its starting value
function resetAll() {
  d3.select("#disc").property("value", "mh");
  d3.select("#state").property("value", "");
  d3.select("#area").property("value", "both");
  d3.select("#measure").property("value", "score");
  d3.select("#min").property("value", 0); d3.select("#minVal").text(0);
  d3.select("#dist").property("value", 0); d3.select("#distVal").text("any distance");
  d3.select("#home").property("value", "");
  home = null; selected = null; brushBox = null;
  update();
}

// apply the filters and return the counties to show
function filtered() {
  const disc = d3.select("#disc").property("value");
  const state = d3.select("#state").property("value");
  const area = d3.select("#area").property("value");
  const min = +d3.select("#min").property("value");
  const maxDist = +d3.select("#dist").property("value");
  return counties.filter(r => {
    const score = +r["score_" + disc];
    if (!(score > 0)) return false;
    if (state && r.state !== state) return false;
    if (area === "rural" && r.rural !== "True") return false;
    if (area === "urban" && r.rural === "True") return false;
    if (score < min) return false;
    if (home && maxDist > 0) {
      const dist = distFromHome(r);
      if (dist === null || dist > maxDist) return false;
    }
    return true;
  });
}

// keep only the counties inside the scatterplot brush box
function inBrush(r, disc) {
  if (!brushBox) return true;
  if (r.poverty === "") return false;
  const s = +r["score_" + disc], p = +r.poverty;
  return s >= brushBox.x0 && s <= brushBox.x1 && p >= brushBox.y0 && p <= brushBox.y1;
}

function update() {
  const disc = d3.select("#disc").property("value");
  const measure = d3.select("#measure").property("value");
  const rows = filtered();                           // used by the scatterplot
  const shown = rows.filter(r => inBrush(r, disc));  // used by everything else
  const byFips = new Map(shown.map(r => [r.fips, r]));

  // red scale for severity, blue scale for time, so red always means "how bad"
  const vals = shown.map(r => value(r, disc)).filter(v => !isNaN(v));
  const scheme = measure === "years" ? d3.interpolateBlues : d3.interpolateYlOrRd;
  const lo = d3.min(vals) || 0, hi = d3.max(vals) || 26;
  const color = d3.scaleSequential(scheme).domain([lo, hi === lo ? lo + 1 : hi]);

  // summary
  d3.select("#nCounties").text(shown.length);
  d3.select("#nFte").text(Math.round(d3.sum(shown, r => +r["fte_" + disc])));
  d3.select("#avg").text(shown.length ? d3.mean(shown, r => +r["score_" + disc]).toFixed(1) : "-");
  d3.select("#brushNote").text(brushBox ? "Filtered by the box on the scatterplot." : "");

  // map colors
  d3.selectAll(".county")
    .attr("fill", f => byFips.has(f.id) ? color(value(byFips.get(f.id), disc)) : "#eee")
    .classed("selected", f => f.id === selected);
  d3.selectAll(".county.selected").raise();   // so its black outline is not hidden by neighbors
  d3.select("#homeDot").raise();

  // zoom again only when the state, home county, or distance changes
  const state = d3.select("#state").property("value");
  const maxDist = +d3.select("#dist").property("value");
  const zoomKey = state + "|" + (home && maxDist > 0 ? home.fips + "|" + maxDist : "");
  if (zoomKey !== lastState) { zoomTo(state); lastState = zoomKey; }
  drawHome();

  drawBars(shown, disc, measure);
  drawScatter(rows, disc);
  drawDetails(disc);
  drawLegend(color, measure);
}

// zoom the map to the counties near home, or the chosen state, or back out to the whole country
function zoomTo(state) {
  let k = 1, tx = 0, ty = 0;   // scale 1 and no move = the whole country
  const maxDist = +d3.select("#dist").property("value");
  let feats = [];
  if (home && maxDist > 0) {
    // every county within the distance (and in the chosen state, if there is one)
    const near = counties.filter(r => {
      const d = distFromHome(r);
      return d !== null && d <= maxDist && (!state || r.state === state);
    });
    const ids = new Set(near.map(r => r.fips));
    feats = geo.features.filter(f => ids.has(f.id));
  } else if (state) {
    const prefixes = new Set(counties.filter(r => r.state === state).map(r => r.fips.slice(0, 2)));
    feats = geo.features.filter(f => prefixes.has(f.id.slice(0, 2)));
  }
  const b = path.bounds({ type: "FeatureCollection", features: feats });   // [[left, top], [right, bottom]]
  // territories like PR are not drawn by AlbersUsa, so their bounds are not usable
  if (feats.length && isFinite(b[0][0])) {
    const w = b[1][0] - b[0][0], h = b[1][1] - b[0][1];
    k = Math.min(8, 0.9 / Math.max(w / 975, h / 610));   // how much to scale so the area fills the map
    tx = 487 - k * (b[0][0] + w / 2);                     // then move the area's center to the map's center
    ty = 305 - k * (b[0][1] + h / 2);
  }
  zoomK = k;
  d3.select("#zoomg").transition().duration(750).attr("transform", `translate(${tx},${ty}) scale(${k})`);
  d3.select("#homeDot").transition().duration(750).attr("r", 6 / zoomK).attr("stroke-width", 2 / zoomK);
}

function drawHome() {
  const dot = d3.select("#homeDot");
  const p = home ? projection([+home.lon, +home.lat]) : null;
  if (!p) { dot.attr("display", "none"); return; }
  dot.attr("display", null).attr("cx", p[0]).attr("cy", p[1])
    .attr("r", 6 / zoomK).attr("stroke-width", 2 / zoomK);
}

function drawLegend(color, measure) {
  const svg = d3.select("#map");
  svg.selectAll(".legend").remove();
  const g = svg.append("g").attr("class", "legend").attr("transform", "translate(600, 580)");
  const [lo, hi] = color.domain();
  d3.range(0, 200, 4).forEach(i => {
    g.append("rect").attr("x", i).attr("width", 4).attr("height", 10).attr("fill", color(lo + (hi - lo) * i / 200));
  });
  g.append("text").attr("y", 22).attr("font-size", 11).text(Math.round(lo));
  g.append("text").attr("x", 200).attr("y", 22).attr("font-size", 11).attr("text-anchor", "end").text(Math.round(hi));
  if (home) {
    g.append("circle").attr("cx", -90).attr("cy", 5).attr("r", 5).attr("class", "homeKey");
    g.append("text").attr("x", -80).attr("y", 9).attr("font-size", 11).text("home");
  }
}

function showTooltip(event, f) {
  const disc = d3.select("#disc").property("value");
  const r = counties.find(c => c.fips === f.id);
  if (!r) return;
  const score = +r["score_" + disc];
  const dist = distFromHome(r);
  tooltip.style("display", "block")
    .style("left", (event.pageX + 12) + "px").style("top", (event.pageY + 12) + "px")
    .html(`<b>${r.county_name}</b><br>${DISC[disc]} score: ${score || "none"}` +
      `<br>FTE needed: ${r["fte_" + disc] || 0}` +
      `<br>Years designated: ${r["years_designated_" + disc] || "-"}` +
      `<br>Poverty: ${r.poverty === "" ? "-" : (+r.poverty).toFixed(1) + "%"}` +
      (dist !== null ? `<br>${Math.round(dist)} miles from home` : ""));
}

function drawBars(rows, disc, measure) {
  const svg = d3.select("#bars");
  svg.selectAll("*").remove();
  d3.select("#barTitle").text(measure === "years" ? "Top 10 counties by years designated" : "Top 10 counties by score");
  const top = rows.slice()
    .sort((a, b) => value(b, disc) - value(a, disc) || b["fte_" + disc] - a["fte_" + disc])
    .slice(0, 10);
  const maxX = measure === "years" ? (d3.max(top, r => value(r, disc)) || 1) : 26;
  const x = d3.scaleLinear().domain([0, maxX]).range([0, 230]);
  const y = d3.scaleBand().domain(top.map(r => r.fips)).range([10, 290]).padding(0.2);
  const g = svg.selectAll("g").data(top).enter().append("g")
    .attr("transform", r => `translate(165, ${y(r.fips)})`)
    .style("cursor", "pointer")
    .on("click", (e, r) => { selected = r.fips; update(); });
  g.append("rect").attr("width", r => x(value(r, disc))).attr("height", y.bandwidth())
    .attr("fill", r => r.fips === selected ? "#1f77b4" : (measure === "years" ? "#4a7fb5" : "#d62728"));
  g.append("text").attr("x", -5).attr("y", y.bandwidth() / 2 + 4).attr("text-anchor", "end").attr("font-size", 11)
    .text(r => r.county_name.length > 26 ? r.county_name.slice(0, 25) + "…" : r.county_name);
  g.append("text").attr("x", r => x(value(r, disc)) + 4).attr("y", y.bandwidth() / 2 + 4).attr("font-size", 11)
    .text(r => measure === "years" ? value(r, disc).toFixed(1) + " yrs" : value(r, disc));
  if (!top.length) svg.append("text").attr("x", 20).attr("y", 40).attr("font-size", 12).text("No counties match the filters.");
}

function drawScatter(rows, disc) {
  const svg = d3.select("#scatter");
  svg.selectAll("*").remove();
  const x = d3.scaleLinear().domain([0, 26]).range([40, 440]);
  const y = d3.scaleLinear().domain([0, 100]).range([270, 10]);
  svg.append("g").attr("transform", "translate(0,270)").call(d3.axisBottom(x));
  svg.append("g").attr("transform", "translate(40,0)").call(d3.axisLeft(y));
  svg.append("text").attr("x", 240).attr("y", 310).attr("text-anchor", "middle").attr("font-size", 11).text("HPSA score");
  svg.append("text").attr("transform", "rotate(-90)").attr("x", -140).attr("y", 12).attr("text-anchor", "middle").attr("font-size", 11).text("% below poverty");

  // brush goes under the points so points can still be clicked
  const brush = d3.brush().extent([[40, 10], [440, 270]]).on("end", event => {
    if (!event.sourceEvent) return;   // ignore the brush.move we call below
    if (!event.selection) { brushBox = null; }
    else {
      const [[px0, py0], [px1, py1]] = event.selection;
      brushBox = { x0: x.invert(px0), x1: x.invert(px1), y0: y.invert(py1), y1: y.invert(py0) };
    }
    update();
  });
  const bg = svg.append("g").attr("class", "brush").call(brush);
  if (brushBox) bg.call(brush.move, [[x(brushBox.x0), y(brushBox.y1)], [x(brushBox.x1), y(brushBox.y0)]]);

  svg.selectAll("circle.pt").data(rows.filter(r => r.poverty !== "")).enter().append("circle")
    .attr("class", "pt")
    .attr("cx", r => x(+r["score_" + disc])).attr("cy", r => y(+r.poverty))
    .attr("r", r => r.fips === selected ? 6 : 3)
    .attr("stroke", r => r.fips === selected ? "#000" : "none")
    .attr("fill", r => !inBrush(r, disc) ? "#ccc" : (r.rural === "True" ? "#e08214" : "#5e3c99"))
    .attr("opacity", r => inBrush(r, disc) ? 0.6 : 0.3)
    .style("cursor", "pointer")
    .on("click", (e, r) => { selected = r.fips; update(); });
  svg.append("text").attr("x", 330).attr("y", 20).attr("font-size", 11).attr("fill", "#e08214").style("pointer-events", "none").text("● rural");
  svg.append("text").attr("x", 385).attr("y", 20).attr("font-size", 11).attr("fill", "#5e3c99").style("pointer-events", "none").text("● urban");
}

function drawDetails(disc) {
  const box = d3.select("#details");
  const r = counties.find(c => c.fips === selected);
  if (!r) { box.text("Click a county on the map."); return; }
  const dist = distFromHome(r);
  let html = `<b>${r.county_name}</b> - ${r.rural === "True" ? "rural" : "urban"}, poverty ${r.poverty === "" ? "unknown" : (+r.poverty).toFixed(1) + "%"}` +
    (dist !== null ? `, ${Math.round(dist)} miles from home` : "") +
    `<table><tr><th>Discipline</th><th>Score</th><th>FTE needed</th><th>Years designated</th></tr>`;
  for (const k in DISC) {
    html += `<tr><td>${DISC[k]}</td><td>${r["score_" + k] || "-"}</td><td>${r["fte_" + k] || "-"}</td><td>${r["years_designated_" + k] || "-"}</td></tr>`;
  }
  html += `</table><p>${DISC[disc]} designations in this county:</p><table><tr><th>Name</th><th>Type</th><th>Status</th><th>Score</th><th>FTE</th><th>Designated</th></tr>`;
  const seen = new Set();
  designations.filter(d => d.fips === r.fips && d.disc === disc).forEach(d => {
    if (seen.has(d.hpsa_id)) return;
    seen.add(d.hpsa_id);
    html += `<tr><td>${d.name}</td><td>${d.type}</td><td>${d.status}</td><td>${d.score}</td><td>${d.fte}</td><td>${(d.designated || "").slice(0, 10)}</td></tr>`;
  });
  box.html(html + "</table>");
}
