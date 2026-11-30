# Climate maps for `<climate-compare>`

`render.py` draws the four images and `layout.json` in `media/climate/`. The
component swipes between the USDA plant hardiness map and the Köppen climate
map, for the US (all states and territories) and for the world.

## Sources

| Data | Where it comes from | License / terms |
|---|---|---|
| USDA 2023 Plant Hardiness Zone grids (CONUS, Alaska, Hawaii, Puerto Rico) | `https://prism.oregonstate.edu/phzm/data/2023/phzm_{us,ak,hi,pr}_grid_2023.zip`, unzipped into `raw/climate/{us,ak,hi,pr}/` (git-ignored) | Oregon State University. A changed map must say clearly that it is **not the official USDA Plant Hardiness Zone Map** and must not show the USDA-ARS or OSU logos. The component prints that disclaimer under every map. |
| USDA zone colors | `usda-colors.json`, read from the "PHZM Recolor" table in USDA-ARS's own 2023 web map (ArcGIS item `e0bf0238451342c89735be4bef8cae3b`) | — |
| Köppen-Geiger 1991–2020, 1 km | Beck et al. (2023), the copy in the Planet A repo: `apps/web/src/lib/koppen/koppen-1km.tif` | CC BY 4.0 |
| Borders | Natural Earth admin-1, the copy in the Planet A repo: `packages/tokens/scripts/koppen-admin1/koppen-admin1.topojson` | Public domain |

The Köppen colors and textures copy Planet A's live map (`zoneRamp.ts`,
`koppen.tsx`, `renderPatternImage.ts`): each subgroup's light-band fill, a
step-700 mark in the same hue, and the same 6×6 texture tile.

USDA covers only the 50 states and Puerto Rico. Guam, the Northern Mariana
Islands, American Samoa and the U.S. Virgin Islands have no USDA data and are
drawn with the grey "No USDA data" hatch, as is every other country on the world map.

## Run it

```bash
python3 -m venv .venv && .venv/bin/pip install -r tools/climate-maps/requirements.txt
.venv/bin/python tools/climate-maps/render.py          # PLANET_A=/path/to/planet-a if not ~/Projects/planet-a
```

Before it draws anything, the script looks up every callout city in both
datasets. It stops if a US pair stops sharing a USDA zone, or if a
"Mediterranean twin" isn't Csa/Csb.

## Copy and the Squarespace snippet

The headings and captions are on the password-protected Planet A page, so they
live in `private/climate-copy.json` (git-ignored). Running
`python3 tools/climate-maps/build-snippet.py <version>` writes
`private/squarespace-climate-compare.html` (paste into a Code Block) and
`private/climate-preview.html` (local preview at
http://localhost:4777/private/climate-preview.html). `demo/climate.html` is the
public demo with placeholder text.
