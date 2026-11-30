"""Render the USDA-vs-Köppen comparison maps for <climate-compare>.

Outputs (media/climate/):
  us-usda.webp, us-koppen.webp, world-usda.webp, world-koppen.webp
  layout.json  - image sizes, inset frames, city marker positions, legends

Inputs (all git-ignored, see README.md in this folder):
  raw/climate/{us,ak,hi,pr}/phzm_*_grid_2023.bil   USDA 2023 PHZM grids (PRISM / Oregon State)
  KOPPEN_TIF   Beck et al. 2023 1 km Köppen-Geiger raster (Planet A repo copy)
  ADMIN1       Natural Earth admin-1 topology (Planet A repo copy, Köppen pipeline output)

Every output pixel is projected backwards to a longitude/latitude and looked up
in the source grids, so both images of a pair share exactly the same land
shape, which is what makes the swipe comparison line up.
"""

import json
import math
import os
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import from_bounds
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
RAW = REPO / "raw" / "climate"
OUT = REPO / "media" / "climate"
PLANET_A = Path(os.environ.get("PLANET_A", Path.home() / "Projects" / "planet-a"))
KOPPEN_TIF = PLANET_A / "apps/web/src/lib/koppen/koppen-1km.tif"
ADMIN1 = PLANET_A / "packages/tokens/scripts/koppen-admin1/koppen-admin1.topojson"

# ---------------------------------------------------------------------------
# Planet A's live map styling (ZoneWorldMap + zoneRamp.ts + koppen.tsx).
# Fill = the subgroup's light-band ramp step; texture mark = same hue, step 700.
# ---------------------------------------------------------------------------
KOPPEN = ['Af', 'Am', 'Aw', 'BWh', 'BWk', 'BSh', 'BSk',
          'Csa', 'Csb', 'Csc', 'Cwa', 'Cwb', 'Cwc', 'Cfa', 'Cfb', 'Cfc',
          'Dsa', 'Dsb', 'Dsc', 'Dsd', 'Dwa', 'Dwb', 'Dwc', 'Dwd', 'Dfa', 'Dfb', 'Dfc', 'Dfd',
          'ET', 'EF']  # raster value = index + 1
NAMES = {
    'Af': 'Rainforest', 'Am': 'Monsoon', 'Aw': 'Savannah',
    'BWh': 'Hot desert', 'BWk': 'Cold desert', 'BSh': 'Hot steppe', 'BSk': 'Cold steppe',
    'Csa': 'Hot-summer Mediterranean', 'Csb': 'Warm-summer Mediterranean', 'Csc': 'Cold-summer Mediterranean',
    'Cwa': 'Dry-winter, hot summer', 'Cwb': 'Dry-winter, warm summer', 'Cwc': 'Dry-winter, cold summer',
    'Cfa': 'Humid subtropical', 'Cfb': 'Oceanic', 'Cfc': 'Subpolar oceanic',
    'Dsa': 'Dry-summer continental, hot', 'Dsb': 'Dry-summer continental, warm',
    'Dsc': 'Dry-summer continental, cold', 'Dsd': 'Dry-summer continental, extreme',
    'Dwa': 'Dry-winter continental, hot', 'Dwb': 'Dry-winter continental, warm',
    'Dwc': 'Dry-winter continental, cold', 'Dwd': 'Dry-winter continental, extreme',
    'Dfa': 'Hot-summer continental', 'Dfb': 'Warm-summer continental',
    'Dfc': 'Subarctic', 'Dfd': 'Extreme subarctic', 'ET': 'Tundra', 'EF': 'Ice cap',
}
FAMILY = {g: {'A': 'tropical', 'B': 'arid', 'C': 'temperate', 'D': 'continental', 'E': 'polar'}[g[0]] for g in KOPPEN}
HUE = {'tropical': 'teal', 'arid': 'red', 'temperate': 'earth', 'continental': 'amber', 'polar': 'ice'}
BAND = {'teal': ['50', '100', '200', '300'], 'red': ['50', '100', '200'], 'earth': ['50', '100', '200'],
        'amber': ['50', '100', '200', '300'], 'ice': ['50', '100', '200']}
