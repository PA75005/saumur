// Fond de carte dessiné par MapLibre GL (code libre pris sur GitHub, dossier lib/), avec nos couleurs. Il tourne, s'incline à plat et se dézoome jusqu'au monde.
// Données OpenStreetMap préparées par Protomaps, rangées en petits fichiers dans carte/ : on ne charge que ce qu'on regarde (voir outils/carte.md).
//   m, m4 : monde, zooms 0 à 4 ; f5, f6, f8 : France, zooms 5 à 10 ; r : autour des trois villes, 11 à 13 ; d : leurs bâtiments et leurs rues, 14 et 15.
// Ailleurs en France, les rues peuvent venir d'OpenFreeMap, un service extérieur : seulement si la personne le demande (rues détaillées).
const TEINTES = { terre: '#F5F0E6', eau: '#A5CFE8', parc: '#D9E7C0', bois: '#CFE0B4', bati: '#E4D3B4', bordBati: '#C9B48C', bord: '#CDBD9D', rue: '#FFFFFF', axe: '#FBE3A2', bordAxe: '#D9B25A', rapide: '#F7C46C', bordRapide: '#C98F2E', texte: '#3A3426', halo: '#FFFDF7' };
const FICHIERS_CARTE = new Map(); let CARTES = new Set(); // CARTES : liste des petits fichiers, data/carte.json
// Un petit fichier est chargé en une fois, au premier besoin : pas besoin que le serveur sache en envoyer des morceaux.
class FichierCarte {
  constructor(adresse) { this.adresse = adresse; }
  getKey() { return this.adresse; }
  async getBytes(debut, taille) {
    if (!this.octets) this.octets = fetch(this.adresse).then((r) => { if (!r.ok) throw new Error('carte ' + r.status); return r.arrayBuffer(); });
    try { return { data: (await this.octets).slice(debut, debut + taille) }; } catch (e) { this.octets = null; throw e; }
  }
}
function fichierDe(z, x, y) {
  if (z < 4) return 'm';
  const [lettre, base] = z === 4 ? ['m4', 2] : z === 5 ? ['f5', 5] : z < 8 ? ['f6', 6] : z < 11 ? ['f8', 8] : z < 14 ? ['r', 11] : ['d', 13];
  const nom = `${lettre}-${x >> (z - base)}-${y >> (z - base)}`;
  return CARTES.has(nom) ? nom : null;
}
const RIEN = () => ({ data: new ArrayBuffer(0) });
async function tuile(adresse) {
  const [z, x, y] = adresse.split('://')[1].split('/').map(Number), f = fichierDe(z, x, y); if (!f) return RIEN();
  if (!FICHIERS_CARTE.has(f)) FICHIERS_CARTE.set(f, new pmtiles.PMTiles(new FichierCarte(`carte/${f}.pmtiles`)));
  try { const t = await FICHIERS_CARTE.get(f).getZxy(z, x, y); return t ? { data: t.data } : RIEN(); } catch (e) { FICHIERS_CARTE.delete(f); throw e; } // coupure de réseau : on réessaiera
}
// Rues d'ailleurs : seulement là où l'appli n'a pas ses propres cartes.
let modeleRues = null;
async function tuileDehors(adresse, annule) {
  const [z, x, y] = adresse.split('://')[1].split('/').map(Number); if (fichierDe(z, x, y)) return RIEN();
  if (!modeleRues) modeleRues = fetch('https://tiles.openfreemap.org/planet').then((r) => r.json()).then((j) => j.tiles[0]).catch((e) => { modeleRues = null; throw e; });
  const r = await fetch((await modeleRues).replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: annule && annule.signal, referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error('rues ' + r.status);
  return { data: await r.arrayBuffer() };
}
// Lettres des noms : seules les plages latines sont embarquées, le reste rend une page vide plutôt qu'une erreur.
const PLAGES = ['0-255', '256-511', '8192-8447'];
async function lettres(adresse) {
  const [police, plage] = adresse.split('://')[1].split('/'); if (!PLAGES.includes(plage)) return RIEN();
  const r = await fetch(`lib/polices/${police}-${plage}.pbf`); return r.ok ? { data: await r.arrayBuffer() } : RIEN();
}

const Z = (base, paliers) => ['interpolate', ['exponential', base], ['zoom'], ...paliers.flat()];
const parmi = (champ, ...v) => ['in', ['get', champ], ['literal', v]];
const NOM_FR = ['coalesce', ['get', 'name:fr'], ['get', 'name']];
// Largeurs pensées pour marcher : rues blanches bordées, grands axes en jaune, comme en v0.5.
const PALIERS = { grand: [[5, 0.5], [9, 1], [13, 3], [15, 6], [17, 15], [19, 34]], rue: [[12, 0.4], [14, 1.6], [15, 3.4], [16, 6.5], [17, 11], [19, 28]] };
const largeur = (p, plus, petite) => Z(1.6, PALIERS[p].map(([z, l]) => [z, petite ? ['case', petite, l * 0.55 + plus, l + plus] : l + plus]));
const etiquette = (taille, couleur, police, plus) => ({ layout: Object.assign({ 'text-field': NOM_FR, 'text-font': [police || 'Medium'], 'text-size': taille, 'text-max-width': 8 }, plus), paint: { 'text-color': couleur || TEINTES.texte, 'text-halo-color': TEINTES.halo, 'text-halo-width': 1.6 } });

// Les mêmes dessins servent à la France (zooms 0 à 10) et aux villes (11 à 15) ; la ville recouvre la France, déjà opaque.
function dessins(source, prefixe, minzoom) {
  const c = (id, type, couche, plus) => Object.assign({ id: prefixe + id, type, source, 'source-layer': couche }, minzoom ? { minzoom } : {}, plus);
  const trait = (id, filtre, couleur, l, mz, plus) => c(id, 'line', 'roads', { filter: ['all', filtre, ['!=', ['get', 'is_tunnel'], true]], minzoom: Math.max(mz, minzoom || 0), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: Object.assign({ 'line-color': couleur, 'line-width': l }, plus) });
  const mineure = parmi('kind', 'minor_road', 'other'), service = ['any', ['==', ['get', 'kind_detail'], 'service'], ['==', ['get', 'kind'], 'other']], axe = ['==', ['get', 'kind'], 'major_road'], rapide = ['==', ['get', 'kind'], 'highway'];
  const surface = ['==', ['geometry-type'], 'Polygon'];
  const fonds = [
    c('terre', 'fill', 'earth', { filter: surface, paint: { 'fill-color': TEINTES.terre } }),
    c('sols', 'fill', 'landcover', { paint: { 'fill-color': ['match', ['get', 'kind'], 'forest', '#D3E2B9', 'grassland', '#E6ECCF', 'scrub', '#E2E8CB', 'glacier', '#FFFFFF', 'urban_area', '#EFE8DA', 'barren', '#F1E9D6', '#F1EEDA'] } }),
    c('usages', 'fill', 'landuse', { filter: ['all', surface, parmi('kind', 'park', 'garden', 'golf_course', 'grass', 'grassland', 'recreation_ground', 'cemetery', 'national_park', 'nature_reserve', 'protected_area', 'zoo', 'pitch', 'playground', 'forest', 'wood', 'scrub', 'orchard', 'beach', 'sand', 'hospital', 'school', 'university', 'college', 'industrial', 'railway', 'military', 'pedestrian', 'aerodrome', 'glacier')],
      paint: { 'fill-color': ['match', ['get', 'kind'], ['forest', 'wood'], TEINTES.bois, ['national_park', 'nature_reserve', 'protected_area'], '#E6ECCF', ['scrub', 'orchard'], '#DDE6C6', ['beach', 'sand'], '#F1E4BE', 'hospital', '#F3DEDA', ['school', 'university', 'college'], '#EFE3D3', ['industrial', 'railway'], '#ECE6DC', 'military', '#EAE3D6', 'pedestrian', '#F0E8D8', 'aerodrome', '#E7E6E2', 'glacier', '#FFFFFF', TEINTES.parc] } }),
    c('eau', 'fill', 'water', { filter: surface, paint: { 'fill-color': TEINTES.eau } }),
    c('rivieres', 'line', 'water', { filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': TEINTES.eau, 'line-width': Z(1.6, [[8, 0.6], [12, 1.2], [16, 4]]) } }),
    trait('chemins', ['==', ['get', 'kind'], 'path'], '#A89878', ['step', ['zoom'], 1.2, 17, 1.8], 15, { 'line-dasharray': [3, 2] }),
    trait('rails', ['==', ['get', 'kind'], 'rail'], '#8D8A86', ['step', ['zoom'], 0.8, 13, 1.2, 15, 2], 9),
    trait('rues-bord', mineure, TEINTES.bord, largeur('rue', 1.8, service), 13), trait('axes-bord', axe, TEINTES.bordAxe, largeur('grand', 2), 11), trait('rapides-bord', rapide, TEINTES.bordRapide, largeur('grand', 2.4), 9),
    trait('rues', mineure, TEINTES.rue, largeur('rue', 0, service), 12), trait('axes', axe, TEINTES.axe, largeur('grand', 0), 8), trait('rapides', rapide, TEINTES.rapide, largeur('grand', 0), 5),
    c('batiments', 'fill', 'buildings', { filter: surface, minzoom: 14, paint: { 'fill-color': TEINTES.bati, 'fill-outline-color': TEINTES.bordBati } }),
    c('frontieres', 'line', 'boundaries', { filter: parmi('kind', 'country', 'region'), paint: { 'line-color': '#A8987A', 'line-width': ['match', ['get', 'kind'], 'country', 1.6, 0.8], 'line-dasharray': [4, 2] } }),
  ];
  const place = (id, filtre, taille, mz, xz, couleur, police, plus) => c(id, 'symbol', 'places', Object.assign({ filter: filtre, minzoom: Math.max(mz, minzoom || 0), maxzoom: xz }, etiquette(taille, couleur, police, Object.assign({ 'symbol-sort-key': ['-', 0, ['to-number', ['get', 'population_rank'], 0]] }, plus))));
  const rang = (n) => ['all', ['==', ['get', 'kind'], 'locality'], ['>=', ['to-number', ['get', 'population_rank'], 0], n]];
  const noms = [
    c('nom-eau', 'symbol', 'water', Object.assign({ filter: ['==', ['geometry-type'], 'Point'] }, etiquette(12, '#2F6E95', 'Italic'))),
    c('nom-riviere', 'symbol', 'water', Object.assign({ filter: ['==', ['geometry-type'], 'LineString'], minzoom: 13 }, etiquette(12, '#2F6E95', 'Italic', { 'symbol-placement': 'line' }))),
    c('nom-rue', 'symbol', 'roads', Object.assign({ filter: parmi('kind', 'minor_road', 'path'), minzoom: 15 }, etiquette(['step', ['zoom'], 12, 17, 13], null, 'Regular', { 'symbol-placement': 'line', 'symbol-spacing': 260, 'text-max-angle': 38 }))),
    c('nom-axe', 'symbol', 'roads', Object.assign({ filter: parmi('kind', 'major_road', 'highway'), minzoom: 14 }, etiquette(['step', ['zoom'], 12, 16, 13], null, 'Medium', { 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-max-angle': 38 }))),
    place('quartier', parmi('kind', 'neighbourhood', 'macrohood'), 12, 13, 16, '#6C5B3E', 'Medium'),
    place('village', ['==', ['get', 'kind'], 'locality'], 12, 10, 15, null, 'Regular'), place('bourg', rang(6), 13, 8, 15), place('ville', rang(9), Z(1, [[5, 12], [10, 17]]), 5, 14), place('capitale', rang(12), Z(1, [[3, 11], [10, 21]]), 3, 14),
    place('pays', ['==', ['get', 'kind'], 'country'], Z(1, [[2, 11], [6, 16]]), 1, 7, '#8A7F6B', 'Medium', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.12 }),
  ];
  return [fonds, noms];
}
// Même rendu avec les données d'OpenFreeMap, rangées autrement (modèle OpenMapTiles).
function dessinsDehors() {
  const c = (id, type, couche, plus) => Object.assign({ id: 'x-' + id, type, source: 'dehors', 'source-layer': couche, minzoom: 11 }, plus);
  const trait = (id, classes, couleur, l, mz, plus) => c(id, 'line', 'transportation', { filter: ['all', parmi('class', ...classes), ['!=', ['get', 'brunnel'], 'tunnel']], minzoom: mz, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: Object.assign({ 'line-color': couleur, 'line-width': l }, plus) });
  const mineures = ['minor', 'service', 'track', 'busway', 'raceway'], axes = ['primary', 'secondary', 'tertiary', 'trunk'], service = parmi('class', 'service', 'track');
  return [[
    c('sols', 'fill', 'landcover', { paint: { 'fill-color': ['match', ['get', 'class'], 'wood', TEINTES.bois, 'sand', '#F1E4BE', 'grass', TEINTES.parc, 'ice', '#FFFFFF', '#F1EEDA'] } }),
    c('usages', 'fill', 'landuse', { filter: parmi('class', 'cemetery', 'hospital', 'school', 'university', 'industrial', 'military', 'pitch', 'park'), paint: { 'fill-color': ['match', ['get', 'class'], 'hospital', '#F3DEDA', ['school', 'university'], '#EFE3D3', ['industrial', 'military'], '#ECE6DC', TEINTES.parc] } }),
    c('eau', 'fill', 'water', { paint: { 'fill-color': TEINTES.eau } }), c('rivieres', 'line', 'waterway', { paint: { 'line-color': TEINTES.eau, 'line-width': Z(1.6, [[11, 1], [16, 4]]) } }),
    trait('chemins', ['path'], '#A89878', 1.4, 15, { 'line-dasharray': [3, 2] }), trait('rails', ['rail'], '#8D8A86', ['step', ['zoom'], 0.8, 13, 1.2, 15, 2], 11),
    trait('rues-bord', mineures, TEINTES.bord, largeur('rue', 1.8, service), 13), trait('axes-bord', axes, TEINTES.bordAxe, largeur('grand', 2), 11), trait('rapides-bord', ['motorway'], TEINTES.bordRapide, largeur('grand', 2.4), 11),
    trait('rues', mineures, TEINTES.rue, largeur('rue', 0, service), 12), trait('axes', axes, TEINTES.axe, largeur('grand', 0), 11), trait('rapides', ['motorway'], TEINTES.rapide, largeur('grand', 0), 11),
    c('batiments', 'fill', 'building', { minzoom: 14, paint: { 'fill-color': TEINTES.bati, 'fill-outline-color': TEINTES.bordBati } }),
  ], [
    c('nom-rue', 'symbol', 'transportation_name', Object.assign({ minzoom: 14 }, etiquette(12, null, 'Regular', { 'symbol-placement': 'line', 'symbol-spacing': 280, 'text-max-angle': 38 }))),
    c('quartier', 'symbol', 'place', Object.assign({ filter: parmi('class', 'suburb', 'quarter', 'neighbourhood', 'hamlet'), minzoom: 13, maxzoom: 16 }, etiquette(12, '#6C5B3E'))),
    c('ville', 'symbol', 'place', Object.assign({ filter: parmi('class', 'city', 'town', 'village'), maxzoom: 15 }, etiquette(['match', ['get', 'class'], 'city', 18, 'town', 15, 13]))),
  ]];
}
function styleCarte() {
  maplibregl.addProtocol('cases', (p) => tuile(p.url)); maplibregl.addProtocol('dehors', (p, a) => tuileDehors(p.url, a)); maplibregl.addProtocol('police', (p) => lettres(p.url));
  const attribution = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, Protomaps, IGN, ministère de la Culture';
  const [ff, fn] = dessins('france', 'f-'), [vf, vn] = dessins('ville', 'v-', 11);
  return { version: 8, glyphs: 'police://{fontstack}/{range}', sources: { france: { type: 'vector', tiles: ['cases://{z}/{x}/{y}'], minzoom: 0, maxzoom: 10, attribution }, ville: { type: 'vector', tiles: ['cases://{z}/{x}/{y}'], minzoom: 11, maxzoom: 15 } },
    layers: [{ id: 'fond', type: 'background', paint: { 'background-color': TEINTES.terre } }, ...ff, ...vf, ...fn, ...vn] };
}
// Vrai quand l'endroit regardé n'a pas de rues dans l'appli.
const horsVilles = (lat, lon) => { const n = 2 ** 14, r = (lat * Math.PI) / 180; return !fichierDe(14, Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)); };
function ruesDehors(map) {
  if (map.getSource('dehors')) return;
  const [ff, fn] = dessins('france', 'f-'), [xf, xn] = dessinsDehors();
  map.addSource('dehors', { type: 'vector', tiles: ['dehors://{z}/{x}/{y}'], minzoom: 11, maxzoom: 14, attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © OpenMapTiles' });
  // De près, le tracé simplifié de la France s'efface devant ces rues ; la terre reste.
  [...ff, ...fn].forEach((l) => { if (l.id !== 'f-terre' && (l.minzoom || 0) < 11) map.setLayerZoomRange(l.id, l.minzoom || 0, Math.min(l.maxzoom || 24, 11)); });
  xf.forEach((l) => map.addLayer(l, 'v-terre')); xn.forEach((l) => map.addLayer(l, 'v-nom-eau'));
}
