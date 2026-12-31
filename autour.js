// Autour de toi : position du téléphone, carte qui tourne et se dézoome, liste des lieux de l'endroit regardé.
// Carte : MapLibre GL (dossier lib/), dessinée par fond.js. Aucune ville à choisir : la liste suit la personne, ou la carte quand elle regarde ailleurs.
// La position reste dans le téléphone : aucune adresse ne la reçoit.
const LIEUX_FILTRES = [['tout', 'Tout'], ['chercher', 'Pas encore trouvés'], ['fiches', 'Fiches complètes'], ['grands', 'Incontournables'], ['eglises', 'Églises et cultes'], ['chateaux', 'Châteaux et demeures'], ['visites', 'Musées et visites'], ['jardins', 'Parcs et jardins'], ['anciens', 'Vestiges anciens'], ['ville', 'En ville'], ['memoire', 'Mémoire et art']];
const FRANCE = { centre: [46.6, 2.4], zoom: 4.7 }, ZOOM_LIEUX = 9.5; // en dessous de ce zoom, une pastille par ville
const ZOOM_MOI = 16, ZOOM_LARGE = 14; // vue « autour de moi » ; plus large si la position est imprécise, ou si l'on n'a pas les rues de l'endroit
let VILLES = []; // data/villes.json : centre et portée de chaque ville
const A = { lieux: [], index: new Map(), centre: FRANCE.centre, etat: 'inconnue', pos: null, precision: 0, filtre: 'tout', montres: 20, map: null, boite: null, vise: null, suivre: true, ouverture: true, flou: false, pleine: false, cap: null, tourner: false };
const NOM = (document.querySelector('meta[name="application-name"]') || {}).content || document.title; // le nom de l'appli, écrit par outils/nom.py
const SITE = 'https://pa75005.github.io/saumur/'; // adresse web de l'appli, proposée depuis la page Claude où la position est interdite
const lieuParId = (id) => A.index.get(id);
const enAvant = (l) => !!(l.fiche || l.grand); // épingle dorée
const memo = (cle, v) => { try { if (v === undefined) return localStorage.getItem('saumur.' + cle); localStorage.setItem('saumur.' + cle, v); } catch (e) { /* stockage refusé : sans effet */ } return null; };

function metres(a, b) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r), y = (b[0] - a[0]) * r;
  return Math.hypot(x, y) * 6371000;
}
const enClair = (m) => (m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toLocaleString('fr-FR', { maximumFractionDigits: m < 9950 ? 1 : 0 }) + ' km');
const villePres = (pt) => VILLES.map((v) => [metres(pt, v.centre), v]).filter(([d, v]) => d <= v.portee_km * 1000).sort((a, b) => a[0] - b[0]).map((x) => x[1])[0] || null;
const auCentre = () => { if (!A.map) return A.centre; const c = A.map.getCenter(); return [c.lat, c.lng]; };
// Tant que la personne est visible sur la carte, on parle d'elle ; si elle regarde ailleurs, on parle de l'endroit regardé.
const regardeAilleurs = () => !A.pos || (!!A.map && !A.map.getBounds().contains([A.pos[1], A.pos[0]]));
const repere = () => (regardeAilleurs() ? auCentre() : A.pos);
const villeIci = () => villePres(repere());
const distance = (l) => metres(repere(), [l.lat, l.lon]);
const garde = (l) => A.filtre === 'tout' || (A.filtre === 'chercher' ? !Carnet.meilleure(l.id) : A.filtre === 'fiches' ? l.fiche : A.filtre === 'grands' ? l.grand : l.famille === A.filtre);
const adresseLieu = (l) => (l.fiche ? 'lieu-' : 'pres-') + l.id;
const itineraire = (l) => el('a', { class: 'btn ghost', target: '_blank', rel: 'noopener', href: `https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lon}&travelmode=walking`, text: 'Y aller à pied' });
const phraseDistance = (l) => (A.pos ? 'À ' + enClair(metres(A.pos, [l.lat, l.lon])) + ' de toi, à vol d’oiseau' : VILLES.find((v) => v.id === l.v).nom);

/* ---------- lieux : les trois listes sont chargées ensemble, la carte n'attend pas ---------- */
async function chargerLieux(premiere) {
  const faits = await Promise.all(VILLES.map(async (v) => {
    const d = await fetch(`data/lieux/${v.id}.json?v=0.15`).then((r) => { if (!r.ok) throw new Error(v.id); return r.json(); }).catch(() => null);
    if (!d) return false;
    d.lieux.forEach((l) => { l.v = v.id; A.index.set(l.id, l); }); v.nombre = d.lieux.length; v.connus = d.connus || [];
    return true;
  }));
  A.lieux = [...A.index.values()]; A.manque = faits.some((x) => !x);
  if (!premiere) { majEpingles(); majAccueil(); }
}

