"""Build a USDA report layer offline with the pinned Protomaps PMTiles writer."""
import argparse
import hashlib
import io
import json
import math
import sys
from pathlib import Path
from zipfile import ZipFile



PINS = {
    'PMTiles': ('2a924423ca7db9a17157e5b17cb50437ac2c5f62', 'dc67fa63c81bb6442d52ae5164869470e1b01ae9f6119f9d582b306481b74179'),
    'maplibre-gl-js': ('ea43bac65df09c44fc3c7ba30ce0e86f630b9f3b', 'b2da7e924f2d4c402c744a7af98d95fd624c55f0adcc7d4fcdddebf0aa98d0ac'),
    'deck.gl': ('f18aa5712d95bfce2777ae2495d272ecafb6a4fc', '932d9b94ad3a772823743dd992591b2d78fa9ca3f366d75a6d3a1a17e49df394'),
}
REPORT = '9288a33e9834cd94e03c43c2743757c78347cf145d750f8980b86125d5902c9c'
# Interior text anchors, not statistical observations or county coordinates.
LABEL = {
    'CO': (-105.6, 39.0), 'IL': (-89.2, 40.2), 'IN': (-86.2, 39.9), 'IA': (-93.5, 42.0),
    'KS': (-98.4, 38.5), 'KY': (-84.9, 37.5), 'MI': (-84.9, 43.9), 'MN': (-94.4, 46.1),
    'MO': (-92.5, 38.4), 'NE': (-99.6, 41.5), 'NC': (-79.1, 35.5), 'ND': (-100.5, 47.4),
    'OH': (-82.8, 40.2), 'PA': (-77.7, 41), 'SD': (-100.3, 44.4), 'TN': (-86.1, 35.8),
    'TX': (-99.4, 31.4), 'WI': (-89.9, 44.6),
}
COLORS = ['#bf573b', '#f3aa74', '#d6ddd9', '#73d2b7', '#18826e']


def color(gap):
    return COLORS[0 if gap <= -10 else 1 if gap < 0 else 2 if gap == 0 else 3 if gap < 10 else 4]


def check(test, message):
    if not test:
        raise ValueError(message)


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def source(folder, repo):
    revision, expected = PINS[repo]
    path = folder / f'{repo}-{revision[:10]}.zip'
    check(sha(path) == expected, f'Unexpected archive for {repo}')
    return path, f'{repo}-{revision}/'


def asset(folder, repo, file, license_file='LICENSE'):
    path, base = source(folder, repo)
    with ZipFile(path) as z:
        return json.loads(z.read(base + file))['features'], z.read(base + license_file).decode('utf8')


def states(folder, report):
    check(sha(report) == REPORT, 'Expected the pinned Sigil USDA data.json')
    data = json.loads(report.read_bytes())
    rows = {s['state']: s for s in data['rows']}
    check(len(rows) == len(data['rows']) == 18, 'Expected 18 unique states')
    for r in rows.values():
        check(r['gap'] == r['current'] - r['average'] and r['change'] == r['current'] - r['priorWeek'], r['state'])
    boundaries, ml = asset(folder, 'maplibre-gl-js', 'docs/assets/us_states.geojson', 'LICENSE.txt')
    codes, deck = asset(folder, 'deck.gl', 'test/data/us-states.geo.json')
    lookup = {i['properties']['NAME']: i['properties'] for i in codes}
    shapes = {}
    for feature in boundaries:
        prop = feature['properties']
        name = prop['STATE_NAME']
        if name in ('Alaska', 'Hawaii', 'Puerto Rico', 'United States Virgin Islands', 'American Samoa',
                    'Guam', 'Commonwealth of the Northern Mariana Islands', 'District of Columbia'):
            continue
        check(name not in shapes and int(lookup[name]['STATE']) == int(prop['STATE_ID']), name)
        abbr = lookup[name]['STUSAB']
        geom = feature['geometry']
        polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
        check(all(len(poly) == 1 and poly[0][0] == poly[0][-1] for poly in polys), name)
        shapes[name] = (abbr, [p[0] for p in polys])
    check(len(shapes) == 48 and {shapes[n][0] for n in rows} == set(LABEL), 'Unmatched geography')
    return rows, shapes, ml, deck


def conic(lon, lat):
    # Spherical Albers equal area, with the standard parallels for the lower 48.
    a, b = math.radians(29.5), math.radians(45.5)
    n = (math.sin(a) + math.sin(b)) / 2
    c = math.cos(a)**2 + 2 * n * math.sin(a)
    rho = math.sqrt(c - 2*n*math.sin(math.radians(lat))) / n
    theta = n * math.radians(lon + 92)
    return rho*math.sin(theta), rho*math.cos(theta)


def svg(rows, shapes):
    points = [conic(*pt) for n in rows for poly in shapes[n][1] for pt in poly]
    x, y = zip(*points)
    scale = 720 / (max(x)-min(x))
    def project(pt):
        a, b = conic(*pt)
        return round((a-min(x))*scale+26, 2), round((b-min(y))*scale+26, 2)
    paths = []
    for name, (abbr, polys) in sorted(shapes.items()):
        x0, y0 = project(LABEL[abbr]) if name in rows else (0, 0)
        path = ''.join('M'+' '.join(f'{u},{v}' for u,v in map(project, p[:-1]))+'Z' for p in polys)
        paths.append(dict(state=name, code=abbr, x=x0, y=y0, path=path))
    return dict(width=772, height=round((max(y)-min(y))*scale)+52, colors=COLORS, states=paths)