PRIMITIVE = {  # packages/tokens/dist/css/tokens.light.css (theme-invariant primitives)
    'teal': {'50': '#f0fdfa', '100': '#ccfbf1', '200': '#99f6e4', '300': '#5eead4', '700': '#0f766e'},
    'red': {'50': '#fef2f2', '100': '#fee2e2', '200': '#fecaca', '700': '#b91c1c'},
    'earth': {'50': '#faf8f5', '100': '#f2ede6', '200': '#e4dbd0', '700': '#5c4e40'},
    'amber': {'50': '#fffbeb', '100': '#fef3c7', '200': '#fde68a', '300': '#fcd34d', '700': '#b45309'},
    'ice': {'50': '#f0f9ff', '100': '#e0f2fe', '200': '#bae6fd', '700': '#0369a1'},
}
NEVER_DOMINANT = {'Csc', 'Cwc', 'Dsd', 'Dwd', 'Dfd'}
TEXTURE = {
    'Af': 'dots-sparse', 'Am': 'diag-right', 'Aw': 'none',
    'BWh': 'none', 'BWk': 'diag-left', 'BSh': 'horizontal', 'BSk': 'dots-dense',
    'Csa': 'vertical', 'Csb': 'cross-hatch', 'Csc': 'diag-right', 'Cwa': 'dots-sparse', 'Cwb': 'diag-left',
    'Cwc': 'grid', 'Cfa': 'none', 'Cfb': 'horizontal', 'Cfc': 'dots-dense',
    'Dsa': 'grid', 'Dsb': 'cross-hatch', 'Dsc': 'vertical', 'Dsd': 'diag-right', 'Dwa': 'horizontal',
    'Dwb': 'diag-left', 'Dwc': 'dots-dense', 'Dwd': 'diag-left', 'Dfa': 'diag-right', 'Dfb': 'dots-sparse',
    'Dfc': 'none', 'Dfd': 'cross-hatch', 'ET': 'dots-sparse', 'EF': 'none',
}


def koppen_styles():
    by_family = {}
    for g in KOPPEN:
        by_family.setdefault(FAMILY[g], []).append(g)
    styles = {}
    for fam, groups in by_family.items():
        ordered = [g for g in groups if g not in NEVER_DOMINANT] + [g for g in groups if g in NEVER_DOMINANT]
        hue = HUE[fam]
        for i, g in enumerate(ordered):
            step = BAND[hue][i % len(BAND[hue])]
            styles[g] = {'bg': PRIMITIVE[hue][step], 'mark': PRIMITIVE[hue]['700'], 'texture': TEXTURE[g]}
    return styles


KSTYLE = koppen_styles()
USDA = json.loads((HERE / 'usda-colors.json').read_text())['zones']
STROKE = '#737373'      # --pa-color-neutral-500, the live map's zone stroke
NODATA_BG = '#e5e5e5'   # neutral-200
NODATA_MARK = '#a3a3a3'  # neutral-400
TILE = 6                # texture tile units, as renderPatternImage.ts
SCALE = 4               # image px per tile unit (24 px tile; ~12 css px at 2x density)
SS = 3                  # supersampling for antialiased texture marks and borders


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


# ---------------------------------------------------------------------------
# Texture tiles: alpha masks (0..1) of the mark, one tile, drawn supersampled.
# ---------------------------------------------------------------------------
def texture_tile(texture):
    size = TILE * SCALE
    big = size * SS
    s = SCALE * SS
    img = Image.new('L', (big, big), 0)
    d = ImageDraw.Draw(img)
    lw = max(1, round(0.8 * s))

    def dot(cx, cy, r):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)

    def line(x0, y0, x1, y1, w=lw):
        d.line([x0, y0, x1, y1], fill=255, width=w)
        # round caps + wrap the ends so tiled diagonals join seamlessly
        for (x, y) in ((x0, y0), (x1, y1)):
            dot(x, y, w / 2)

    if texture == 'dots-sparse':
        dot(3 * s, 3 * s, 0.7 * s)
    elif texture == 'dots-dense':
        dot(1.5 * s, 1.5 * s, 0.6 * s)
        dot(4.5 * s, 4.5 * s, 0.6 * s)
    elif texture == 'diag-right':
        line(0, big, big, 0)
    elif texture == 'diag-left':
        line(0, 0, big, big)
    elif texture == 'horizontal':
        line(0, big / 2, big, big / 2)
    elif texture == 'vertical':
        line(big / 2, 0, big / 2, big)
    elif texture == 'cross-hatch':
        w = max(1, round(0.6 * s))
        line(0, big, big, 0, w)
        line(0, 0, big, big, w)
    elif texture == 'grid':
        w = max(1, round(0.6 * s))
        line(0, big / 2, big, big / 2, w)
        line(big / 2, 0, big / 2, big, w)
    small = img.resize((size, size), Image.LANCZOS)
    return np.asarray(small, dtype=np.float32) / 255.0