/* ---------- position ---------- */
const positionInterdite = () => dansClaude || !navigator.geolocation || !!(document.featurePolicy && !document.featurePolicy.allowsFeature('geolocation'));
let veille = null;
const arreterVeille = () => { if (veille !== null) navigator.geolocation.clearWatch(veille); veille = null; };
function lancerVeille() {
  arreterVeille();
  veille = navigator.geolocation.watchPosition((p) => { if (A.etat !== 'manuelle') placerMoi(p.coords.latitude, p.coords.longitude, p.coords.accuracy, 'ok'); }, (err) => {
    if (A.etat === 'manuelle') return;
    // Coupure passagère du GPS : on garde la dernière position connue et on relance.
    if (err.code !== 1 && A.pos && A.etat === 'ok') { setTimeout(() => { if (A.etat === 'ok' && !document.hidden) lancerVeille(); }, 4000); return; }
    if (err.code === 1) { memo('position', 'non'); memo('moi', ''); }
    A.etat = err.code === 1 ? 'refusee' : 'introuvable'; A.pos = null; arreterVeille(); majMoi(); majAccueil();
    if (A.demande) { A.demande = false; dire(err.code === 1 ? 'Ton téléphone refuse la position. Autorise-la pour ce site dans les réglages du navigateur.' : 'Position introuvable pour le moment. Réessaie dehors ou près d’une fenêtre.'); }
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
}
const doux = () => !matchMedia('(prefers-reduced-motion:reduce)').matches;
const zoomSur = (pt) => (horsVilles(...pt) && (dansClaude || memo('rues') !== 'oui') ? ZOOM_LARGE : ZOOM_MOI);
// Ramène la carte sur la personne, de près. Sert à l'ouverture, au retour dans l'appli et au bouton « Revenir à moi ».
function versMoi(anime) {
  if (!A.map || !A.pos) return;
  A.suivre = A.etat === 'ok'; A.ouverture = false; A.flou = A.precision > 800; fermerBulle();
  const z = A.map.getZoom(), vue = { center: [A.pos[1], A.pos[0]], zoom: A.flou ? ZOOM_LARGE : Math.max(z, zoomSur(A.pos)) };
  if (!anime || !doux()) A.map.jumpTo(vue); else if (z < 12 || metres(auCentre(), A.pos) > 5000) A.map.flyTo({ ...vue, duration: 1400 }); else A.map.easeTo({ ...vue, duration: 600 });
}
// « Perdu » : la personne est hors de la carte, ou la carte est trop dézoomée pour voir ses rues.
const perdu = () => !!(A.map && A.pos) && (regardeAilleurs() || A.map.getZoom() < 13.5);
function majCible() {
  const b = A.boite && A.boite.querySelector('.cible'); if (!b) return;
  const cherche = A.etat === 'cherche', texte = perdu() ? 'Revenir à moi' : !A.pos && !cherche ? 'Me trouver' : '';
  b.hidden = positionInterdite() && !A.pos;
  b.classList.toggle('cherche', cherche); b.classList.toggle('sur-moi', !!A.pos && A.suivre && !texte);
  if (b.lastChild.textContent !== texte) b.lastChild.textContent = texte;
  b.setAttribute('aria-label', cherche ? 'Je cherche ta position' : A.pos ? 'Revenir à moi' : 'Me trouver sur la carte');
}
function toucherCible() {
  if (A.pos) { versMoi(true); majCible(); return; }
  A.demande = true; chercher();
}
function placerMoi(lat, lon, precision, etat) {
  const avant = A.pos, premiere = !avant || A.etat !== etat;
  A.pos = [lat, lon]; A.precision = precision; A.etat = etat; A.quandPos = Date.now(); majMoi();
  if (etat === 'ok') { memo('position', 'oui'); memo('moi', JSON.stringify([+lat.toFixed(5), +lon.toFixed(5)])); }
  // À l'ouverture, la première position ramène toujours la carte sur la personne, même si un doigt l'a déjà bougée.
  // Ensuite la carte suit, tant qu'on ne l'a pas déplacée.
  if (A.map && ((premiere && (A.ouverture || A.suivre)) || (A.flou && A.suivre && precision <= 800))) versMoi(false);
  else if (A.map && A.suivre && route().vue === 'accueil' && !A.map.isZooming()) A.map.easeTo({ center: [lon, lat], duration: 600 });
  majCible();
  // On ne reclasse la liste qu'après un vrai déplacement, pour qu'elle ne bouge pas sous le doigt.
  if (premiere || !A.classeDepuis || metres(A.classeDepuis, repere()) > 15) majAccueil(); else majEtat();
  if (premiere && route().vue === 'carnet') rendre(); // la ville où l'on est passe devant
}
function chercher() {
  if (positionInterdite()) { A.etat = 'interdite'; majEtat(); return; }
  if (A.etat === 'manuelle') { A.pos = null; majMoi(); }
  A.etat = 'cherche'; A.suivre = A.ouverture = true; majEtat(); lancerVeille();
  // Une position rapide, même approximative, pendant que le GPS cherche mieux.
  navigator.geolocation.getCurrentPosition((p) => { if (A.etat === 'cherche') placerMoi(p.coords.latitude, p.coords.longitude, p.coords.accuracy, 'ok'); }, () => {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
}
// Demandée à chaque ouverture, puisque l'appli commence autour de la personne ; plus jamais d'office après un refus (le bouton reste).
// « tot » : avant l'affichage des fiches, seulement si elle est déjà permise, pour que rien ne s'ouvre sur un écran vide.
async function positionAuDepart(tot) {
  if (positionInterdite()) { A.etat = 'interdite'; majEtat(); return; }
  const p = navigator.permissions ? await navigator.permissions.query({ name: 'geolocation' }).catch(() => null) : null, permis = !!p && p.state === 'granted';
  if (A.etat !== 'inconnue' || (tot && !permis)) return;
  if (permis || (memo('position') !== 'non' && !(p && p.state === 'denied'))) chercher();
  else { A.etat = p && p.state === 'denied' ? 'refusee' : 'inconnue'; majEtat(); }
}
// Écran éteint ou autre appli : on coupe le GPS pour la batterie, on le reprend au retour.
// Après plus de deux minutes d'absence, c'est une nouvelle ouverture : la carte repart de la personne.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { A.partiA = Date.now(); if (A.etat === 'ok') arreterVeille(); return; }
  const revient = !!A.partiA && Date.now() - A.partiA > 120000;
  if (revient && A.pos && route().vue === 'accueil') versMoi(false);
  if (A.etat === 'ok') lancerVeille(); else if (revient && A.etat === 'introuvable') chercher();
});
function meMettreIci(lat, lon) { arreterVeille(); fermerBulle(); A.suivre = A.ouverture = false; placerMoi(lat, lon, 0, 'manuelle'); }
function majMoi() {
  if (!A.map) return;
  if (!A.pos) { if (A.moi) { A.moi.remove(); A.moi = null; } return; }
  if (!A.moi) { const e = el('div', { class: 'moi', role: 'img', 'aria-label': 'Ta position' }, el('i')); A.moi = new maplibregl.Marker({ element: e, rotationAlignment: 'map' }); }
  A.moi.setLngLat([A.pos[1], A.pos[0]]).addTo(A.map);
  A.moi.getElement().classList.toggle('oriente', A.cap !== null); if (A.cap !== null) A.moi.setRotation(A.cap);
}

/* ---------- boussole du téléphone : la carte peut tourner avec la personne ---------- */
function ecouterCap(e) {
  const cap = typeof e.webkitCompassHeading === 'number' ? e.webkitCompassHeading : e.absolute && e.alpha !== null ? 360 - e.alpha : null;
  if (cap === null) return;
  A.cap = (cap + ((screen.orientation && screen.orientation.angle) || 0)) % 360; majMoi();
  if (A.tourner && !(A.capVu > performance.now() - 120)) { A.capVu = performance.now(); A.map.easeTo({ bearing: A.cap, duration: 180, easing: (t) => t }); }
}
let ecoute = false;
async function suivreBoussole() {
  const D = window.DeviceOrientationEvent; if (!D) return false;
  if (D.requestPermission && (await D.requestPermission().catch(() => 'denied')) !== 'granted') return false;
  if (!ecoute) { ecoute = true; addEventListener('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation', ecouterCap); }
  if (A.cap === null) await new Promise((ok) => setTimeout(ok, 700));
  return A.cap !== null;
}
// Un appui remet le nord en haut ; un second fait tourner la carte avec le téléphone.
async function toucherBoussole() {
  if (A.tourner || Math.abs(A.map.getBearing()) > 0.5) { A.tourner = false; A.map.easeTo({ bearing: 0, duration: 400 }); majBoussole(); return; }
  if (await suivreBoussole()) { A.tourner = true; dire('La carte tourne avec toi. Touche la boussole pour remettre le nord en haut.'); } else dire('Tourne la carte avec deux doigts. La boussole remet le nord en haut.');
  majBoussole();
}
function majBoussole() {
  const b = A.boite && A.boite.querySelector('.boussole'); if (!b) return;
  b.firstChild.style.transform = `rotate(${-A.map.getBearing()}deg)`; b.setAttribute('aria-pressed', String(A.tourner));
  b.setAttribute('aria-label', A.tourner || Math.abs(A.map.getBearing()) > 0.5 ? 'Remettre le nord en haut' : 'Faire tourner la carte avec le téléphone');
}
let messageA = 0;
function dire(t) { const m = A.boite.querySelector('.message'); m.textContent = t; m.hidden = false; clearTimeout(messageA); messageA = setTimeout(() => { m.hidden = true; }, 4500); }

/* ---------- carte ---------- */
const svg = (d, plus) => { const t = document.createElement('template'); t.innerHTML = `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`; if (plus) t.content.firstChild.setAttribute('class', plus); return t.content.firstChild; };
const ICONES = { agrandir: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>', reduire: '<path d="M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5"/>', aiguille: '<path d="M12 2l4.5 10h-9z" fill="#C8371E" stroke="#C8371E"/><path d="M12 22l4.5-10h-9z" fill="#8A93A8" stroke="#8A93A8"/>', plus: '<path d="M12 5v14M5 12h14"/>', moins: '<path d="M5 12h14"/>' };
// Pastilles dessinées une fois, à la définition de l'écran : ordinaire, incontournable, trouvée, brillante.
function pastille(k) {
  const or = k.startsWith('or'), trouve = k.endsWith('-t'), c = document.createElement('canvas'), n = c.width = c.height = 96, x = c.getContext('2d'), m = n / 2, r = k === 'brillante' ? 38 : or ? 37 : trouve ? 31 : 23;
  x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 8; x.shadowOffsetY = 3; x.fillStyle = '#fff'; x.beginPath(); x.arc(m, m, r + 7, 0, 7); x.fill(); x.shadowColor = 'transparent';
  if (k === 'brillante') { const g = x.createLinearGradient(m - r, m - r, m + r, m + r); [['0', '#FF8FB1'], ['.3', '#F2B84B'], ['.55', '#6FD3B5'], ['.8', '#6FA8FF'], ['1', '#C48BFF']].forEach(([p, t]) => g.addColorStop(+p, t)); x.fillStyle = g; } else x.fillStyle = or ? '#F2B84B' : '#2A3450';
  x.beginPath(); x.arc(m, m, r, 0, 7); x.fill();
  if (k === 'brillante') { x.fillStyle = '#fff'; x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? 11 : 25; x.lineTo(m + q * Math.cos(a), m + q * Math.sin(a)); } x.fill(); } else if (trouve) { x.strokeStyle = or ? '#1B1300' : '#F2B84B'; x.lineWidth = 9; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.moveTo(m - 14, m + 1); x.lineTo(m - 4, m + 12); x.lineTo(m + 15, m - 11); x.stroke(); }
  return x.getImageData(0, 0, n, n);
}
const iconeDe = (l) => { const p = Carnet.meilleure(l.id); return p ? (p.evt ? 'brillante' : enAvant(l) ? 'or-t' : 'lieu-t') : enAvant(l) ? 'or' : 'lieu'; };
const points = (L) => ({ type: 'FeatureCollection', features: L.map((l) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [l.lon, l.lat] }, properties: { id: l.id, nom: l.nom, icone: iconeDe(l) } })) });
const bulle = (l) => el('div', { class: 'bulle' }, el('b', { text: l.nom }), el('div', { class: 'small', text: [l.type, A.pos ? 'à ' + enClair(metres(A.pos, [l.lat, l.lon])) : ''].filter(Boolean).join(' · ') }), el('button', { class: 'btn', onclick: () => aller(adresseLieu(l)), text: 'Ouvrir la fiche' }));
const fermerBulle = () => { if (A.bulle) A.bulle.remove(); A.bulle = null; };
function ouvrirBulle(lon, lat, contenu, decale) { fermerBulle(); A.bulle = new maplibregl.Popup({ closeButton: false, maxWidth: '240px', offset: decale || 0 }).setLngLat([lon, lat]).setDOMContent(contenu).addTo(A.map); }
function creerCarte() {
  A.boite = el('div', { id: 'carte', role: 'region', 'aria-label': 'Carte des lieux' });
  const toile = el('div', { class: 'toile' }); A.boite.append(toile);
  // On commence là où la personne était la dernière fois, de près, en attendant sa position. Sans position connue : la dernière vue, sinon la France.
  const lu = (cle, n) => { try { const v = JSON.parse(memo(cle)); return Array.isArray(v) && v.length === n && v.every(Number.isFinite) ? v : null; } catch (e) { return null; } };
  const moi = positionInterdite() ? null : lu('moi', 2), [lat, lon, zoom] = moi ? [...moi, zoomSur(moi)] : lu('vue', 3) || [...FRANCE.centre, FRANCE.zoom]; A.centre = [lat, lon];
  let map;
  try { map = new maplibregl.Map({ container: toile, style: styleCarte(), center: [lon, lat], zoom, minZoom: 1.5, maxZoom: 19.5, maxPitch: 0, pitchWithRotate: false, touchPitch: false, renderWorldCopies: true, attributionControl: false, fadeDuration: 150, locale: { 'Map.Title': 'Carte' } }); }
  catch (e) { A.boite.className = 'sans'; A.boite.replaceChildren(el('p', { class: 'mute', text: 'La carte ne peut pas s’afficher sur cet appareil. La liste des lieux reste là.' })); return; }
  A.map = map;
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left'); map.addControl(new maplibregl.ScaleControl({ maxWidth: 90 }), 'bottom-left');
  map.on('error', (e) => { if (window.TEST) console.warn('carte', e.error && e.error.message); }); // un morceau de carte manque (hors réseau) : le reste s'affiche
  const bouton = (classe, nom, icone, f) => el('button', { class: 'outil ' + classe, 'aria-label': nom, title: nom, onclick: f }, svg(ICONES[icone]));
  A.boite.append(
    el('div', { class: 'outils haut' }, bouton('pleine', 'Agrandir la carte', 'agrandir', () => pleinEcran(!A.pleine)), bouton('boussole', 'Boussole', 'aiguille', toucherBoussole)),
    el('div', { class: 'outils bas' }, bouton('zoom', 'Zoomer', 'plus', () => map.zoomIn()), bouton('zoom', 'Dézoomer', 'moins', () => map.zoomOut()),
      el('button', { class: 'outil cible', onclick: toucherCible }, el('i', { 'aria-hidden': 'true' }), el('span', {}))),
    el('div', { class: 'blason-carte' }), el('div', { class: 'message', role: 'status', hidden: true }), el('div', { class: 'rues' }));
  map.on('dragstart', () => { A.suivre = false; }); map.on('move', majCible); map.on('zoomstart', (e) => { if (e.originalEvent) A.flou = false; });
  map.on('rotate', () => majBoussole()); map.on('rotatestart', (e) => { if (e.originalEvent) { A.tourner = false; majBoussole(); } });
  map.on('moveend', () => { const c = map.getCenter(); A.centre = [c.lat, c.lng]; memo('vue', JSON.stringify([+c.lat.toFixed(5), +c.lng.toFixed(5), +map.getZoom().toFixed(2)])); clearTimeout(A.attente); A.attente = setTimeout(regardChange, 180); });
  map.on('load', () => {
    ['lieu', 'or', 'lieu-t', 'or-t', 'brillante'].forEach((k) => map.addImage(k, pastille(k), { pixelRatio: 3 }));
    map.addSource('lieux', { type: 'geojson', data: points([]), cluster: true, clusterRadius: 46, clusterMaxZoom: 15 }); map.addSource('ors', { type: 'geojson', data: points([]) }); map.addSource('villes', { type: 'geojson', data: points([]) });
    const texte = (taille) => ({ 'text-font': ['Medium'], 'text-size': taille }), halo = { 'text-color': '#2E2A22', 'text-halo-color': '#FFFDF7', 'text-halo-width': 1.8 };
    map.addLayer({ id: 'grappes', type: 'circle', source: 'lieux', filter: ['has', 'point_count'], minzoom: ZOOM_LIEUX, paint: { 'circle-radius': 17, 'circle-color': '#2A3450', 'circle-stroke-width': 2, 'circle-stroke-color': '#FFFFFF' } });
    map.addLayer({ id: 'grappes-n', type: 'symbol', source: 'lieux', filter: ['has', 'point_count'], minzoom: ZOOM_LIEUX, layout: Object.assign({ 'text-field': ['get', 'point_count_abbreviated'], 'text-allow-overlap': true }, texte(13)), paint: { 'text-color': '#FFFFFF' } });
    map.addLayer({ id: 'points', type: 'symbol', source: 'lieux', filter: ['!', ['has', 'point_count']], minzoom: ZOOM_LIEUX, layout: { 'icon-image': ['get', 'icone'], 'icon-allow-overlap': true } });
    map.addLayer({ id: 'ors', type: 'symbol', source: 'ors', minzoom: ZOOM_LIEUX, layout: Object.assign({ 'icon-image': ['get', 'icone'], 'icon-allow-overlap': ['step', ['zoom'], false, 11.5, true], 'text-field': ['step', ['zoom'], '', 13.5, ['get', 'nom']], 'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-optional': true, 'text-max-width': 8 }, texte(12)), paint: halo });
    map.addLayer({ id: 'villes', type: 'symbol', source: 'villes', maxzoom: ZOOM_LIEUX, layout: Object.assign({ 'icon-image': 'or', 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], ['get', 'court'], 5, ['get', 'nom']], 'text-anchor': 'top', 'text-offset': [0, 1.1], 'text-optional': true, 'text-line-height': 1.15 }, texte(14)), paint: halo });
    // Bordure de la région annoncée par le blason : sous les noms, au-dessus des routes.
    map.addSource('contour', { type: 'geojson', data: points([]) });
    map.addLayer({ id: 'contour-halo', type: 'line', source: 'contour', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#F2B84B', 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 5, 9, 11, 14, 18] } }, 'f-nom-eau');
    map.addLayer({ id: 'contour', type: 'line', source: 'contour', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#8E1F2B', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 9, 3.4, 14, 5] } }, 'f-nom-eau');
    couchesTrajet(map); A.prete = true; majContour(); majEpingles(); if (memo('rues') === 'oui' && !dansClaude) ruesDehors(map); majRues();
  });
  map.on('click', (e) => {
    if (!A.prete) return;
    const d = 14, f = map.queryRenderedFeatures([[e.point.x - d, e.point.y - d], [e.point.x + d, e.point.y + d]], { layers: ['etapes', 'ors', 'points', 'grappes', 'villes'] }).sort((a, b) => ecart(a, e.point) - ecart(b, e.point))[0];
    if (!f && A.pos && A.etat === 'ok') { fermerBulle(); return; } // position connue : rien à placer à la main
    if (!f) { ouvrirBulle(e.lngLat.lng, e.lngLat.lat, el('button', { class: 'btn', onclick: () => meMettreIci(e.lngLat.lat, e.lngLat.lng), text: 'Je suis ici' })); return; }
    const [lon2, lat2] = f.geometry.coordinates;
    if (f.layer.id === 'etapes') ouvrirBulle(lon2, lat2, bulleEtape(f.properties.i), 18);
    else if (f.layer.id === 'villes') allerVille(VILLES.find((v) => v.id === f.properties.id));
    else if (f.layer.id === 'grappes') map.getSource('lieux').getClusterExpansionZoom(f.properties.cluster_id).then((z) => { A.suivre = A.ouverture = false; map.easeTo({ center: [lon2, lat2], zoom: Math.min(z + 0.3, 17) }); }).catch(() => {});
    else ouvrirBulle(lon2, lat2, bulle(lieuParId(f.properties.id)), 14);
  });
  const ecart = (f, p) => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - p.x, q.y - p.y); };
}
function allerVille(v) { A.suivre = A.ouverture = false; fermerBulle(); A.map.flyTo({ center: [v.centre[1], v.centre[0]], zoom: 14, duration: doux() ? 1800 : 0 }); }
function majEpingles() {
  if (!A.prete) return;
  const L = A.lieux.filter(garde);
  A.map.getSource('lieux').setData(points(L.filter((l) => !enAvant(l)))); A.map.getSource('ors').setData(points(L.filter(enAvant)));
  A.map.getSource('villes').setData({ type: 'FeatureCollection', features: VILLES.map((v) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [v.centre[1], v.centre[0]] }, properties: { id: v.id, court: v.nom, nom: v.nom + (v.nombre ? '\n' + v.nombre.toLocaleString('fr-FR') + ' lieux' : '') } })) });
}
function pleinEcran(oui) {
  A.pleine = oui; document.body.classList.toggle('carte-pleine', oui);
  const b = A.boite.querySelector('.pleine'), nom = oui ? 'Réduire la carte' : 'Agrandir la carte'; b.setAttribute('aria-label', nom); b.title = nom; b.replaceChildren(svg(ICONES[oui ? 'reduire' : 'agrandir']));
  A.map.resize(); majRues();
}
// Rues d'ailleurs : proposées seulement de près, hors des trois villes, et jamais sans accord.
function majRues() {
  const z = A.boite.querySelector('.rues'); if (!z) return;
  setTimeout(() => A.boite.classList.toggle('avec-rues', !!z.firstChild));
  const [lat, lon] = auCentre(), ici = !dansClaude && A.map.getZoom() >= 12.5 && horsVilles(lat, lon), deja = memo('rues') === 'oui';
  if (!ici || deja || A.sansRues) { z.replaceChildren(); return; }
  if (z.firstChild) return;
  z.append(el('div', { text: 'Ici, l’appli n’a que les grandes routes. OpenFreeMap, un service extérieur et gratuit, peut fournir les rues. Il verra la zone que tu regardes.' }),
    el('div', { class: 'duo' }, el('button', { class: 'btn', onclick: () => { memo('rues', 'oui'); if (A.prete) ruesDehors(A.map); majRues(); if (A.pos && A.suivre) versMoi(true); }, text: 'Afficher les rues' }), el('button', { class: 'btn ghost', onclick: () => { A.sansRues = true; majRues(); }, text: 'Non merci' })));
}
function regardChange() { majRues(); majBlason(); if (route().vue === 'accueil') majAccueil(); }
function surLaCarte(l) {
  A.vise = l; A.suivre = A.ouverture = false; if (l.id && !garde(l)) { A.filtre = 'tout'; majEpingles(); }
  aller('accueil');
}
// À appeler une fois l'accueil affiché : la carte se mesure quand elle est dans la page.
function carteAffichee() {
  if (!A.map) return;
  const c = A.map.getCenter(); A.map.resize(); A.map.setCenter(c); // la première mise à la taille décale la carte de quelques dizaines de mètres
  majBlason(); majBoussole();
  if (!A.vise) return;
  const l = A.vise; A.vise = null; scrollTo(0, 0);
  if (l.cadre) { cadrer(l.cadre); return; }
  A.map.jumpTo({ center: [l.lon, l.lat], zoom: l.zoom || 17 }); if (l.id) ouvrirBulle(l.lon, l.lat, bulle(l), 14); else fermerBulle();
}

