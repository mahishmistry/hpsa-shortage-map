"""
prepare_data.py
---------------
Turns the raw HRSA HPSA download(s) into the county x discipline table the dashboard uses.

USAGE
  1. Download the HRSA file(s) and put them in ./data/raw/
       Option A (recommended, has county FIPS per row):
         https://data.hrsa.gov/data/download  ->  "Health Professional Shortage Areas"
         -> Primary Care / Dental Health / Mental Health  (three CSVs: BCD_HPSA_FCT_DET_*.csv)
       Option B: the dashboard file
         https://data.hrsa.gov/DataDownload/DD_Files/HPSA_DASHBOARD.csv
  2. python prepare_data.py            -> writes data/county_discipline.csv + data/designations.csv
     python prepare_data.py --mock     -> writes synthetic files with the same schema (for testing only)

If a column is not found, the script prints the columns it saw. Fix the name in COLUMN_MAP below.
"""
import argparse, glob, json, os, re, sys
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
RAW_DIR = os.path.join(HERE, "data", "raw")
OUT_DIR = os.path.join(HERE, "data")
GEOJSON = os.path.join(OUT_DIR, "geojson-counties-fips.json")

# Logical name -> list of possible HRSA column names (first match wins, case-insensitive).
COLUMN_MAP = {
    "hpsa_id":      ["HPSA ID", "HPSA_ID", "Source ID"],
    "name":         ["HPSA Name", "Name"],
    "discipline":   ["HPSA Discipline Class", "Discipline", "HPSA Discipline"],
    "type":         ["Designation Type", "HPSA Designation Type", "Type Description"],
    "status":       ["HPSA Status", "Status", "Status Description"],
    "score":        ["HPSA Score", "Score"],
    "fte":          ["HPSA FTE", "HPSA FTE Short", "FTE"],
    "population":   ["HPSA Designation Population", "Designation Population"],
    "poverty":      ["% of Population Below 100% Poverty", "Percent of Population Below 100% Poverty"],
    "rural":        ["Rural Status", "Component Rural Status", "HPSA Rural Status"],
    "designated":   ["HPSA Designation Date", "Designation Date"],
    "updated":      ["HPSA Designation Last Update Date", "Designation Last Updated Date", "Update Date"],
    "state":        ["Primary State Abbreviation", "HPSA Component State Abbreviation", "State Abbreviation", "Primary State Name"],
    "county_name":  ["Common County Name", "County Equivalent Name", "Component County Name", "County Name"],
    "fips":         ["Common State County FIPS Code", "State and County Federal Information Processing Standard Code",
                     "State County FIPS Code", "Component GEOID", "HPSA Component GEOID", "County FIPS"],
    "lat":          ["Latitude"],
    "lon":          ["Longitude"],
}
DISCIPLINES = {"Primary Care": "pc", "Dental Health": "dn", "Mental Health": "mh"}
MAX_SCORE = {"pc": 25, "mh": 25, "dn": 26}
KEEP_STATUS = {"designated", "proposed for withdrawal"}
STATE_FIPS = {"01":"AL","02":"AK","04":"AZ","05":"AR","06":"CA","08":"CO","09":"CT","10":"DE","11":"DC","12":"FL","13":"GA","15":"HI","16":"ID","17":"IL","18":"IN","19":"IA","20":"KS","21":"KY","22":"LA","23":"ME","24":"MD","25":"MA","26":"MI","27":"MN","28":"MS","29":"MO","30":"MT","31":"NE","32":"NV","33":"NH","34":"NJ","35":"NM","36":"NY","37":"NC","38":"ND","39":"OH","40":"OK","41":"OR","42":"PA","44":"RI","45":"SC","46":"SD","47":"TN","48":"TX","49":"UT","50":"VT","51":"VA","53":"WA","54":"WV","55":"WI","56":"WY","72":"PR"}


def find_col(df, options):
    cols = {c.strip().lower(): c for c in df.columns}
    for o in options:
        if o.lower() in cols:
            return cols[o.lower()]
    # loose match: all words of the option appear in the column name
    for o in options:
        words = re.findall(r"[a-z0-9%]+", o.lower())
        for lc, orig in cols.items():
            if all(w in lc for w in words):
                return orig
    return None