TILES = {t: texture_tile(t) for t in set(TEXTURE.values()) | {'none'}}


def tiled(texture, h, w):
    t = TILES[texture]
    reps = (math.ceil(h / t.shape[0]), math.ceil(w / t.shape[1]))
    return np.tile(t, reps)[:h, :w]


# ---------------------------------------------------------------------------
# Source grids
# ---------------------------------------------------------------------------
class Grid:
    """A lon/lat grid with nearest-pixel lookup. ulx/uly are pixel CENTRES."""

    def __init__(self, data, ulx, uly, dx, dy, nodata=None, wrap=False):
        self.data, self.ulx, self.uly, self.dx, self.dy = data, ulx, uly, dx, dy
        self.nodata, self.wrap = nodata, wrap

    def sample(self, lon, lat):
        lon = np.where(self.wrap & (lon > 0), lon - 360, lon) if self.wrap else lon
        col = np.rint((lon - self.ulx) / self.dx)
        row = np.rint((self.uly - lat) / self.dy)
        h, w = self.data.shape
        ok = np.isfinite(col) & np.isfinite(row) & (col >= 0) & (col < w) & (row >= 0) & (row < h)
        out = np.full(lon.shape, np.nan, dtype=np.float32)
        out[ok] = self.data[row[ok].astype(np.int64), col[ok].astype(np.int64)]
        if self.nodata is not None:
            out[out == self.nodata] = np.nan
        return out


def load_usda():
    grids = []
    for region in ('us', 'ak', 'hi', 'pr'):
        base = RAW / region / f'phzm_{region}_grid_2023'
        hdr = {}
        for line in (base.with_suffix('.hdr')).read_text().splitlines():
            k, *v = line.split()
            hdr[k] = v[0] if v else ''
        rows, cols = int(hdr['NROWS']), int(hdr['NCOLS'])
        data = np.memmap(base.with_suffix('.bil'), dtype='<f4', mode='r', shape=(rows, cols))
        grids.append(Grid(data, float(hdr['ULXMAP']), float(hdr['ULYMAP']), float(hdr['XDIM']),
                          float(hdr['YDIM']), nodata=float(hdr['NODATA']), wrap=(region == 'ak')))
    return grids


def sample_usda(grids, lon, lat):
    out = np.full(lon.shape, np.nan, dtype=np.float32)
    for g in grids:
        v = g.sample(lon, lat)
        take = np.isnan(out) & ~np.isnan(v)
        out[take] = v[take]
    return out


def usda_index(temp_f):
    """°F -> 0..25 (1a..13b), NaN stays -1. Bands match USDA's own remap (-60..70 °F, 5 °F steps)."""
    idx = np.full(temp_f.shape, -1, dtype=np.int16)
    ok = ~np.isnan(temp_f)
    idx[ok] = np.clip(np.floor((temp_f[ok] + 60) / 5), 0, 25).astype(np.int16)
    return idx


def koppen_grid(bounds=None, out_shape=None):
    with rasterio.open(KOPPEN_TIF) as src:
        if bounds is None:
            window = None
            left, top = src.bounds.left, src.bounds.top
            width, height = src.width, src.height
        else:
            window = from_bounds(*bounds, transform=src.transform).round_offsets().round_lengths()
            t = src.window_transform(window)
            left, top = t.c, t.f
            width, height = window.width, window.height
        data = src.read(1, window=window, out_shape=out_shape, boundless=window is not None, fill_value=0)
        dx = src.res[0] * (width / data.shape[1])
        dy = src.res[1] * (height / data.shape[0])
    return Grid(data, left + dx / 2, top - dy / 2, dx, dy, nodata=0)


def koppen_at(lon, lat):
    with rasterio.open(KOPPEN_TIF) as src:
        v = list(src.sample([(lon, lat)]))[0][0]
    return KOPPEN[v - 1] if v else None