/* ---------- textes et liste ---------- */
function majEtat() {
  majCible(); majSuivi();
  const z = document.getElementById('etat'); if (!z) return;
  const ailleurs = regardeAilleurs(), v = villeIci(), proches = !ailleurs && v ? A.lieux.filter((l) => distance(l) <= 500).length : 0;
  document.getElementById('titre').textContent = A.pos && !ailleurs ? 'Autour de toi' : v ? v.nom : 'Explorer';
  const compte = !v ? 'Aucun lieu de l’appli près de toi pour l’instant. Voici les villes déjà faites.' : proches ? `${proches} ${proches > 1 ? 'lieux' : 'lieu'} à moins de 500 m.` : 'Rien à moins de 500 m : voici les plus proches.';
  const la = `Tu regardes ailleurs que là où tu es${v ? ' : les lieux sont classés depuis le centre de la carte' : ''}.`;
  const T = {
    inconnue: 'Active ta position pour voir les lieux autour de toi, ou promène-toi sur la carte.',
    cherche: 'Je cherche ta position…',
    ok: ailleurs ? la : compte + (A.precision > 50 ? ` Position approximative, à ${enClair(A.precision)} près.` : ''),
    manuelle: ailleurs ? la : `${compte} Position placée à la main.`,
    refusee: 'Le téléphone refuse la position. Autorise-la pour ce site dans les réglages du navigateur, ou promène-toi sur la carte.',
    introuvable: 'Position introuvable pour le moment. Réessaie dehors, ou promène-toi sur la carte.',
    interdite: 'Ici, la page n’a pas le droit de lire ta position. Zoome sur une ville, touche l’endroit où tu es, puis « Je suis ici ».',
  };
  const b = ailleurs && A.pos ? null : { inconnue: ['Activer ma position', chercher], refusee: ['Réessayer', chercher], introuvable: ['Réessayer', chercher], manuelle: positionInterdite() ? null : ['Revenir au GPS', chercher] }[A.etat];
  z.replaceChildren(el('div', { class: 'mute', role: 'status', text: T[A.etat].trim() }), ...(b ? [el('button', { class: 'btn ghost court', onclick: b[1], text: b[0] })] : []),
    ...(A.manque ? [el('div', { class: 'mute', text: 'Une partie des lieux n’a pas pu être chargée. Vérifie ta connexion.' }), el('button', { class: 'btn ghost court', onclick: () => chargerLieux(), text: 'Recharger les lieux' })] : []),
    ...(positionInterdite() ? [el('a', { class: 'btn ghost court', href: SITE, target: '_blank', rel: 'noopener', text: 'Ouvrir l’appli avec ma position' })] : []),
    ...(memo('rues') === 'oui' && !dansClaude && A.map && horsVilles(...auCentre()) ? [el('button', { class: 'lien gauche', onclick: () => { memo('rues', 'non'); location.reload(); }, text: 'Ne plus afficher les rues d’OpenFreeMap' })] : []));
}
const classer = () => { const v = villeIci(); return A.lieux.filter((l) => garde(l) && (!v || l.v === v.id)).map((l) => [distance(l), l]).sort((a, b) => a[0] - b[0]); };
const ligneLieu = ([d, l]) => {
  const p = Carnet.meilleure(l.id), jour = brillantAujourdhui(l.id);
  return el('button', { class: 'row line', onclick: () => aller(adresseLieu(l)) },
    el('div', { class: 'grow' }, el('div', { class: 'bold', text: l.nom }), el('div', { class: 'mute small', text: [l.type, l.fiche ? l.epoque : l.commune].filter(Boolean).join(' · ') }),
      enAvant(l) || p || jour || S.vus[l.id] ? el('div', { class: 'vu', text: [jour && !(p && p.evt) ? '★ Brillant aujourd’hui' : '', p ? (p.evt ? '★ Dans ton carnet, version brillante' : '✓ Dans ton carnet') : S.vus[l.id] ? 'Reconnu par Claude' : '', p ? '' : l.fiche ? 'Fiche complète' : l.grand ? 'Incontournable' : ''].filter(Boolean).join(' · ') }) : null),
    el('div', { class: 'dist', text: enClair(d) }), fleche());
};
const ligneVille = (v) => el('button', { class: 'row line', onclick: () => { scrollTo(0, 0); if (A.map) allerVille(v); else { A.centre = v.centre; majAccueil(); } } }, blason(v.id, 34), el('div', { class: 'grow' }, el('div', { class: 'bold', text: v.nom }), el('div', { class: 'mute small', text: (v.nombre || 0).toLocaleString('fr-FR') + ' lieux · ' + Carnet.score(v.id).trouves + ' dans ton carnet' })), el('div', { class: 'dist', text: A.pos ? enClair(metres(A.pos, v.centre)) : '' }), fleche());
function majListe() {
  const z = document.getElementById('liste'); if (!z) return;
  const v = villeIci(), loin = !v || (regardeAilleurs() && A.map && A.map.getZoom() < ZOOM_LIEUX); A.classeDepuis = repere();
  document.getElementById('puces').hidden = loin;
  if (loin) { document.getElementById('compte').textContent = 'Les villes de l’appli'; z.replaceChildren(...VILLES.slice().sort((a, b) => metres(repere(), a.centre) - metres(repere(), b.centre)).map(ligneVille)); return; }
  const tous = classer(), n = Math.min(A.montres, tous.length);
  document.getElementById('compte').textContent = tous.length ? tous.length.toLocaleString('fr-FR') + (tous.length > 1 ? ' lieux, du plus proche au plus loin' : ' lieu') : 'Aucun lieu de ce type ici.';
  z.replaceChildren(...tous.slice(0, n).map(ligneLieu), ...(n < tous.length ? [el('button', { class: 'btn ghost', onclick: () => { A.montres += 30; majListe(); }, text: 'Voir les suivants' })] : []));
}
function majAccueil() { majEtat(); majJour(); majListe(); }
// En-tête des écrans principaux : le titre, et le blason du coin à droite.
const entete = (titre, id, dessus) => el('div', { class: 'tete' }, el('div', { class: 'grow' }, dessus ? el('div', { class: 'over', id: 'nom', text: dessus }) : null, el('h1', { id, text: titre })), el('div', { class: 'blason-tete' }));
function vAutour() {
  const puces = el('div', { class: 'puces', id: 'puces', role: 'group', 'aria-label': 'Type de lieu' }, LIEUX_FILTRES.map(([k, t]) => el('button', { 'data-k': k, 'aria-pressed': String(k === A.filtre), onclick: () => {
    A.filtre = k; A.montres = 20; majEpingles(); majListe();
    puces.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
  }, text: t })));
  return [
    // L'état passe sous la carte : au-dessus, il la ferait bouger sous le doigt en changeant de longueur.
    entete('Autour de toi', 'titre', NOM), A.boite, el('div', { id: 'suivi' }), el('div', { id: 'etat', class: 'stack' }), el('div', { id: 'jour' }), ...boutonsPhoto(), el('div', { id: 'installer' }), puces,
    el('div', { class: 'stack' }, el('div', { class: 'mute small', id: 'compte' }), el('div', { class: 'stack', id: 'liste' })),
  ];
}
function vPres(r) {
  const l = r.lieu, faits = [['Époque', l.epoque], ['Protection', l.protection], ['Adresse', [l.adresse, l.commune].filter(Boolean).join(', ')]].filter((f) => f[1]);
  const src = [l.wiki && ['Wikipédia, texte sous licence CC BY-SA 4.0', l.wiki], l.mh && ['Base Mérimée, ministère de la Culture', 'https://www.pop.culture.gouv.fr/notice/merimee/' + l.mh], l.wd && ['Wikidata', 'https://www.wikidata.org/wiki/' + l.wd], /^[nwr]\d+$/.test(l.id) && ['OpenStreetMap', 'https://www.openstreetmap.org/' + { n: 'node', w: 'way', r: 'relation' }[l.id[0]] + '/' + l.id.slice(1)]].filter(Boolean);
  return [
    el('div', { class: 'head' }, el('button', { class: 'back', 'aria-label': 'Retour', onclick: () => retour(['photo', 'carnet'].includes(pile[pile.length - 2]) ? pile[pile.length - 2] : 'accueil'), text: '‹' })),
    el('div', { class: 'stack', style: 'gap:6px' }, el('div', { class: 'over', text: l.type }), el('h1', { text: l.nom }), el('div', { class: 'mute', text: phraseDistance(l) })),
    ajoutCarnet(l),
    el('div', { class: 'duo' }, itineraire(l), el('button', { class: 'btn ghost', onclick: () => surLaCarte(l), text: 'Voir sur la carte' })),
    l.resume ? el('p', { class: 'para', text: l.resume }) : null,
    faits.length ? el('div', { class: 'stack', style: 'gap:12px' }, faits.map((f) => el('div', { class: 'date' }, el('b', { text: f[0] }), el('span', { text: f[1] })))) : null,
    el('div', { class: 'note mute', text: (l.resume || faits.length > 1 ? 'Fiche courte, tirée des sources ci-dessous.' : 'On sait peu de choses sur ce lieu pour l’instant.') + ' Certains lieux sont privés : à regarder depuis la rue.' }),
    el('div', { class: 'stack', style: 'gap:6px' }, el('div', { class: 'over mute', text: 'Sources' }), src.map((s) => el('a', { href: s[1], target: '_blank', rel: 'noopener', class: 'small', style: 'padding:6px 0', text: s[0] }))),
  ];
}