def load_raw():
    files = sorted(glob.glob(os.path.join(RAW_DIR, "*.csv")))
    if not files:
        sys.exit(f"No CSV files in {RAW_DIR}. Download the HRSA file(s) there, or run with --mock.")
    frames = []
    for f in files:
        print("reading", os.path.basename(f))
        df = pd.read_csv(f, low_memory=False, encoding_errors="replace")
        out = pd.DataFrame()
        missing = []
        for key, options in COLUMN_MAP.items():
            c = find_col(df, options)
            if c is None:
                missing.append(key)
                out[key] = np.nan
            else:
                out[key] = df[c]
        if missing:
            print("  columns not found (left empty):", missing)
            print("  columns in file:", list(df.columns))
        frames.append(out)
    return pd.concat(frames, ignore_index=True)


def clean(raw):
    d = raw.copy()
    d["discipline"] = d["discipline"].astype(str).str.strip()
    d = d[d["discipline"].isin(DISCIPLINES)]
    d["disc"] = d["discipline"].map(DISCIPLINES)
    d["status"] = d["status"].astype(str).str.strip().str.lower()
    d = d[d["status"].isin(KEEP_STATUS)]
    for c in ["score", "fte", "population", "poverty", "lat", "lon"]:
        d[c] = pd.to_numeric(d[c], errors="coerce")
    # a few rows (U.S. territories) have poverty values over 100, which can't be percents
    d.loc[d["poverty"] > 100, "poverty"] = np.nan
    d["designated"] = pd.to_datetime(d["designated"], errors="coerce")
    d["updated"] = pd.to_datetime(d["updated"], errors="coerce")
    # county FIPS: first 5 digits of whatever geo id we found (tract GEOIDs start with the county FIPS)
    d["fips"] = d["fips"].astype(str).str.extract(r"(\d+)")[0].str.zfill(5).str[:5]
    d = d[d["fips"].str.match(r"^\d{5}$", na=False)]
    d["rural_flag"] = d["rural"].astype(str).str.lower().str.contains("rural") & ~d["rural"].astype(str).str.lower().str.startswith("non")
    d["name"] = d["name"].astype(str)
    d["type"] = d["type"].astype(str)
    d["state"] = d["state"].astype(str).str.strip()
    d["county_name"] = d["county_name"].astype(str).str.strip()
    return d


def aggregate(des):
    """One row per (county, discipline). This is the derived table from Deliverable 1 Q4."""
    today = pd.Timestamp.today()
    # a designation can span many counties (one row per component) -> count its FTE once per county it touches
    one = des.drop_duplicates(subset=["hpsa_id", "disc", "fips"])
    g = one.groupby(["fips", "disc"])
    agg = g.agg(
        score=("score", "max"),                       # county score = max of overlapping designations
        fte=("fte", "sum"),                           # each designation counted once
        population=("population", "sum"),
        poverty=("poverty", "mean"),
        n_designations=("hpsa_id", "nunique"),
        first_designated=("designated", "min"),
        rural_any=("rural_flag", "max"),
        state=("state", "first"),
        county_name=("county_name", "first"),
    ).reset_index()
    agg["years_designated"] = ((today - agg["first_designated"]).dt.days / 365.25).round(1)
    # wide table: one row per county with pc/dn/mh columns
    wide = agg.pivot(index="fips", columns="disc", values=["score", "fte", "population", "years_designated", "n_designations"])
    wide.columns = [f"{a}_{b}" for a, b in wide.columns]
    wide = wide.reset_index()
    meta = agg.groupby("fips").agg(state=("state", "first"), county_name=("county_name", "first"),
                                   poverty=("poverty", "mean"), rural=("rural_any", "max")).reset_index()
    wide = meta.merge(wide, on="fips", how="left")
    for k in DISCIPLINES.values():
        for col in ["score", "fte", "population", "years_designated", "n_designations"]:
            if f"{col}_{k}" not in wide:
                wide[f"{col}_{k}"] = np.nan
    for c in [c for c in wide.columns if c.startswith("fte_") or c == "poverty"]:
        wide[c] = wide[c].round(2)
    wide["breadth"] = sum((wide[f"score_{k}"].fillna(0) > 0).astype(int) for k in DISCIPLINES.values())
    return wide