# ---------------------------------------------------------------------------
# Natural Earth admin-1 topology (decoded TopoJSON arcs)
# Each feature gets a region key: the US state code for US states ("US-AK"),
# otherwise the country/territory name.
# ---------------------------------------------------------------------------
def load_topology():
    topo = json.loads(ADMIN1.read_text())
    sx, sy = topo['transform']['scale']
    tx, ty = topo['transform']['translate']
    arcs = []
    for arc in topo['arcs']:
        a = np.cumsum(np.array(arc, dtype=np.float64), axis=0)
        arcs.append(np.column_stack([a[:, 0] * sx + tx, a[:, 1] * sy + ty]))
    feats = topo['objects']['koppen-admin1-final']['geometries']
    users = [set() for _ in arcs]
    polys = []  # (feature index, [ring lon/lat arrays])
    for fi, f in enumerate(feats):
        parts = f['arcs'] if f['type'] == 'MultiPolygon' else [f['arcs']]
        for part in parts:
            rings = []
            for ring in part:
                pts = []
                for ai in ring:
                    idx = ai if ai >= 0 else ~ai
                    users[idx].add(fi)
                    seg = arcs[idx] if ai >= 0 else arcs[idx][::-1]
                    pts.append(seg if not pts else seg[1:])
                rings.append(np.concatenate(pts))
            polys.append((fi, rings))
    keys, admin = [], []
    for f in feats:
        p = f['properties']
        admin.append(p['admin'])
        keys.append(p['iso_3166_2'] if p['admin'] == 'United States of America' else p['admin'])
    return {'arcs': arcs, 'users': users, 'polys': polys, 'keys': keys, 'admin': admin}


# ---------------------------------------------------------------------------
# Panels: one projection fitted into one rectangle of the output image
# ---------------------------------------------------------------------------
class Panel:
    def __init__(self, name, proj, rect, fit_lon, fit_lat, label=None, lat_min=None, pred=None):
        self.name, self.label, self.rect, self.pred = name, label, rect, pred  # rect = (x, y, w, h)
        self.fwd = Transformer.from_crs('EPSG:4326', proj, always_xy=True)
        self.inv = Transformer.from_crs(proj, 'EPSG:4326', always_xy=True)
        xs, ys = self.fwd.transform(fit_lon, fit_lat)
        xs, ys = np.asarray(xs), np.asarray(ys)
        ok = np.isfinite(xs) & np.isfinite(ys)
        x0, x1, y0, y1 = xs[ok].min(), xs[ok].max(), ys[ok].min(), ys[ok].max()
        self.extent = (x1 - x0, y1 - y0)
        rx, ry, rw, rh = rect
        self.k = min(rw / (x1 - x0), rh / (y1 - y0))
        self.ox = rx + (rw - (x1 - x0) * self.k) / 2 - x0 * self.k
        self.oy = ry + (rh - (y1 - y0) * self.k) / 2 + y1 * self.k
        self.lat_min = lat_min

    def to_px(self, lon, lat):
        x, y = self.fwd.transform(lon, lat)
        return self.ox + np.asarray(x) * self.k, self.oy - np.asarray(y) * self.k

    def lonlat_grid(self):
        rx, ry, rw, rh = self.rect
        px, py = np.meshgrid(np.arange(rx, rx + rw) + 0.5, np.arange(ry, ry + rh) + 0.5)
        x = (px - self.ox) / self.k
        y = (self.oy - py) / self.k
        lon, lat = self.inv.transform(x, y, errcheck=False)
        lon, lat = np.array(lon), np.array(lat)
        bad = ~np.isfinite(lon) | ~np.isfinite(lat) | (np.abs(lon) > 180.0001)
        # an inverse that doesn't round-trip means the pixel is off the globe
        fx, fy = self.fwd.transform(np.where(bad, 0, lon), np.where(bad, 0, lat))
        bad |= (np.abs(np.asarray(fx) - x) > 1000) | (np.abs(np.asarray(fy) - y) > 1000)
        if self.lat_min is not None:
            bad |= lat < self.lat_min
        lon[bad] = np.nan
        lat[bad] = np.nan
        return lon, lat


