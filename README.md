# Sydney NYE spots in 3D

An interactive 3D model of Sydney Harbour at night, showing 87 places to watch the New Year's Eve 2026 fireworks. Each spot is a beam of light. For places you can just turn up to, the brighter and taller the beam, the better the score. Ticketed spots are blue, and sold-out, closed or no-view spots are short and grey. Spots that may be shut on the night are dimmer, and come last in the "No ticket" list.

**[Open the map](https://ar13x3.github.io/sydney-nye-spots/)**

![The night model of Sydney Harbour with ranked spots](docs/overview.jpg)

This is an unofficial project. Ticketing, closures and opening hours were read in December 2026 and can change, so check the official sources before you go.

## What it does

- Ranks every spot out of 100 for how quiet it is, the view and how close it is to the Bridge. You can change that mix.
- Shows photos, ticket status and directions for each spot.
- "Look from here" gives a rough 3D view from the spot towards the Bridge.
- Plays a midnight fireworks show and counts down to midnight in Sydney.
- Works with a trackpad, mouse, touch or keyboard. Press H to hide everything but the map controls.

![The midnight show over the Bridge](docs/show.jpg)

## Run it

The site is plain HTML and JavaScript in `site/`, with nothing to install. It has to be served, not opened as a file:

```
python -m http.server 8123 --directory site
```

Then open http://localhost:8123. Three.js loads from a CDN, so you need to be online.

## Change it

| To change | Edit | Then run |
| --- | --- | --- |
| Layout, text or colours of the page | `scripts/page.html` | `python scripts/page.py` |
| The 3D model, controls, fireworks or landmarks | `site/model.js`, `controls.js`, `fireworks.js`, `landmarks.js`, `post.js` | nothing, just reload |
| The facts and scores shown | `scripts/spots_list.py`, `status.py`, `score.py` | `score.py`, then `page.py` (`score.py` needs the map data below) |
| The advice for each spot | `HOW` in `scripts/page.py` | `python scripts/page.py` |

Don't edit `site/index.html` by hand: `page.py` writes it. It needs Python 3.12 and Pillow (`pip install pillow`).

### Visit counts

`site/analytics.js` counts visits with [GoatCounter](https://www.goatcounter.com), without cookies or anything personal, plus three actions: playing the show, "Look from here" and "Directions" (not which spot). It only runs on `ar13x3.github.io`, so local copies and forks send nothing. To count visits to your own copy, change `SITE` and `HOST` at the top of that file.

### Tests

The tests drive a real Chrome window and need Node 22 or later. If Chrome isn't in the usual place, set `CHROME` to its path. Start the test server first with `node scripts/serve.mjs`, then:

```
bash scripts/ft.sh 1440x900
node scripts/input.mjs desktop
```

`input.mjs` also takes `look`, `phone`, `keys`, `taps`, `flat`, `flatphone` and `slow`.

### Rebuild the map data

Only needed if the map itself changes. It downloads about 100 MB, writes about 1 GB to `data/` and takes a lot of memory. Run these from the top folder, after `pip install -r requirements.txt`:

```
python scripts/fetch_dem.py
python scripts/fetch_canopy.py
python scripts/fetch_buildings.py
python scripts/fetch_public.py base water
python scripts/fetch_public.py base land_use
python scripts/fetch_public.py base infrastructure
python scripts/fetch_public.py transportation segment
python scripts/build_grid.py
python scripts/add_decks.py
python scripts/viewshed.py
python scripts/stress.py
python scripts/mine.py
python scripts/score.py
python scripts/export_city.py
python scripts/page.py
```

Photos are chosen by hand in `data/photo_picks.json`. `photo_search.py commons` (or `openverse`, `kartaview`) finds candidates, and `photos.py` downloads any chosen ones that aren't in `site/photos` yet.

## Credits and licences

- **Photos** belong to their photographers, under the Creative Commons and public domain terms listed in [PHOTOS.md](PHOTOS.md). The first screenshot includes cropped photos by Sidneiensis ([CC BY 2.0](https://creativecommons.org/licenses/by/2.0)) and Romain Pontida ([CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0)).
- **Buildings, water, streets, land use and paths** (`site/city.json`, `site/tex/`): [Overture Maps Foundation](https://overturemaps.org/), © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and Microsoft, under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
- **Ground heights**: © Commonwealth of Australia (Geoscience Australia), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Landmark positions** were partly measured from NSW Government aerial imagery, © Department of Customer Service.
- **Tree heights**: Meta and World Resources Institute (2024), source imagery © 2016 Maxar, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The map data was simplified for this model. No licence has been chosen for the code yet, so the usual copyright rules apply to it.