def mercator(lon, lat):
    return (lon+180)/360, (1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2


def tiles(rows, shapes, dest, folder):
    # Site summaries reuse the map boundaries without rendering raster tiles.
    from PIL import Image, ImageDraw
    path, base = source(folder, 'PMTiles')
    with ZipFile(path) as z:
        license_text = z.read(base + 'LICENSE').decode('utf8')
    sys.path.insert(0, str(path) + '/' + base + 'python/pmtiles')
    from pmtiles import writer, reader, tile
    check(str(writer.__file__).startswith(str(path)), 'Source archive was not used')
    data = []
    coords = [pt for n in rows for poly in shapes[n][1] for pt in poly]
    lon, lat = zip(*coords)
    header = dict(tile_type=tile.TileType.PNG, tile_compression=tile.Compression.NONE, center_zoom=4,
                  min_lon_e7=round(min(lon)*1e7), min_lat_e7=round(min(lat)*1e7),
                  max_lon_e7=round(max(lon)*1e7), max_lat_e7=round(max(lat)*1e7))
    for z in range(2, 7):
        size = 256 << z
        # Draw once for the whole study area, eliminating tile-edge seams.
        def global_px(point):
            return tuple(u*size for u in mercator(*point))
        xs, ys = zip(*map(global_px, coords))
        left, top = int(min(xs)//256), int(min(ys)//256)
        w, h = int(max(xs)//256)-left+1, int(max(ys)//256)-top+1
        image = Image.new('RGBA', (w*512,h*512))
        draw = ImageDraw.Draw(image)
        for n, row in rows.items():
            for poly in shapes[n][1]:
                draw.polygon([(round(2*(x-left*256)),round(2*(y-top*256))) for x,y in map(global_px,poly)],
                             fill=color(row['gap']), outline='#152634', width=2)
        image = image.resize((w*256,h*256), Image.Resampling.LANCZOS)
        for i in range(w):
            for j in range(h):
                png = image.crop((i*256,j*256,(i+1)*256,(j+1)*256))
                if not png.getbbox():
                    continue
                buf = io.BytesIO()
                png.save(buf, format='PNG')
                data.append((tile.zxy_to_tileid(z,i+left,j+top),buf.getvalue()))
    meta = dict(name='Corn planting gap to 2019–23 average', attribution='USDA NASS · MapLibre example boundaries · deck.gl state codes',
                format='png', type='overlay', observation='2024-05-12', report_date='2024-05-13',
                units='percentage points', colors=COLORS, bins=['<=-10','-9 to -1','0','1 to 9','>=10'],
                states={shapes[k][0]:v['gap'] for k,v in rows.items()}, source_sha256=REPORT)
    with writer.write(dest) as archive:
        for tid, blob in sorted(data):
            archive.write_tile(tid,blob)
        archive.finalize(header,meta)
    source_reader = reader.Reader(reader.MemorySource(dest.read_bytes()))
    check(source_reader.metadata() == meta, 'Metadata round trip')
    for tid, blob in data:
        check(source_reader.get(*tile.tileid_to_zxy(tid)) == blob, 'Tile round trip')
    for n, row in rows.items():
        x,y = (p*64 for p in mercator(*LABEL[shapes[n][0]]))
        png = source_reader.get(6, int(x), int(y))
        with Image.open(io.BytesIO(png)) as img:
            rgba = img.getpixel((int((x%1)*256), int((y%1)*256)))
            check(bytes(rgba).hex() == color(row['gap'])[1:]+'ff', 'Incorrect fill '+n)
    return license_text, dict(tiles=len(data), zoom=[2,6], verified_centers=len(rows), sha256=sha(dest), metadata=meta)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--sources', type=Path, required=True)
    cli.add_argument('--report', type=Path, required=True)
    cli.add_argument('--out', type=Path, required=True, help='A new staging directory')
    args = cli.parse_args()
    rows, shapes, ml, deck = states(args.sources, args.report)
    args.out.mkdir(parents=True, exist_ok=False)
    pm, receipt = tiles(rows, shapes, args.out/'planting.pmtiles', args.sources)
    def save(filename, text):
        (args.out/filename).write_text(text,encoding='utf8',newline='\n')
    save('paths.json', json.dumps(svg(rows, shapes), separators=(',',':'))+'\n')
    save('licenses.txt', 'MapLibre GL JS\n'+ml+'\n\ndeck.gl\n'+deck+'\n\nProtomaps PMTiles\n'+pm)
    receipt['sources'] = PINS
    receipt['paths_sha256'] = sha(args.out/'paths.json')
    save('receipt.json', json.dumps(receipt, ensure_ascii=False, indent=2)+'\n')
    print('Verified',receipt['tiles'],'PMTiles PNG tiles and all 18 USDA state fills.')


if __name__ == '__main__':
    main()