def rasterize(panel, topo, pred):
    """Polygon mask (panel-sized) of the features whose region key passes pred."""
    rx, ry, rw, rh = panel.rect
    img = Image.new('L', (rw, rh), 0)
    d = ImageDraw.Draw(img)
    for fi, rings in topo['polys']:
        if not pred(topo['keys'][fi]):
            continue
        for ri, ring in enumerate(rings):
            x, y = panel.to_px(ring[:, 0], ring[:, 1])
            if not (np.all(np.isfinite(x)) and np.all(np.isfinite(y))):
                continue
            if np.ptp(x) > rw * 3:  # ring wrapped around the projection seam
                continue
            pts = list(zip((x - rx).tolist(), (y - ry).tolist()))
            if len(pts) >= 3:
                d.polygon(pts, fill=0 if ri else 255)
    return np.asarray(img) > 0


def feature_points(topo, pred, lon_filter=None):
    lons, lats = [], []
    for fi, rings in topo['polys']:
        if pred(topo['keys'][fi]):
            for r in rings:
                lons.append(r[:, 0])
                lats.append(r[:, 1])
    lon, lat = np.concatenate(lons), np.concatenate(lats)
    if lon_filter:
        keep = lon_filter(lon, lat)
        lon, lat = lon[keep], lat[keep]
    return lon, lat


# ---------------------------------------------------------------------------
# Composition
# ---------------------------------------------------------------------------
def nearest_fill(values, valid, region):
    """Fill invalid pixels inside `region` with the nearest valid value."""
    if not valid.any():
        return values
    idx = ndimage.distance_transform_edt(~valid, return_distances=False, return_indices=True)
    filled = values[tuple(idx)]
    return np.where(region & ~valid, filled, values)


def paint(classes, palette, textures, H, W):
    """classes: int array (-1 = transparent). palette[i] = (bg, mark); textures[i] = texture name."""
    rgb = np.zeros((H, W, 3), dtype=np.float32)
    alpha = (classes >= 0).astype(np.float32)
    for i in np.unique(classes):
        if i < 0:
            continue
        m = classes == i
        bg, mark = palette[i]
        a = tiled(textures[i], H, W)[m][:, None]
        rgb[m] = np.array(hex_rgb(bg), np.float32) * (1 - a) + np.array(hex_rgb(mark), np.float32) * a
    return rgb, alpha


def draw_internal_borders(panel, topo, want, H, W, width):
    """Antialiased lines for arcs shared by two features where want(key_a, key_b). Full-image alpha 0..1."""
    rx, ry, rw, rh = panel.rect
    img = Image.new('L', (rw * SS, rh * SS), 0)
    d = ImageDraw.Draw(img)
    for ai, arc in enumerate(topo['arcs']):
        us = topo['users'][ai]
        if len(us) != 2:
            continue
        a, b = (topo['keys'][f] for f in us)
        if not want(a, b, *(topo['admin'][f] for f in us)):
            continue
        x, y = panel.to_px(arc[:, 0], arc[:, 1])
        ok = np.isfinite(x) & np.isfinite(y)
        if ok.sum() < 2:
            continue
        pts = np.column_stack([x[ok] - rx, y[ok] - ry]) * SS
        jumps = np.where(np.hypot(*np.diff(pts, axis=0).T) > 0.25 * rw * SS)[0]
        for seg in np.split(pts, jumps + 1):
            if len(seg) >= 2:
                d.line([tuple(p) for p in seg.tolist()], fill=255, width=max(1, round(width * SS)), joint='curve')
    small = np.asarray(img.resize((rw, rh), Image.LANCZOS), np.float32) / 255.0
    out = np.zeros((H, W), np.float32)
    out[ry:ry + rh, rx:rx + rw] = small
    return out


def outline(land):
    """1 px coastline/edge along the land mask, from the raster itself."""
    return (land & ~ndimage.binary_erosion(land)).astype(np.float32)


def compose(rgb, alpha, lines):
    stroke = np.array(hex_rgb(STROKE), np.float32)
    b = np.clip(lines, 0, 1)[..., None] * 0.9
    out_rgb = rgb * (1 - b) + stroke * b
    return Image.fromarray(np.dstack([np.clip(out_rgb, 0, 255), alpha * 255]).astype(np.uint8), 'RGBA')


def save(img, name):
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f'{name}.webp'
    img.save(path, 'WEBP', lossless=True, quality=100, method=6)
    print(f'  {path.name}: {path.stat().st_size // 1024} KB')


