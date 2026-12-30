// Blason du coin où l'on se trouve, et histoire de sa région : le pays, le poids de la ville, ses liens avec les villes voisines.
// Textes : data/pays.json, fabriqué par outils/pays.py ; chaque texte cite ses sources.
let PAYS = [], CONTOURS = {}; // data/contours.json : { idDuPays: [tour, tour…] }, un tour = une liste de [longitude, latitude]
const BLASONS = { saumur: 'Blason de Saumur', paris: 'Blason de Paris', nantes: 'Blason de Nantes', anjou: 'Blason du duché d’Anjou', 'ile-de-france': 'Armes de France, reprises par l’Île-de-France', bretagne: 'Hermines de Bretagne' };
const blason = (id, taille) => el('img', { class: 'blason', src: `blasons/${id}.svg`, alt: BLASONS[id] || '', width: taille, height: Math.round(taille * 1.2) });
const paysParId = (id) => PAYS.find((p) => p.id === id);
// Vrai si le point est à l'intérieur du contour (on compte les bords traversés en allant vers l'est).
const dansContour = (id, [lat, lon]) => (CONTOURS[id] || []).some((T) => { let d = false; for (let i = 0, j = T.length - 1; i < T.length; j = i++) if ((T[i][1] > lat) !== (T[j][1] > lat) && lon < ((T[j][0] - T[i][0]) * (lat - T[i][1])) / (T[j][1] - T[i][1]) + T[i][0]) d = !d; return d; });
const paysIci = () => { const pt = repere(), dedans = pt && PAYS.find((p) => dansContour(p.id, pt)); return dedans || PAYS.map((p) => [metres(pt, p.centre), p]).filter(([d, p]) => d <= p.portee_km * 1000).sort((a, b) => a[0] - b[0]).map((x) => x[1])[0] || null; };
function boutonBlason() {
  const p = paysIci(), v = p && villeIci(), id = v ? v.id : p ? p.id : 'ile-de-france';
  return el('button', { class: 'bouton-blason', 'aria-label': p ? `Histoire : ${p.titre}` : 'Histoire des régions', title: p ? p.titre : 'Histoire des régions', onclick: () => { if (A.pleine) pleinEcran(false); aller(p ? 'pays-' + p.id : 'pays'); } }, blason(id, 34), el('span', { text: p ? (v ? v.nom : p.nom) : 'Régions' }));
}
function majBlason() {
  majContour();
  document.querySelectorAll('.blason-tete').forEach((z) => z.replaceChildren(boutonBlason()));
  const c = A.boite && A.boite.querySelector('.blason-carte'); if (c) c.replaceChildren(boutonBlason());
}
// La bordure suit le blason : la région qu'il annonce, ou rien quand il n'en annonce aucune.
function majContour() {
  if (!A.prete || !A.map || !A.map.getSource('contour')) return;
  const p = paysIci(), id = (p && CONTOURS[p.id] && p.id) || ''; if (A.contour === id) return; A.contour = id;
  A.map.getSource('contour').setData({ type: 'FeatureCollection', features: id ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: CONTOURS[id] } }] : [] });
}
// La région entière, avec sa bordure, dans la largeur de l'écran.
function surLeContour(id) {
  const P = CONTOURS[id].flat(), X = P.map((p) => p[0]), Y = P.map((p) => p[1]), o = Math.min(...X), e = Math.max(...X), s = Math.min(...Y), n = Math.max(...Y), lat = (s + n) / 2;
  const L = Math.min(480, innerWidth) - 40, H = Math.max(240, innerHeight * 0.45);
  surLaCarte({ lat, lon: (o + e) / 2, zoom: Math.min(Math.log2((360 * L) / (512 * (e - o))), Math.log2((360 * H * Math.cos((lat * Math.PI) / 180)) / (512 * (n - s)))) });
}
const tetePays = () => el('div', { class: 'head' }, el('button', { class: 'back', 'aria-label': 'Retour', onclick: () => retour(pile[pile.length - 2] && !/^pays/.test(pile[pile.length - 2]) ? pile[pile.length - 2] : 'accueil'), text: '‹' }));
function vPays(r) {
  const p = r.pays;
  if (!p) return [tetePays(), el('h1', { text: 'Histoire des régions' }), el('div', { class: 'mute', text: 'Pas encore d’histoire écrite pour le coin que tu regardes. Voici celles qui existent.' }), PAYS.map((x) => el('button', { class: 'row line', onclick: () => aller('pays-' + x.id) }, blason(x.id, 34), el('div', { class: 'grow' }, el('div', { class: 'bold', text: x.titre }), el('div', { class: 'small mute', text: x.accroche })), fleche()))];
  const ville = VILLES.find((v) => v.id === p.ville), partie = (titre, L) => el('div', { class: 'stack', style: 'gap:12px' }, el('h2', { text: titre }), L.map((t) => el('p', { class: 'para', text: t })));
  return [tetePays(),
    el('div', { class: 'armes' }, el('figure', {}, blason(p.ville, 78), el('figcaption', { text: ville.nom })), el('figure', {}, blason(p.id, 78), el('figcaption', { text: p.nom }))),
    el('div', { class: 'stack', style: 'gap:6px' }, el('h1', { text: p.titre }), el('div', { class: 'mute', text: p.accroche })),
    audioPossible() ? el('div', { class: 'audio' }, el('button', { id: 'lire', 'aria-label': 'Écouter', onclick: () => basculerAudio({ nom: p.titre, resume: p.accroche, histoire: p.histoire, architecture: p.poids, anecdotes: p.autour.map((a) => a.nom + '. ' + a.texte) }), text: '▶' }), el('div', { class: 'bold', id: 'lire-t', text: 'Écouter cette histoire' })) : null,
    CONTOURS[p.id] ? el('button', { class: 'btn ghost', onclick: () => surLeContour(p.id), text: 'Voir ses limites sur la carte' }) : null,
    partie(p.titre_histoire, p.histoire), partie(p.titre_poids, p.poids),
    el('div', { class: 'stack' }, el('h2', { text: 'Avec les villes autour' }), p.autour.map((a) => el('button', { class: 'voisine', onclick: () => surLaCarte({ lat: a.lat, lon: a.lon, zoom: 12 }) }, el('div', { class: 'ligne' }, el('b', { text: a.nom }), el('span', { class: 'small mute', text: enClair(metres(ville.centre, [a.lat, a.lon])) + ' de ' + ville.nom })), el('div', { text: a.texte }), el('div', { class: 'small lien-carte', text: 'Voir sur la carte' })))),
    el('div', { class: 'stack', style: 'gap:12px' }, el('h2', { text: 'Les grandes dates' }), p.dates.map((d) => el('div', { class: 'date' }, el('b', { text: d.date }), el('span', { text: d.texte })))),
    el('div', { class: 'stack', style: 'gap:6px' }, el('div', { class: 'over mute', text: 'Les blasons' }), p.blasons.map((t) => el('div', { class: 'small', text: t }))),
    el('div', { class: 'stack', style: 'gap:6px' }, el('div', { class: 'over mute', text: 'Sources' }), p.sources.map((s) => el('a', { href: s.url, target: '_blank', rel: 'noopener', class: 'small', style: 'overflow-wrap:anywhere;padding:6px 0', text: s.titre }))),
  ];
}
