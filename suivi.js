// Parcours suivi sur la carte : le chemin par les rues, les étapes numérotées, et le panneau qui mène d'une étape à la suivante.
// Les chemins sont calculés d'avance (data/trajets.json, outils/trajets.py) : marcher un parcours ne demande rien à personne et marche sans réseau.
let TRAJETS = []; // [{ etapes: [id…], points: [[lon, lat]…], troncons: [{ m: mètres, trace: [[lon, lat]…] }] }], un tronçon entre deux étapes ; « points » : où l'on arrive à pied, devant l'entrée quand elle est connue
const BALADE = { suivi: null, cle: '' }; // suivi : { pi, si }, le parcours et l'étape vers laquelle on marche
const GARDE_PARCOURS = 12 * 3600e3; // un parcours laissé ouvert depuis plus longtemps n'est pas repris
const TRACE = '#0B7A6B', TRACE_APRES = '#5DAFA3', TRACE_FAIT = '#9DB0AB', PRES = 60; // PRES : distance en mètres où l'on est arrivé

const lieuEtape = (p, si) => lieuParId(p.etapes[si].id) || parId(p.etapes[si].id);
// Tronçons d'un parcours. Trajet manquant ou étapes changées depuis : des lignes droites, et « droit » le dit.
function trajetDe(p) {
  const ids = p.etapes.map((e) => e.id), t = TRAJETS.find((x) => x.etapes.join() === ids.join()); if (t) return { droit: false, points: t.points, troncons: t.troncons };
  const L = ids.map(lieuParId); if (L.some((l) => !l)) return null;
  return { droit: true, points: L.map((l) => [l.lon, l.lat]), troncons: L.slice(1).map((l, i) => ({ m: metres([L[i].lat, L[i].lon], [l.lat, l.lon]), trace: [[L[i].lon, L[i].lat], [l.lon, l.lat]] })) };
}
const aPied = (p) => p.mode === 'à pied';
// « 1,8 km, environ 25 min de marche » : 4 km/h, arrondi aux cinq minutes, sans compter les arrêts.
function longueur(p) {
  const t = trajetDe(p); if (!t) return '';
  const m = t.troncons.reduce((s, x) => s + x.m, 0), km = (t.droit ? Math.floor(m / 100) : Math.round(m / 100)) / 10, min = Math.max(5, Math.round(m / 4000 * 12) * 5);
  const duree = min < 60 ? min + ' min' : Math.floor(min / 60) + ' h' + (min % 60 ? ' ' + String(min % 60).padStart(2, '0') : '');
  return (t.droit ? 'au moins ' : '') + km.toLocaleString('fr-FR') + ' km' + (t.droit ? '' : aPied(p) ? ', environ ' + duree + ' de marche' : ' par le chemin des piétons');
}
// Mètres qui restent sur le chemin, si la personne est dessus (à 50 m près) ; sinon null.
function resteSur(trace, pos) {
  const kx = 111320 * Math.cos((pos[0] * Math.PI) / 180), ky = 110570, Q = trace.map(([x, y]) => [(x - pos[1]) * kx, (y - pos[0]) * ky]);
  let mieux = null, apres = 0;
  for (let i = Q.length - 1; i > 0; i--) {
    const [ax, ay] = Q[i - 1], [bx, by] = Q[i], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy), t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (l * l))) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d <= 50 && (!mieux || d < mieux.d - 1)) mieux = { d, reste: apres + (1 - t) * l };
    apres += l;
  }
  return mieux ? mieux.reste : null;
}

/* ---------- suivre, avancer, quitter ---------- */
function garderSuivi() { memo('parcours', BALADE.suivi ? JSON.stringify({ ...BALADE.suivi, quand: Date.now() }) : ''); }
function reprendreSuivi() {
  try { const v = JSON.parse(memo('parcours') || 'null'); if (v && Date.now() - v.quand < GARDE_PARCOURS && PARCOURS[v.pi] && PARCOURS[v.pi].etapes[v.si]) BALADE.suivi = { pi: v.pi, si: v.si }; } catch (e) { /* rien à reprendre */ }
}
// Ce que la carte doit cadrer : tout le parcours au départ, puis le tronçon à marcher.
function cadre(tout) {
  const t = trajetDe(PARCOURS[BALADE.suivi.pi]); if (!t) return null;
  const pts = tout || !BALADE.suivi.si ? t.troncons.flatMap((x) => x.trace) : t.troncons[BALADE.suivi.si - 1].trace, X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]);
  return [[Math.min(...X), Math.min(...Y)], [Math.max(...X), Math.max(...Y)]];
}
function suivre(pi, si, tout) {
  BALADE.suivi = { pi, si }; garderSuivi(); fermerBulle(); A.suivre = A.ouverture = false; majTrajet();
  const c = cadre(tout);
  if (route().vue !== 'accueil') { A.vise = c && A.map ? { cadre: c } : null; aller('accueil'); return; }
  majSuivi(); if (c && A.map) cadrer(c, doux());
}
function cadrer(c, anime) { A.map.fitBounds(c, { padding: { top: A.pleine ? 110 : 40, bottom: 124, left: 44, right: 64 }, maxZoom: 17, bearing: A.map.getBearing(), duration: anime ? 700 : 0 }); }
function quitterSuivi() { BALADE.suivi = null; garderSuivi(); fermerBulle(); majTrajet(); majSuivi(); }