def legend_koppen(classes):
    counts = np.bincount(classes[classes >= 0].ravel(), minlength=len(KOPPEN))
    total = counts.sum()
    return [{'code': g, 'name': NAMES[g], 'share': round(float(counts[i] / total), 4), **KSTYLE[g]}
            for i, g in enumerate(KOPPEN) if counts[i] / total >= 0.002]


def legend_usda(classes):
    counts = np.bincount(classes[(classes >= 0) & (classes < 26)].ravel(), minlength=26)
    return [{'zone': z['zone'], 'label': z['label'], 'color': z['rgb']} for i, z in enumerate(USDA) if counts[i] > 0]


# ---------------------------------------------------------------------------
# Views
# ---------------------------------------------------------------------------
CITIES = {
    'us': [
        {'id': 'tucson', 'name': 'Tucson', 'pair': 'a', 'lon': -110.9747, 'lat': 32.2226},
        {'id': 'houston', 'name': 'Houston', 'pair': 'a', 'lon': -95.3698, 'lat': 29.7604},
        {'id': 'seattle', 'name': 'Seattle', 'pair': 'b', 'lon': -122.3321, 'lat': 47.6062},
        {'id': 'charleston', 'name': 'Charleston', 'pair': 'b', 'flip': True, 'lon': -79.9311, 'lat': 32.7765},
    ],
    'world': [
        {'id': 'los-angeles', 'name': 'Los Angeles', 'pair': 'a', 'lon': -118.2437, 'lat': 34.0522},
        {'id': 'valparaiso', 'name': 'Valparaíso', 'pair': 'a', 'flip': True, 'lon': -71.6127, 'lat': -33.0472},
        {'id': 'cape-town', 'name': 'Cape Town', 'pair': 'a', 'lon': 18.4241, 'lat': -33.9249},
        {'id': 'perth', 'name': 'Perth', 'pair': 'a', 'lon': 115.8605, 'lat': -31.9505},
        {'id': 'rome', 'name': 'Rome', 'pair': 'a', 'lon': 12.4964, 'lat': 41.9028},
    ],
}


def aea(lat1, lat2, lat0, lon0):
    return f'+proj=aea +lat_1={lat1} +lat_2={lat2} +lat_0={lat0} +lon_0={lon0} +datum=WGS84 +units=m'


def is_conus(k):
    return k.startswith('US-') and k not in ('US-AK', 'US-HI')


# Insets: (id, label, projection, region predicate, fit-point lon filter, frame width)
INSETS = [
    ('alaska', 'Alaska', aea(55, 65, 60, -154), lambda k: k == 'US-AK', lambda lon, lat: (lon < -129) & (lon > -176), 460),
    ('hawaii', 'Hawaii', aea(19, 21, 20, -157.5), lambda k: k == 'US-HI', None, 330),
    ('pr-usvi', 'Puerto Rico & U.S. Virgin Islands', aea(17.8, 18.4, 18.1, -66),
     lambda k: k in ('Puerto Rico', 'United States Virgin Islands'), None, 340),
    ('guam-cnmi', 'Guam & N. Mariana Islands', aea(13.5, 15, 14.2, 145.3),
     lambda k: k in ('Guam', 'Northern Mariana Islands'), lambda lon, lat: lat < 15.4, 200),
    ('am-samoa', 'American Samoa', aea(-14.4, -14.1, -14.25, -170.1), lambda k: k == 'American Samoa',
     lambda lon, lat: (lon > -171) & (lon < -169.3) & (lat > -14.6), 210),
]


def us_panels(topo):
    W, M = 1600, 10
    lon, lat = feature_points(topo, is_conus)
    probe = Panel('conus', aea(29.5, 45.5, 37.5, -96), (M, M, W - 2 * M, 10000), lon, lat)
    ch = int(math.ceil(probe.extent[1] * probe.k))
    conus = Panel('conus', aea(29.5, 45.5, 37.5, -96), (M, M, W - 2 * M, ch), lon, lat, pred=is_conus)
    strip_y = M + ch + 40
    label_h, map_h = 36, 210
    H = strip_y + label_h + map_h + M
    panels, x = [conus], M
    gap = (W - 2 * M - sum(i[5] for i in INSETS)) / (len(INSETS) - 1)
    for pid, label, proj, pred, lf, w in INSETS:
        flon, flat = feature_points(topo, pred, lf)
        rect = (int(round(x)), strip_y + label_h, w, map_h)
        p = Panel(pid, proj, rect, flon, flat, label=label, pred=pred)
        p.frame = (int(round(x)), strip_y, w, label_h + map_h)
        panels.append(p)
        x += w + gap
    return W, H, panels


