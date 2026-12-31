#!/usr/bin/env python3
"""Regenerate public/map/style-online.json from OpenFreeMap Positron,
recolored to the OSJ palette. Needs a browser-like UA (403 otherwise)."""
import json, urllib.request
req = urllib.request.Request('https://tiles.openfreemap.org/styles/positron',
                             headers={'User-Agent': 'Mozilla/5.0 osj-walking'})
s = json.load(urllib.request.urlopen(req))
s['sources'].pop('ne2_shaded', None)
s['layers'] = [l for l in s['layers'] if l.get('source') != 'ne2_shaded']
s['sources']['openmaptiles']['attribution'] = \
    'OpenFreeMap © OpenMapTiles © OpenStreetMap contributors'
s['name'] = 'OSJ Paper Online (OpenFreeMap Positron recolor)'
recolor = {
 'background': {'background-color': '#F0EDE6'}, 'park': {'fill-color': '#C9D6C0'},
 'water': {'fill-color': '#A8C3BC'}, 'landcover_wood': {'fill-color': '#B9C4B2'},
 'landuse_residential': {'fill-color': '#EDE8DC'},
 'building': {'fill-color': '#E0D8C6', 'fill-outline-color': '#D8D3C8'},
 'waterway': {'line-color': '#A8C3BC'}, 'highway_minor': {'line-color': '#FFFFFF'},
 'highway_path': {'line-color': '#E4DFD2'}, 'highway_major_inner': {'line-color': '#F3E3D3'},
 'highway_major_casing': {'line-color': '#D8A488'},
 'highway_motorway_inner': {'line-color': '#EBC9B0'},
 'highway_motorway_casing': {'line-color': '#B85C38'},
 'road_area_pier': {'fill-color': '#F0EDE6'}, 'road_pier': {'line-color': '#F0EDE6'},
}
for l in s['layers']:
    if l['id'] in recolor:
        l.setdefault('paint', {}).update(recolor[l['id']])
    p = l.get('paint') or {}
    if 'text-halo-color' in p:
        p['text-halo-color'] = '#F0EDE6'
json.dump(s, open('public/map/style-online.json', 'w'), indent=1)
print('wrote public/map/style-online.json', len(s['layers']), 'layers')