/* ---------- dessin ---------- */
function couchesTrajet(map) {
  const vide = { type: 'FeatureCollection', features: [] }, trait = { 'line-join': 'round', 'line-cap': 'round' }, l = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 11, a, 15, b, 18, c];
  map.addSource('trajet', { type: 'geojson', data: vide }); map.addSource('etapes', { type: 'geojson', data: vide });
  // Sous les noms des rues, qui restent lisibles.
  map.addLayer({ id: 'trajet-bord', type: 'line', source: 'trajet', layout: trait, paint: { 'line-color': '#FFFFFF', 'line-width': l(5, 10, 16) } }, 'f-nom-eau');
  map.addLayer({ id: 'trajet', type: 'line', source: 'trajet', layout: trait, paint: { 'line-color': ['match', ['get', 'etat'], 'fait', TRACE_FAIT, 'encours', TRACE, TRACE_APRES], 'line-width': l(3, 6, 10) } }, 'f-nom-eau');
  // Les noms sous les pastilles : la carte place d’abord les couches du dessus, donc un nom ne couvre jamais un numéro.
  map.addLayer({ id: 'etapes-nom', type: 'symbol', source: 'etapes', minzoom: 12.5, layout: { 'text-field': ['get', 'nom'], 'text-font': ['Medium'], 'text-size': 13, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1.6, 'text-max-width': 9, 'symbol-sort-key': ['get', 'ordre'] }, paint: { 'text-color': '#0A4F46', 'text-halo-color': '#FFFDF7', 'text-halo-width': 2 } });
  map.addLayer({ id: 'etapes', type: 'circle', source: 'etapes', paint: { 'circle-radius': ['case', ['==', ['get', 'etat'], 'encours'], 17, 13], 'circle-color': ['match', ['get', 'etat'], 'encours', '#F2B84B', 'fait', TRACE_FAIT, TRACE], 'circle-stroke-width': 3, 'circle-stroke-color': '#FFFFFF' } });
  map.addLayer({ id: 'etapes-n', type: 'symbol', source: 'etapes', layout: { 'text-field': ['get', 'n'], 'text-font': ['Medium'], 'text-size': ['case', ['==', ['get', 'etat'], 'encours'], 17, 14], 'text-allow-overlap': true, 'text-padding': 6 }, paint: { 'text-color': ['match', ['get', 'etat'], 'encours', '#1B1300', '#FFFFFF'] } });
  majTrajet();
}
function majTrajet() {
  if (!A.map || !A.map.getSource('trajet')) return;
  const s = BALADE.suivi, p = s && PARCOURS[s.pi], t = p && trajetDe(p), c = (features) => ({ type: 'FeatureCollection', features });
  // Tant qu'un tronçon n'est pas celui qu'on marche, il est derrière (fait) ou devant (apres).
  A.map.getSource('trajet').setData(c(t ? t.troncons.map((x, i) => ({ type: 'Feature', properties: { etat: i + 1 < s.si ? 'fait' : i + 1 === s.si ? 'encours' : 'apres' }, geometry: { type: 'LineString', coordinates: x.trace } })) : []));
  A.map.getSource('etapes').setData(c(t ? p.etapes.map((e, i) => ({ type: 'Feature', properties: { id: e.id, i, n: String(i + 1), nom: lieuEtape(p, i).nom, etat: i < s.si ? 'fait' : i === s.si ? 'encours' : 'apres', ordre: Math.abs(i - s.si) }, geometry: { type: 'Point', coordinates: t.points[i] } })) : []));
  // Pendant un parcours, la carte ne garde que ses étapes et les grands lieux.
  ['points', 'grappes', 'grappes-n'].forEach((k) => A.map.setLayoutProperty(k, 'visibility', p ? 'none' : 'visible'));
  A.map.setFilter('ors', p ? ['!', ['in', ['get', 'id'], ['literal', p.etapes.map((e) => e.id)]]] : null);
}
const bulleEtape = (i) => { const l = lieuEtape(PARCOURS[BALADE.suivi.pi], i); return el('div', { class: 'bulle' }, el('b', { text: `${i + 1}. ${l.nom}` }), A.pos ? el('div', { class: 'small', text: 'à ' + enClair(metres(A.pos, [l.lat, l.lon])) }) : null, el('button', { class: 'btn', onclick: () => aller(`etape-${BALADE.suivi.pi + 1}-${i + 1}`), text: 'Ouvrir la fiche' })); };