def sample_koppen_panel(p, lon, lat):
    lon0, lat0 = np.nanmin(lon) - 1, np.nanmin(lat) - 1
    lon1, lat1 = np.nanmax(lon) + 1, np.nanmax(lat) + 1
    if p.name == 'alaska':  # Aleutians cross 180°: sample both sides
        grids = [koppen_grid((-180, lat0, -129, lat1)), koppen_grid((170, lat0, 180, lat1))]
    else:
        grids = [koppen_grid((max(-180, lon0), lat0, min(180, lon1), lat1))]
    kv = np.full(lon.shape, np.nan, np.float32)
    for g in grids:
        kv = np.where(np.isnan(kv), g.sample(lon, lat), kv)
    return kv


def render_us(usda_grids, topo):
    W, H, panels = us_panels(topo)
    kclass = np.full((H, W), -1, np.int16)
    uclass = np.full((H, W), -1, np.int16)
    land = np.zeros((H, W), bool)
    lines = np.zeros((H, W), np.float32)
    frames = []
    for p in panels:
        rx, ry, rw, rh = p.rect
        lon, lat = p.lonlat_grid()
        kv = sample_koppen_panel(p, lon, lat)
        uv = usda_index(sample_usda(usda_grids, lon, lat))
        mine = rasterize(p, topo, p.pred)
        others = rasterize(p, topo, lambda k, pred=p.pred: not pred(k))
        # Real 1 km coastline, limited to this panel's own areas: near our polygons,
        # and never inside a neighbouring country's polygon.
        near = ndimage.binary_dilation(mine, iterations=8)
        m = ~np.isnan(kv) & near & ~(others & ~mine)
        kc = np.where(m, np.nan_to_num(kv, nan=1) - 1, -1).astype(np.int16)
        uvalid = (uv >= 0) & m
        uc = nearest_fill(uv, uvalid, m) if uvalid.any() else np.where(m, 26, -1)  # 26 = no USDA data
        kclass[ry:ry + rh, rx:rx + rw] = kc
        uclass[ry:ry + rh, rx:rx + rw] = np.where(m, uc, -1)
        land[ry:ry + rh, rx:rx + rw] = m
        lines += draw_internal_borders(p, topo, lambda a, b, *_ , pred=p.pred: pred(a) and pred(b), H, W, 1.0) \
            * np.pad(ndimage.binary_erosion(m, iterations=1), ((ry, H - ry - rh), (rx, W - rx - rw)))
        if p.label:
            fx, fy, fw, fh = p.frame
            frames.append({'id': p.name, 'label': p.label, 'x': fx / W, 'y': fy / H, 'w': fw / W, 'h': fh / H,
                           'usda': bool(uvalid.any())})
    lines = np.maximum(lines, outline(land))
    return W, H, panels, kclass, uclass, land, lines, frames


