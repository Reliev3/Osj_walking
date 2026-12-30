// Haversine distance in meters between [lng,lat] pairs.
export function distanceM(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Interpolate position at fraction t (0..1) along a LineString by arc length.
export function pointAlongLine(coords, t) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const d = distanceM(coords[i - 1], coords[i]);
    segs.push(d);
    total += d;
  }
  let target = Math.min(Math.max(t, 0), 1) * total;
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i] || i === segs.length - 1) {
      const f = segs[i] === 0 ? 0 : target / segs[i];
      const [x1, y1] = coords[i];
      const [x2, y2] = coords[i + 1];
      return { lngLat: [x1 + (x2 - x1) * f, y1 + (y2 - y1) * f], totalM: total, atM: t * total };
    }
    target -= segs[i];
  }
  return { lngLat: coords[coords.length - 1], totalM: total, atM: total };
}
