# HPSA Shortage Explorer

An interactive county map of U.S. health provider shortages, for state health officials choosing where to place clinics, clinicians deciding where to work, and researchers looking for regional and rural/urban patterns.

It shows every county's Health Professional Shortage Area (HPSA) designation from HRSA for primary care, dental, and mental health. You can filter by state, rural/urban, score, and distance from a home county. It runs in the browser with D3 v7, and Python is only used to start a local server and, if you want, to rebuild the data.

## Table of Contents

- [Try it online](#try-it-online)
- [Install](#install)
- [Usage](#usage)
- [Where the data comes from](#where-the-data-comes-from)
- [When things go wrong](#when-things-go-wrong)
- [Known limitations](#known-limitations)
- [Maintainers](#maintainers)
- [Credits](#credits)

## Try it online

If you just want to explore the map, open the hosted version. There is nothing to install:

https://mahishmistry.github.io/hpsa-shortage-map/web/

> [!NOTE]
> The hosted version uses the data files saved in this repository, so it can be behind HRSA's latest list. For the most current designations, install the project and rebuild the data (see [Where the data comes from](#where-the-data-comes-from)).

## Install

You need Python 3 and a web browser. Check your Python version with:

```console
$ python --version
Python 3.11.5
```

Any version starting with 3 works. If `python` isn't found, try `python3` instead in every command below.

Then download the project and move into its folder:

```console
$ git clone https://github.com/mahishmistry/hpsa-shortage-map.git
$ cd hpsa-shortage-map
```

The cleaned data files are already in `data/`, so there is nothing else to install.

## Usage

### Start the dashboard

Browsers won't load CSV files straight from your disk, so the page needs a small local server. From the project folder, run:

```console
$ python -m http.server 8000
Serving HTTP on :: port 8000 (http://[::]:8000/) ...
```

Leave this terminal open, and open http://localhost:8000/web/ in your browser. You should see a red map of the U.S., and the summary should read **3188** counties with a shortage, **9319** providers needed, and an average score of **17.5** (Mental Health, all states). To stop the server, press `Ctrl+C` in the terminal.

> [!TIP]
> After editing any file, reload the page without the cache so the browser picks up your changes: `Cmd+Shift+R` in Chrome and Firefox, or `Cmd+Option+R` in Safari.

### Read the views

| View | What it shows |
| --- | --- |
| County map | Each county colored by HPSA score (yellow to red, higher is more severe) or by years designated (light to dark blue). Grey means no shortage in the chosen discipline, or filtered out. |
| Top 10 | The 10 counties that pass the filters with the highest score or the most years designated. |
| Score vs poverty | One point per county. Orange is rural, purple is urban. |
| Summary | Number of counties with a shortage, total providers needed (FTE), and average score. |
| County details | All three discipline scores for the clicked county, and the designations behind them. |

### Explore

- **Filter** with the Discipline, State, Rural / urban, and Minimum score controls. Picking a state zooms the map to it.
- **Switch the measure** with "Color map and rank by" to see how long counties have been short instead of how severe the shortage is.
- **Set a home county** by typing it in the Home county box, or by clicking a county and pressing "Use selected county as home." Then use the distance slider to keep only counties within that many miles. Home shows as a green dot, and the map zooms to the nearby counties.
- **Brush** the scatterplot by dragging a box over it. The map, top 10, and summary update to show only the counties inside the box. Press "Clear box" to remove it.
- **Hover** over a county for its values, and **click** a county, bar, or point to select it in every view.
- **Reset everything** puts every control back to the national view.

For example, to find the worst mental health shortages within 100 miles of Springfield, MA, set Home county to "Hampden County, MA," move the distance slider to 100, and move Minimum score to 18. The top 10 then lists the most severe nearby counties.

## Where the data comes from

The data is HRSA's public list of shortage areas, downloaded from the [HRSA Data Warehouse](https://data.hrsa.gov/topics/health-workforce/shortage-areas). It includes 24,055 active designations (8,864 primary care, 8,022 dental, and 7,169 mental health) covering 3,246 counties in 59 states and territories, with designation dates from 1973 to 2026.

`prepare_data.py` turns the raw HRSA files into the two files the page reads:

| File | One row per | Used for |
| --- | --- | --- |
| `data/county_discipline.csv` | county | the map, top 10, scatterplot, and summary |
| `data/designations.csv` | designation and county | the County details table |

A county's score is the highest score among its designations, and its providers needed (FTE) adds up each designation once. Years designated counts from the county's earliest designation date. Poverty values over 100% (3 rows, all in U.S. territories) are treated as missing.

To rebuild the data from a fresh HRSA download, put the three **All HPSAs CSV** files (Primary Care, Dental Health, Mental Health) in `data/raw/` and run:

```console
$ pip install -r requirements.txt
$ python prepare_data.py
```

`python prepare_data.py --mock` makes fake test data instead, and the page shows a yellow "Test data" note when it is using it.

## When things go wrong

**The page is blank, or the map never loads.** You probably opened `web/index.html` by double-clicking it. Start the server as shown in [Usage](#usage) and use the `http://localhost:8000/web/` address instead.

**`Address already in use`.** A server is already running on port 8000, probably in another terminal. Either use that one, or start a new one on a different port with `python -m http.server 8001` and open `http://localhost:8001/web/`.

**My edits don't show up.** The browser is still using its saved copy of the old files. Reload without the cache (see the tip in [Usage](#usage)).

**The top 10 says "No counties match the filters."** The filters together leave no counties, for example a high minimum score with a short distance. Loosen one of them or press "Reset everything."

## Known limitations

- A county counts as rural if any of its designations is rural or partially rural.
- U.S. territories are counted in the filters and summary but are not drawn on the map, because the Albers USA projection only covers the 50 states.
- Poverty is the average across a county's designations, not an official county poverty rate.
- Distance from home is measured between county centers and is an estimate, so a large county can be partly closer or farther than it shows.
- The map's colors rescale to the counties currently shown, so the same color can mean different scores in different views. Check the legend numbers.

## Maintainers

- Samantha Jabak
- Mahish Mistry

## Credits

COMPSCI 571 Final Project. Shortage data is from the Health Resources and Services Administration (HRSA), county shapes come from a public U.S. county GeoJSON file, and the charts use [D3.js](https://d3js.org/) v7.