def render_world(usda_grids, topo):
    W = 1600
    proj = '+proj=eqearth +lon_0=0 +datum=WGS84 +units=m'
    edge_lon = np.concatenate([np.linspace(-180, 180, 721), np.full(300, 180), np.full(300, -180), [0, 0]])
    edge_lat = np.concatenate([np.full(721, 0), np.linspace(-57, 84, 300), np.linspace(-57, 84, 300), [84, -57]])
    probe = Panel('world', proj, (0, 0, W, 10000), edge_lon, edge_lat)
    H = int(math.ceil(probe.extent[1] * probe.k)) + 4
    p = Panel('world', proj, (0, 0, W, H), edge_lon, edge_lat, lat_min=-57, pred=lambda k: True)
    lon, lat = p.lonlat_grid()
    kv = koppen_grid(None, out_shape=(21600 // 4, 43200 // 4)).sample(lon, lat)
    land = ~np.isnan(kv)
    kclass = np.where(land, np.nan_to_num(kv, nan=1) - 1, -1).astype(np.int16)
    uv = usda_index(sample_usda(usda_grids, lon, lat))
    us = rasterize(p, topo, lambda k: k.startswith('US-') or k == 'Puerto Rico')
    us = ndimage.binary_dilation(us, iterations=2) & land
    uc = nearest_fill(uv, (uv >= 0) & land, us)
    uclass = np.where(land, np.where(uc >= 0, uc, 26), -1)
    borders = draw_internal_borders(p, topo, lambda a, b, aa, ab: aa != ab, H, W, 1.1)
    lines = np.maximum(borders * land, outline(land))
    return W, H, [p], kclass, uclass, land, lines, []


def usda_palette():
    pal = [(z['rgb'], z['rgb']) for z in USDA] + [(NODATA_BG, NODATA_MARK)]
    tex = ['none'] * 26 + ['diag-left']
    return pal, tex


def koppen_palette():
    return [(KSTYLE[g]['bg'], KSTYLE[g]['mark']) for g in KOPPEN], [KSTYLE[g]['texture'] for g in KOPPEN]


def check_cities(usda_grids):
    print('\nCity check (USDA 2023 / Köppen, Beck et al. 2023):')
    results = {}
    for view, cities in CITIES.items():
        for c in cities:
            t = float(sample_usda(usda_grids, np.array([c['lon']]), np.array([c['lat']]))[0])
            zone = USDA[int(usda_index(np.array([t]))[0])]['zone'] if not math.isnan(t) else None
            k = koppen_at(c['lon'], c['lat'])
            c['usda'], c['koppen'], c['tmin_f'] = zone, k, None if math.isnan(t) else round(t, 1)
            print(f"  {view:5} {c['name']:12} USDA {zone or '—':4} ({c['tmin_f']} °F)  Köppen {k}")
            results.setdefault((view, c['pair']), []).append(c)
    ok = True
    for (view, pair), cs in results.items():
        if view == 'us':
            same_usda = len({c['usda'] for c in cs}) == 1
            diff_k = len({c['koppen'] for c in cs}) == len(cs)
            print(f'  pair {pair}: same USDA zone={same_usda}, different Köppen={diff_k}')
            ok &= same_usda and diff_k
        else:
            med = all(c['koppen'] and c['koppen'].startswith('Cs') for c in cs)
            print(f'  Mediterranean twins all Cs*: {med}')
            ok &= med
    return ok


def main():
    usda_grids = load_usda()
    if not check_cities(usda_grids):
        print('\nA callout pair does not hold. Stopping before rendering.')
        sys.exit(2)
    topo = load_topology()
    kpal, ktex = koppen_palette()
    upal, utex = usda_palette()
    layout = {'credits': {
        'usda': 'Derived from USDA-ARS / Oregon State University PRISM 2023 Plant Hardiness Zone Map GIS data. Not the official USDA Plant Hardiness Zone Map.',
        'koppen': 'Beck et al. (2023), 1991–2020 Köppen-Geiger classification, 1 km, CC BY 4.0.',
        'boundaries': 'Natural Earth.'}}
    for view, fn in (('us', render_us), ('world', render_world)):
        print(f'\nRendering {view}…')
        W, H, panels, kclass, uclass, land, lines, frames = fn(usda_grids, topo)
        rgb, a = paint(kclass, kpal, ktex, H, W)
        save(compose(rgb, a, lines), f'{view}-koppen')
        rgb, a = paint(uclass, upal, utex, H, W)
        save(compose(rgb, a, lines), f'{view}-usda')
        markers = []
        for c in CITIES[view]:
            for p in panels:
                x, y = p.to_px(np.array([c['lon']]), np.array([c['lat']]))
                rx, ry, rw, rh = p.rect
                if rx <= x[0] <= rx + rw and ry <= y[0] <= ry + rh:
                    markers.append({k: c[k] for k in ('id', 'name', 'pair', 'usda', 'koppen')} | {'flip': c.get('flip', False)} |
                                   {'x': round(float(x[0]) / W, 5), 'y': round(float(y[0]) / H, 5)})
                    break
        layout[view] = {
            'width': W, 'height': H, 'insets': frames, 'markers': markers,
            'legend': {'usda': legend_usda(uclass), 'koppen': legend_koppen(kclass),
                       'usdaNoData': bool((uclass == 26).any())},
        }
    (OUT / 'layout.json').write_text(json.dumps(layout, indent=1, ensure_ascii=False))
    print('\nWrote', OUT / 'layout.json')


if __name__ == '__main__':
    main()