def add_centroids(wide):
    """County centroid (lon/lat) from the GeoJSON, for the distance-from-home task."""
    if not os.path.exists(GEOJSON):
        print("geojson not found; skipping centroids")
        return wide
    with open(GEOJSON) as f:
        gj = json.load(f)
    rows = []
    for ft in gj["features"]:
        fips = ft["id"] if "id" in ft else ft["properties"]["GEO_ID"][-5:]
        geom = ft["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        pts = np.array([p for poly in polys for p in poly[0]])
        rows.append((str(fips).zfill(5), ft["properties"].get("NAME"), pts[:, 0].mean(), pts[:, 1].mean()))
    cen = pd.DataFrame(rows, columns=["fips", "geo_name", "lon", "lat"])
    wide = wide.merge(cen, on="fips", how="left")
    wide["county_name"] = wide["county_name"].fillna(wide["geo_name"])
    return wide.drop(columns=["geo_name"])


def make_mock():
    """Synthetic designations in the same schema, so the app runs before the real data is downloaded."""
    rng = np.random.default_rng(571)
    with open(GEOJSON) as f:
        gj = json.load(f)
    rows = []
    for ft in gj["features"]:
        fips = ft["id"]; st = STATE_FIPS.get(fips[:2])
        if st is None:
            continue
        geom = ft["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        pts = np.array([p for poly in polys for p in poly[0]])
        lon, lat = pts[:, 0].mean(), pts[:, 1].mean()
        rural = rng.random() < 0.62
        pov = float(np.clip(rng.normal(16 + (4 if rural else 0) + 6 * np.sin(lon / 9) * np.cos(lat / 5), 6), 3, 45))
        for disc in DISCIPLINES:
            k = DISCIPLINES[disc]
            base = 0.4 * np.sin(lon / 7 + hash(k) % 5) + 0.4 * np.cos(lat / 4) + (pov - 15) / 40 + rng.normal(0, 0.45)
            if base < -0.1:
                continue
            score = int(np.clip(round(8 + base * 14 + rng.normal(0, 2)), 1, MAX_SCORE[k]))
            for j in range(rng.integers(1, 4)):
                rows.append({
                    "hpsa_id": f"{fips}{k}{j}", "name": f"{ft['properties']['NAME']} {disc} {j+1}",
                    "discipline": disc, "type": rng.choice(["Geographic HPSA", "HPSA Population", "Federally Qualified Health Center", "Rural Health Clinic"]),
                    "status": rng.choice(["Designated", "Designated", "Proposed for Withdrawal"]),
                    "score": max(1, score - (rng.integers(0, 6) if j else 0)),
                    "fte": round(float(rng.uniform(0.3, 4) + score / 6), 2),
                    "population": int(rng.uniform(1500, 40000 if rural else 250000)),
                    "poverty": round(float(np.clip(pov + rng.normal(0, 2), 1, 50)), 1),
                    "rural": "Rural" if rural else "Non-Rural",
                    "designated": pd.Timestamp(int(rng.integers(1995, 2025)), int(rng.integers(1, 13)), 1),
                    "updated": pd.Timestamp(2025, int(rng.integers(1, 13)), 1),
                    "state": st, "county_name": ft["properties"]["NAME"], "fips": fips, "lat": lat, "lon": lon,
                })
    print("mock designations:", len(rows))
    return pd.DataFrame(rows)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mock", action="store_true", help="generate synthetic data instead of reading data/raw")
    a = ap.parse_args()
    raw = make_mock() if a.mock else load_raw()
    des = clean(raw)
    print("designations kept:", len(des), "| counties:", des["fips"].nunique())
    wide = add_centroids(aggregate(des))
    os.makedirs(OUT_DIR, exist_ok=True)
    des.to_csv(os.path.join(OUT_DIR, "designations.csv"), index=False)
    wide.to_csv(os.path.join(OUT_DIR, "county_discipline.csv"), index=False)
    with open(os.path.join(OUT_DIR, "DATA_SOURCE.txt"), "w") as f:
        f.write("MOCK (synthetic) data – run prepare_data.py on the real HRSA file\n" if a.mock else "Real HRSA HPSA data\n")
    print("wrote data/county_discipline.csv and data/designations.csv")
