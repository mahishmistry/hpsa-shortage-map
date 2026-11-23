# HPSA Shortage Explorer (CS 571 semester project)

Map of HRSA Health Professional Shortage Areas (primary care, dental, mental health) by county.
Plain HTML + CSS + JavaScript (D3). Python is only used once to clean the data.

## Run it

```bash
pip install -r requirements.txt

# 1. make the data files
python prepare_data.py --mock     # test data, no download needed
#   or, with the real HRSA files in data/raw/ :
python prepare_data.py

# 2. start a local web server from this folder (the browser can't read CSV files from disk directly)
python -m http.server 8000

# 3. open in your browser
http://localhost:8000/web/
```

## Real data

Go to https://data.hrsa.gov/topics/health-workforce/shortage-areas -> "Health Professional Shortage Areas".
Download the three **All HPSAs -> CSV** files (Primary Care, Dental Health, Mental Health) into `data/raw/`
and run `python prepare_data.py`. It prints `designations kept: N | counties: M`.
If it prints "columns not found", add the exact column name to `COLUMN_MAP` at the top of the script.

## What prepare_data.py does (Deliverable 1 derived attributes)

- keeps designations with status Designated or Proposed for Withdrawal
- county score per discipline = max score of the designations in that county
- county FTE needed = sum, each designation counted once (no double counting)
- years designated = today minus the earliest designation date in the county
- shortage breadth = number of disciplines (0-3) the county is short in

Outputs `data/county_discipline.csv` (one row per county) and `data/designations.csv` (one row per designation).

## Files

- `web/index.html`, `web/style.css`, `web/script.js` - the page
- `web/vendor/d3.min.js` - D3 library
- `prepare_data.py` - data cleaning
- `data/geojson-counties-fips.json` - county shapes
