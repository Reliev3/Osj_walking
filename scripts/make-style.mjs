// Generate public/map/style.json — Protomaps basemap layers recolored to the
// OSJ palette. Run: npm run style  (after npm install)
import { layers, namedFlavor } from '@protomaps/basemaps';
import { writeFileSync } from 'node:fs';

const flavor = {
  ...namedFlavor('light'),
  background: '#F0EDE6',
  earth: '#F0EDE6',
  water: '#A8C3BC',
  park: '#3A5A40',
  wood: '#3A5A40',
  scrub: '#B9C4B2',
  glacier: '#FFFFFF',
  sand: '#E8DFC8',
  beach: '#E8DFC8',
  aerodrome: '#E4DFD2',
  runway: '#D8D3C8',
  taxiway: '#D8D3C8',
  buildings: '#E0D8C6',
  school: '#E8DFC8',
  hospital: '#E8DFC8',
  industrial: '#E4DFD2',
  military: '#E4DFD2',
  pedestrian: '#EDE8DC',
  pier: '#D8D3C8',
  highway: '#B85C38',
  major: '#C97B57',
  minor_a: '#FFFFFF',
  minor_b: '#FFFFFF',
  link: '#D8A488',
  other: '#E4DFD2',
  railway: '#8A8578',
  boundaries: '#8A8578',
};

const style = {
  version: 8,
  name: 'OSJ Paper',
  glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
  sprite: 'https://protomaps.github.io/basemaps-assets/sprites/v4/light',
  sources: {
    protomaps: {
      type: 'vector',
      url: 'pmtiles://map/osj.pmtiles',
      attribution: '© OpenStreetMap contributors · Protomaps',
    },
  },
  layers: layers('protomaps', flavor, { lang: 'en' }),
};

writeFileSync(new URL('../public/map/style.json', import.meta.url), JSON.stringify(style, null, 2));
console.log('wrote public/map/style.json with', style.layers.length, 'layers');