/* ---------- panneau sous la carte ---------- */
function ouJenSuis(p, si) {
  if (!A.pos) return '';
  const l = lieuEtape(p, si), t = trajetDe(p), but = t ? [t.points[si][1], t.points[si][0]] : [l.lat, l.lon], droit = metres(A.pos, but), tr = si && t && !t.droit ? t.troncons[si - 1].trace : null, bout = tr ? metres(A.pos, tr[tr.length - 1].slice().reverse()) : droit;
  if (Math.min(droit, bout) <= PRES && A.precision <= 100) return 'Tu y es';
  const r = tr && A.precision <= 100 ? resteSur(tr, A.pos) : null;
  return r !== null ? 'encore ' + enClair(r) + (aPied(p) ? ' à marcher' : ' de chemin') : 'à ' + enClair(droit) + ' à vol d’oiseau';
}
function majSuivi() {
  const z = document.getElementById('suivi'); if (!z) return;
  const s = BALADE.suivi, p = s && PARCOURS[s.pi]; document.body.classList.toggle('en-parcours', !!p);
  if (!p) { if (z.firstChild) { z.replaceChildren(); if (A.pleine) A.map.resize(); } BALADE.cle = ''; return; }
  const l = lieuEtape(p, s.si), ou = ouJenSuis(p, s.si), cle = s.pi + '-' + s.si;
  if (BALADE.cle !== cle || !z.firstChild) {
    BALADE.cle = cle; const der = s.si === p.etapes.length - 1;
    z.replaceChildren(el('div', { class: 'suivi' }, el('div', { class: 'suivi-haut' }, el('div', { class: 'grow' }, el('div', { class: 'over', text: `Étape ${s.si + 1} sur ${p.etapes.length}` }), el('h2', { text: l.nom }), el('div', { class: 'mute small', id: 'suivi-ou', role: 'status' })),
      el('button', { class: 'back', 'aria-label': 'Quitter le parcours', title: 'Quitter le parcours', onclick: quitterSuivi, text: '✕' })),
    el('div', { class: 'suivi-bas' }, el('button', { class: 'btn ghost', 'aria-label': 'Étape précédente', disabled: !s.si, onclick: () => suivre(s.pi, s.si - 1), text: '‹' }), el('button', { class: 'btn', onclick: () => aller(`etape-${s.pi + 1}-${s.si + 1}`), text: 'Ouvrir la fiche' }),
      el('button', { class: 'btn ghost', onclick: der ? () => { quitterSuivi(); aller('parcours'); } : () => suivre(s.pi, s.si + 1), text: der ? 'Terminer' : 'Suivante ›' }))));
  }
  const o = document.getElementById('suivi-ou'), dit = ou || p.titre; if (o.textContent !== dit) { o.textContent = dit; o.classList.toggle('la', ou === 'Tu y es'); }
  // En plein écran, la carte s'arrête au panneau, dont la hauteur dépend du nom de l'étape.
  const h = z.offsetHeight; if (BALADE.haut !== h) { BALADE.haut = h; document.documentElement.style.setProperty('--suivi', h + 'px'); if (A.pleine) A.map.resize(); }
}

/* ---------- écran Parcours ---------- */
function vParcours() {
  // La ville où l'on est d'abord, puis les autres, de la plus proche à la plus lointaine.
  const villes = VILLES.slice().sort((a, b) => metres(repere(), a.centre) - metres(repere(), b.centre));
  return [el('div', { class: 'stack', style: 'gap:6px' }, entete('Parcours'), el('div', { class: 'mute', text: 'Des balades guidées : le chemin sur la carte, la fiche audio à chaque étape.' })),
    villes.map((v) => [el('div', { class: 'ville-parcours' }, blason(v.id, 30), el('h2', { text: v.nom })),
      PARCOURS.map((p, pi) => {
        if (p.ville !== v.id) return null;
        const ici = BALADE.suivi && BALADE.suivi.pi === pi;
        return el('div', { class: 'pc' + (ici ? ' ici' : '') }, el('div', {}, el('div', { class: 'over', text: [p.etapes.length + ' étapes', aPied(p) ? '' : p.mode].filter(Boolean).join(' · ') }), el('h2', { style: 'margin-top:4px', text: p.titre }), el('div', { class: 'mute small', style: 'margin-top:4px', text: longueur(p) })),
          el('div', { class: 'stack', style: 'gap:12px' }, p.etapes.map((e, si) => el('button', { class: 'step', onclick: () => aller('etape-' + (pi + 1) + '-' + (si + 1)) }, el('i', { text: String(si + 1) }), el('div', { class: 'grow' }, el('div', { class: 'bold', text: parId(e.id).nom }), el('div', { class: 'mute small', text: e.note }))))),
          el('button', { class: 'btn', onclick: () => (ici ? suivre(pi, BALADE.suivi.si) : suivre(pi, 0, true)), text: ici ? `Reprendre à l’étape ${BALADE.suivi.si + 1}` : 'Démarrer le parcours' }));
      })])].flat(3);
}
