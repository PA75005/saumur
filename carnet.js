// Carnet : les lieux trouvés, leurs photos, les points par ville et les versions brillantes (photo prise le jour d'une date du lieu).
// Règle du jeu : pas de lieu sans photo. La photo dit elle-même où elle a été prise (position du téléphone, ou inscrite dans l'image) ;
// une photo d'avant qui ne le dit pas s'ajoute aussi : la personne choisit la ville, le lieu et, si elle s'en souvient, le jour (Paul, 30/12).
// Tout reste dans le téléphone (IndexedDB), rien n'est envoyé.
const POINTS = { lieu: 10, or: 50, brillante: 100 };
const RANGS = [['Nouveau venu', 0], ['Promeneur', 0.02], ['Curieux', 0.1], ['Explorateur', 0.3], ['Guide', 0.6], ['Maître des lieux', 1], ['Légende', 2]]; // part des points de tous les incontournables de la ville
let DATES = {}; // data/dates.json : { idDuLieu: [{ j: ['07-14'], a: 1789, t: 'Prise de la Bastille', u: source }] }
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const deuxChiffres = (n) => String(n).padStart(2, '0');
const jourDe = (d) => `${d.getFullYear()}-${deuxChiffres(d.getMonth() + 1)}-${deuxChiffres(d.getDate())}`; // jour du téléphone, pas celui de Londres
const jourEnClair = (j) => { const [a, m, d] = j.split('-').map(Number); return `${d === 1 ? '1er' : d} ${MOIS[m - 1]} ${a}`; };
const dateDe = (p) => (p.jour ? jourEnClair(p.jour) : 'date inconnue');
const mdEnClair = (md) => { const [m, d] = md.split('-').map(Number); return `${d === 1 ? '1er' : d} ${MOIS[m - 1]}`; };
const aujourdhui = () => jourDe(new Date());
const evenement = (id, jour) => (jour && (DATES[id] || []).find((e) => e.j.includes(jour.slice(5)))) || null;
const brillantAujourdhui = (id) => evenement(id, aujourdhui());
const pluriel = (n, mot) => `${n.toLocaleString('fr-FR')} ${mot}${n > 1 ? 's' : ''}`;

const Carnet = {
  prises: [], base: null, // prises : tout sauf la grande photo, qui se lit à la demande
  promesse: (r) => new Promise((ok, non) => { r.onsuccess = () => ok(r.result); r.onerror = () => non(r.error); }),
  async ouvrir() {
    if (dansClaude) return;
    try {
      const r = indexedDB.open('saumur-carnet', 1); r.onupgradeneeded = () => r.result.createObjectStore('prises', { keyPath: 'id', autoIncrement: true });
      this.base = await this.promesse(r);
      await new Promise((ok, non) => { const c = this.base.transaction('prises').objectStore('prises').openCursor(); c.onerror = () => non(c.error); c.onsuccess = () => { if (!c.result) return ok(); const { photo, ...p } = c.result.value; this.prises.push(p); c.result.continue(); }; });
    } catch (e) { this.base = null; }
  },
  magasin(mode) { return this.base.transaction('prises', mode).objectStore('prises'); },
  async ajouter(p) {
    if (!this.base) throw new Error('carnet');
    // En octets : Safari refuse d'enregistrer un Blob en navigation privée. Les prises d'avant la v0.12 sont restées en Blob, photo() lit les deux.
    const octets = await p.photo.arrayBuffer(), id = await this.promesse(this.magasin('readwrite').add({ ...p, photo: octets })), { photo, ...reste } = p; this.prises.push(Object.assign(reste, { id }));
    // Demande au navigateur de ne pas effacer le carnet quand la place manque.
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return id;
  },
  async photo(id) { const p = await this.promesse(this.magasin('readonly').get(id)); return p && (p.photo instanceof Blob ? p.photo : new Blob([p.photo], { type: 'image/jpeg' })); },
  async supprimer(id) { await this.promesse(this.magasin('readwrite').delete(id)); this.prises = this.prises.filter((p) => p.id !== id); },
  // La carte d'un lieu montre sa version brillante s'il en a une, sinon sa dernière photo.
  meilleure(lieu) { let m = null; for (const p of this.prises) if (p.lieu === lieu && (!m || (!!p.evt === !!m.evt ? p.quand > m.quand : !!p.evt))) m = p; return m; },
  valeur(lieu) { const p = this.meilleure(lieu), l = lieuParId(lieu); return p ? (p.or || (l && enAvant(l)) ? POINTS.or : POINTS.lieu) + (p.evt ? POINTS.brillante : 0) : 0; },
  lieux(ville) { return [...new Set(this.prises.filter((p) => !ville || p.ville === ville).map((p) => p.lieu))]; },
  score(ville) {
    const L = this.lieux(ville), tous = A.lieux.filter((l) => l.v === ville), ors = tous.filter(enAvant), total = ors.length * POINTS.or || 1, pts = L.reduce((s, id) => s + this.valeur(id), 0);
    let n = 0; RANGS.forEach(([, part], i) => { if (pts > 0 && pts >= part * total) n = i; });
    const suite = RANGS[n + 1];
    return { points: pts, trouves: L.length, tous: tous.length, ors: ors.filter((l) => this.meilleure(l.id)).length, nOrs: ors.length, brillantes: L.filter((id) => this.meilleure(id).evt).length, rang: RANGS[n][0], n, suivant: suite && suite[0], manque: suite ? Math.max(1, Math.ceil(suite[1] * total) - pts) : 0, part: suite ? Math.max(0, (pts - RANGS[n][1] * total) / ((suite[1] - RANGS[n][1]) * total)) : 1 };
  },
};

/* ---------- prendre un lieu : la photo d'abord, puis la preuve qu'on y est ---------- */
// Un grand parc se photographie loin de son centre, une plaque non.
const rayon = (l) => (/^Bois /.test(l.nom) ? 2500 : l.famille === 'jardins' || /Cimetière|Canal|Parc|Champ|Château|Palais/.test(l.type + ' ' + l.nom) ? 600 : enAvant(l) ? 450 : 250);
const aPortee = (pos, precision) => A.lieux.map((l) => [metres(pos, [l.lat, l.lon]), l]).filter(([d, l]) => d <= rayon(l) + Math.min(precision || 0, 100)).sort((a, b) => a[0] - (enAvant(a[1]) ? 120 : 0) - b[0] + (enAvant(b[1]) ? 120 : 0));
const positionFraiche = () => new Promise((ok) => {
  if (A.etat === 'ok' && A.pos && Date.now() - A.quandPos < 60000) return ok({ pos: A.pos, precision: A.precision });
  if (!navigator.geolocation) return ok(null);
  navigator.geolocation.getCurrentPosition((p) => ok({ pos: [p.coords.latitude, p.coords.longitude], precision: p.coords.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
});
// Photo de la galerie : elle compte si elle dit elle-même où et quand elle a été prise.
async function lireInfos(f) {
  try {
    const x = await exifr.parse(f, { gps: true, exif: ['DateTimeOriginal', 'OffsetTimeOriginal'], reviveValues: false }) || {}, d = String(x.DateTimeOriginal || '').match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)/);
    return { pos: Number.isFinite(x.latitude) && Number.isFinite(x.longitude) ? [x.latitude, x.longitude] : null, jour: d ? `${d[1]}-${d[2]}-${d[3]}` : null };
  } catch (e) { return { pos: null, jour: null }; }
}
async function verifierPhoto(f, directe) {
  const a = S.ajout = { etat: 'cherche', directe, cible: S.cible }, photo = S.photo; S.cible = null; rendrePhoto();
  const infos = directe ? Object.assign({ jour: aujourdhui() }, await positionFraiche()) : await lireInfos(f);
  if (S.ajout !== a || S.photo !== photo) return;
  a.jour = infos.jour; a.pos = infos.pos; a.jourMain = !infos.jour; // jourMain : la photo ne donne pas sa date, la personne peut la dire
  if (!a.pos) {
    a.etat = directe ? 'sans-gps' : 'main'; a.ville = (villeIci() || {}).id || null;
    if (a.etat === 'main' && a.cible && !a.jourMain) { prendre(lieuParId(a.cible)); return; }
  } else {
    a.proches = aPortee(a.pos, infos.precision);
    if (a.cible) { const l = lieuParId(a.cible); if (a.proches.some((x) => x[1] === l) && !a.jourMain) { prendre(l); return; } if (!a.proches.some((x) => x[1] === l)) { a.loin = l; a.metres = metres(a.pos, [l.lat, l.lon]); } }
    a.etat = a.proches.length ? 'choix' : 'rien';
  }
  rendrePhoto();
}
const reduire = async (src, cote, qualite) => { const k = Math.min(1, cote / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c; };
let enCours = false;
async function prendre(l) {
  if (enCours) return; enCours = true;
  const a = S.ajout, avant = Carnet.score(l.v), dejaVu = Carnet.valeur(l.id), e = a.jourMain ? null : evenement(l.id, a.jour); // une date tapée à la main ne fait pas briller un lieu
  try {
    const mini = await reduire(S.photo.toile, 360, 0.8), blob = await new Promise((ok) => S.photo.toile.toBlob(ok, 'image/jpeg', 0.85));
    const id = await Carnet.ajouter({ lieu: l.id, nom: l.nom, ville: l.v, or: enAvant(l) ? 1 : 0, jour: a.jour || null, main: a.pos ? 0 : 1, quand: new Date().toISOString(), evt: e ? { t: e.t, a: e.a, u: e.u } : null, mini: mini.toDataURL('image/jpeg', 0.8), photo: blob });
    const apres = Carnet.score(l.v); S.gain = { id, points: apres.points - avant.points, rang: apres.n > avant.n ? apres.rang : null, deja: dejaVu > 0, ville: VILLES.find((v) => v.id === l.v).nom };
    S.photo = null; S.ajout = null; majEpingles(); aller('prise-' + id);
  } catch (err) { a.etat = 'plein'; a.panne = String((err && (err.name + ' : ' + err.message)) || err).slice(0, 120); rendrePhoto(); }
  enCours = false;
}
const photographier = (l) => { S.cible = l ? l.id : null; ouvrirCamera(); };
// Bloc « carnet » d'une fiche : déjà trouvé, ou à prendre en photo, avec ses prochaines dates.
function ajoutCarnet(l) {
  if (dansClaude) return el('a', { class: 'btn', href: SITE + '#' + adresseLieu(l), target: '_blank', rel: 'noopener', text: 'L’ajouter à mon carnet, dans l’appli' });
  const p = Carnet.meilleure(l.id), jour = brillantAujourdhui(l.id), D = DATES[l.id] || [];
  return el('div', { class: 'note carnet-fiche' + (jour || (p && p.evt) ? ' foil' : '') },
    p ? el('button', { class: 'row nu', onclick: () => aller('prise-' + p.id) }, el('img', { src: p.mini, alt: 'Ta photo de ' + l.nom, class: 'vignette' }), el('div', { class: 'grow' }, el('div', { class: 'bold', text: p.evt ? '★ Dans ton carnet, version brillante' : '✓ Dans ton carnet' }), el('div', { class: 'small mute', text: `${p.jour ? 'Le ' + dateDe(p) : 'Date inconnue'} · ${Carnet.valeur(l.id)} points` })), fleche()) : null,
    jour && !(p && p.evt) ? el('div', { class: 'bold', text: `★ Version brillante à prendre aujourd’hui : ${jour.t}${jour.a ? ', ' + jour.a : ''}` }) : null,
    el('button', { class: p ? 'btn ghost' : 'btn', onclick: () => photographier(l), text: p ? 'Reprendre une photo' : 'Je le vois : prendre la photo' }),
    el('button', { class: 'lien', onclick: () => { S.cible = l.id; ouvrirGalerie(); }, text: 'Ajouter une photo d’avant' }),
    p ? null : el('div', { class: 'small mute', text: `${enAvant(l) ? POINTS.or : POINTS.lieu} points.` }),
    D.length ? el('details', { class: 'small' }, el('summary', { text: D.length > 1 ? 'Ses dates brillantes' : 'Sa date brillante' }), D.map((e) => el('div', { class: 'jalon' }, el('b', { text: enPlage(e.j) }), el('span', {}, `${e.t}${e.a ? ', ' + e.a : ''} · `, el('a', { href: e.u, target: '_blank', rel: 'noopener', text: 'source' }))))) : null);
}
const enPlage = (j) => (j.length > 1 ? `${mdEnClair(j[0]).split(' ')[0]} au ${mdEnClair(j[j.length - 1])}` : mdEnClair(j[0]));

/* ---------- écran photo de l'appli ---------- */
function plusProche(pos) {
  let d = Infinity, l = null; for (const x of A.lieux) { const m = metres(pos, [x.lat, x.lon]); if (m < d) { d = m; l = x; } }
  return l && d < 30000 ? ` : le plus proche est « ${l.nom} », à ${enClair(d)}.` : ' : elle couvre Saumur, Paris et Nantes.';
}
const lienClaude = (t) => el('a', { class: 'btn ghost', href: PAGE_PHOTO, target: '_blank', rel: 'noopener', text: t });
// Photo d'avant qui ne dit pas où elle a été prise : la ville, puis le lieu.
const sansAccents = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'-]/g, ' ').toLowerCase();
const champJour = (a) => el('label', { class: 'jourphoto' }, el('span', {}, 'Prise le', el('span', { class: 'small mute', text: ' (laisse vide si tu ne sais plus)' })),
  el('input', { type: 'date', max: aujourdhui(), value: a.jour || '', onchange: (e) => { a.jour = /^\d{4}-\d\d-\d\d$/.test(e.target.value) && e.target.value <= aujourdhui() ? e.target.value : null; } }));
function choixMain(a) {
  const vise = a.cible && lieuParId(a.cible), jour = a.jourMain ? champJour(a) : el('div', { class: 'mute', text: 'Prise le ' + jourEnClair(a.jour) + '.' });
  if (vise) return [el('div', { class: 'stack' }, el('h2', { text: vise.nom }), jour, el('button', { class: 'btn', onclick: () => prendre(vise), text: 'Ajouter à mon carnet' }), el('button', { class: 'lien', onclick: () => { a.cible = null; a.ville = vise.v; rendrePhoto(); }, text: 'C’est un autre lieu' }))];
  const liste = el('div', { class: 'stack', id: 'lieux-main' });
  const remplir = () => {
    const mots = sansAccents(a.cherche).split(' ').filter(Boolean), n = a.combien || 8;
    const L = A.lieux.filter((l) => l.v === a.ville && mots.every((m) => sansAccents(l.nom + ' ' + l.type + ' ' + (l.commune || '')).includes(m))).sort((x, y) => !!y.fiche - !!x.fiche || enAvant(y) - enAvant(x) || x.nom.localeCompare(y.nom, 'fr'));
    liste.replaceChildren(...L.slice(0, n).map((l) => { const p = Carnet.meilleure(l.id); return el('button', { class: 'row', onclick: () => prendre(l) }, el('div', { class: 'grow' }, el('div', { class: 'bold', text: l.nom }), el('div', { class: 'mute small', text: [l.type, l.commune, p ? 'déjà dans ton carnet' : ''].filter(Boolean).join(' · ') })), el('div', { class: 'gain', text: p ? '✓' : '+' + (enAvant(l) ? POINTS.or : POINTS.lieu) })); }),
      ...(L.length ? [] : [el('div', { class: 'note', role: 'status', text: 'Aucun lieu de ce nom ici. Essaie un seul mot.' })]),
      ...(L.length > n ? [el('button', { class: 'btn ghost', onclick: () => { a.combien = n + 20; remplir(); }, text: `Voir plus (${(L.length - n).toLocaleString('fr-FR')})` })] : []));
  };
  if (a.ville) remplir();
  return [el('div', { class: 'stack' }, a.directe ? null : el('div', { class: 'mute', text: 'Cette photo ne dit pas où elle a été prise. Choisis la ville, puis le lieu.' }), jour,
    el('div', { class: 'villes3', role: 'group', 'aria-label': 'Ville' }, VILLES.map((v) => el('button', { 'aria-pressed': String(v.id === a.ville), onclick: () => { a.ville = v.id; a.combien = 0; rendrePhoto(); } }, blason(v.id, 30), v.nom)))),
  a.ville ? el('div', { class: 'stack' }, el('input', { type: 'search', class: 'champ', placeholder: 'Chercher un lieu à ' + VILLES.find((v) => v.id === a.ville).nom, 'aria-label': 'Chercher un lieu', autocomplete: 'off', value: a.cherche || '', oninput: (e) => { a.cherche = e.target.value; a.combien = 0; remplir(); } }), liste) : null];
}
function vPhotoCarnet() {
  const a = S.ajout, sortie = [entete(S.photo ? 'C’est quel lieu ?' : 'Prends un lieu en photo')];
  if (!S.photo || !a) {
    sortie.push(el('div', { class: 'note' + (S.err ? '' : ' mute'), role: 'status', text: S.err || 'Sur place, prends la photo : l’appli te propose les lieux autour de toi. Une photo d’avant ? « Mes photos », puis choisis la ville et le lieu. Tout reste dans ton téléphone.' }), ...boutonsPhoto(),
      el('div', { class: 'stack', style: 'gap:6px' }, lienClaude('Je ne sais pas ce que c’est'), el('div', { class: 'mute small', style: 'text-align:center', text: 'Ouvre ta page Claude, qui reconnaît le monument.' })));
    const der = Carnet.prises.slice().sort((x, y) => (x.quand < y.quand ? 1 : -1)).slice(0, 6);
    if (der.length) sortie.push(el('div', { class: 'stack' }, el('div', { class: 'over mute', text: 'Dernières prises' }), el('div', { class: 'mur' }, der.map(vignette))));
    return sortie;
  }
  sortie.push(el('div', { class: 'photo' }, el('img', { src: S.photo.url, alt: 'La photo prise' })));
  const textes = {
    cherche: null, choix: null,
    'sans-gps': 'Ta photo est bien prise, mais je n’ai pas ta position : sans elle, je ne peux pas savoir quel lieu ajouter. Autorise-la dans les réglages du navigateur, puis réessaie.',
    main: null,
    rien: 'Ta photo est bien prise. Aucun lieu de l’appli assez près de cet endroit' + (a.loin || !a.pos ? '.' : plusProche(a.pos)),
    plein: 'La photo n’a pas pu être gardée. Le téléphone manque peut-être de place, ou la navigation est privée.' + (a.panne ? ` (${a.panne})` : ''),
  };
  if (a.loin) sortie.push(el('div', { class: 'note', role: 'status', text: `${a.loin.nom} est à ${enClair(a.metres)} de l’endroit de la photo : approche-toi pour l’ajouter.` }));
  if (a.etat === 'cherche') sortie.push(el('div', { class: 'row', role: 'status' }, el('div', { class: 'spin' }), el('div', { class: 'grow', text: 'Je regarde où tu es…' })));
  else if (textes[a.etat]) sortie.push(el('div', { class: 'note', role: 'status', text: textes[a.etat] }));
  if (a.etat === 'sans-gps') sortie.push(el('button', { class: 'btn', onclick: () => { S.cible = a.cible; verifierPhoto(null, true); }, text: 'Réessayer' }), el('button', { class: 'btn ghost', onclick: () => { a.etat = 'main'; rendrePhoto(); }, text: 'Choisir le lieu moi-même' }));
  if (a.etat === 'main') sortie.push(...choixMain(a));
  if (a.etat === 'choix') {
    const n = a.tout ? a.proches.length : 8;
    sortie.push(el('div', { class: 'stack' }, el('div', { class: 'mute', text: `${a.jourMain ? '' : jourEnClair(a.jour) + '. '}Touche le lieu qui est sur ta photo.` }), a.jourMain ? champJour(a) : null, a.proches.slice(0, n).map(([d, l]) => { const e = a.jourMain ? null : evenement(l.id, a.jour), p = Carnet.meilleure(l.id);
      return el('button', { class: 'row' + (e ? ' foil' : ''), onclick: () => prendre(l) }, el('div', { class: 'grow' }, el('div', { class: 'bold', text: l.nom }), el('div', { class: 'mute small', text: [l.type, enClair(d), p ? 'déjà dans ton carnet' : ''].filter(Boolean).join(' · ') }), e ? el('div', { class: 'vu', text: `★ Brillant : ${e.t}` }) : null),
        el('div', { class: 'gain', text: p && (p.evt || !e) ? '✓' : '+' + ((p ? 0 : enAvant(l) ? POINTS.or : POINTS.lieu) + (e ? POINTS.brillante : 0)) })); }),
      n < a.proches.length ? el('button', { class: 'btn ghost', onclick: () => { a.tout = true; rendrePhoto(); }, text: 'Voir les autres lieux proches' }) : null));
  }
  if (a.etat !== 'cherche') sortie.push(lienClaude('Je ne sais pas ce que c’est : demander à Claude'), el('div', { class: 'duo' }, el('button', { class: 'btn ghost', onclick: () => photographier(null), text: 'Nouvelle photo' }), el('button', { class: 'btn ghost', onclick: () => { S.photo = null; S.ajout = null; rendre(); }, text: 'Abandonner' })));
  return sortie;
}

/* ---------- écran carnet ---------- */
const vignette = (p) => el('button', { class: 'vig' + (p.evt ? ' foil' : p.or ? ' or' : ''), 'aria-label': `${p.nom}, ${dateDe(p)}${p.evt ? ', version brillante' : ''}`, onclick: () => aller('prise-' + p.id) }, el('img', { src: p.mini, alt: '', loading: 'lazy' }), p.evt ? el('i', { 'aria-hidden': 'true', text: '★' }) : null);
const carte = (p) => el('button', { class: 'fichette' + (p.evt ? ' foil' : p.or ? ' or' : ''), onclick: () => aller('prise-' + p.id) }, el('div', { class: 'vue' }, el('img', { src: p.mini, alt: '', loading: 'lazy' }), p.evt ? el('i', { 'aria-hidden': 'true', text: '★' }) : null), el('div', { class: 'bold', text: p.nom }), el('div', { class: 'small', text: p.evt ? 'Version brillante' : p.or ? 'Incontournable' : 'Trouvé' }), el('div', { class: 'small mute', text: Carnet.valeur(p.lieu) + ' points' }));
function carteScore(v) {
  const s = Carnet.score(v.id);
  return el('button', { class: 'score' + (S.villeCarnet === v.id ? ' choisie' : ''), 'aria-pressed': String(S.villeCarnet === v.id), onclick: () => { S.villeCarnet = S.villeCarnet === v.id ? null : v.id; rendre(); } },
    blason(v.id, 46), el('div', { class: 'grow' },
      el('div', { class: 'ligne' }, el('div', {}, el('div', { class: 'nom', text: v.nom }), el('div', { class: 'small rang', text: s.rang })), el('div', { class: 'pts' }, el('b', { text: s.points.toLocaleString('fr-FR') }), ' points')),
      el('div', { class: 'jauge', role: 'img', 'aria-label': s.suivant ? `Encore ${s.manque} points avant ${s.suivant}` : 'Dernier rang atteint' }, el('i', { style: `width:${Math.round(Math.min(1, s.part) * 100)}%` })),
      el('div', { class: 'small mute', text: s.suivant ? `Encore ${s.manque.toLocaleString('fr-FR')} points avant « ${s.suivant} »` : 'Dernier rang atteint' }),
      el('div', { class: 'small', text: `${s.trouves.toLocaleString('fr-FR')} / ${s.tous.toLocaleString('fr-FR')} lieux · ${s.ors} / ${s.nOrs} incontournables` }), s.brillantes ? el('div', { class: 'small', text: `★ ${pluriel(s.brillantes, 'version')} ${s.brillantes > 1 ? 'brillantes' : 'brillante'}` }) : null));
}
// Toutes les dates, de la prochaine à la plus lointaine.
function prochaines() {
  const auj = aujourdhui(), an = +auj.slice(0, 4), md = auj.slice(5);
  return Object.entries(DATES).flatMap(([id, D]) => { const l = lieuParId(id); return l ? D.map((e) => { const j = e.j.find((x) => x >= md) || e.j[0], q = (j >= md ? an : an + 1) + '-' + j; return { l, e, q, jours: Math.round((Date.parse(q) - Date.parse(auj)) / 864e5) }; }) : []; }).sort((a, b) => a.jours - b.jours || enAvant(b.l) - enAvant(a.l));
}
const quandClair = (n) => (n === 0 ? 'aujourd’hui' : n === 1 ? 'demain' : n < 60 ? `dans ${n} jours` : `dans ${Math.round(n / 30.4)} mois`);
const ligneDate = (x) => el('button', { class: 'row line' + (x.jours === 0 ? ' foil' : ''), onclick: () => aller(adresseLieu(x.l)) }, el('div', { class: 'jourmois' }, el('b', { text: x.q.slice(8).replace(/^0/, '') }), el('span', { text: MOIS[+x.q.slice(5, 7) - 1].slice(0, 4) })), el('div', { class: 'grow' }, el('div', { class: 'bold', text: x.l.nom }), el('div', { class: 'small', text: x.e.t + (x.e.a ? ', ' + x.e.a : '') }), el('div', { class: 'small mute', text: VILLES.find((v) => v.id === x.l.v).nom + ' · ' + quandClair(x.jours) })), Carnet.meilleure(x.l.id) && Carnet.meilleure(x.l.id).evt ? el('div', { class: 'gain', text: '★' }) : fleche());
function vCarnet() {
  if (dansClaude) return [entete('Carnet'), el('div', { class: 'note', text: 'Ton carnet de lieux, tes photos et tes points sont dans l’appli installée sur ton téléphone : elle seule sait que tu es sur place.' }), el('a', { class: 'btn', href: SITE + '#carnet', target: '_blank', rel: 'noopener', text: 'Ouvrir mon carnet dans l’appli' })];
  const total = VILLES.reduce((s, v) => s + Carnet.score(v.id).points, 0), n = Carnet.lieux().length, onglet = S.ongletCarnet || 'lieux', filtre = S.villeCarnet;
  const sortie = [entete('Carnet'),
    el('div', { class: 'total' }, el('b', { text: total.toLocaleString('fr-FR') }), el('span', { text: total > 1 ? 'points' : 'point' }), el('span', { class: 'mute', text: `${n} ${n > 1 ? 'lieux' : 'lieu'} · ${pluriel(Carnet.prises.length, 'photo')}` })),
    el('div', { class: 'tabs3' }, [['lieux', 'Lieux'], ['photos', 'Photos'], ['dates', 'Dates']].map(([k, t]) => el('button', { 'aria-pressed': String(k === onglet), onclick: () => { S.ongletCarnet = k; rendre(); }, text: t })))];
  if (!Carnet.base) sortie.push(el('div', { class: 'note', text: 'Ce navigateur ne garde rien (navigation privée ?) : le carnet ne peut pas s’enregistrer ici.' }));
  if (onglet === 'lieux') {
    const L = Carnet.lieux(filtre).map((id) => Carnet.meilleure(id)).sort((a, b) => (a.quand < b.quand ? 1 : -1)), v = filtre || (villeIci() || VILLES[0]).id, reste = A.lieux.filter((l) => l.v === v && enAvant(l) && !Carnet.meilleure(l.id)).sort((a, b) => distance(a) - distance(b)), nb = S.toutChercher ? reste.length : 6;
    sortie.push(el('div', { class: 'stack' }, VILLES.slice().sort((a, b) => metres(repere(), a.centre) - metres(repere(), b.centre)).map(carteScore)));
    sortie.push(L.length ? el('div', { class: 'stack' }, el('h2', { text: filtre ? 'Trouvés à ' + VILLES.find((x) => x.id === filtre).nom : 'Mes lieux' }), el('div', { class: 'grille' }, L.map(carte))) : el('div', { class: 'note stack' }, el('div', { text: filtre ? 'Aucun lieu trouvé ici pour l’instant.' : 'Ton carnet est vide. Prends un premier lieu en photo, ou ajoute une photo d’avant : il apparaît ici avec ses points.' }), el('button', { class: 'btn', onclick: () => photographier(null), text: 'Prendre une photo' }), el('button', { class: 'btn ghost', onclick: () => { S.cible = null; ouvrirGalerie(); }, text: 'Ajouter une photo d’avant' })));
    if (reste.length) sortie.push(el('div', { class: 'stack' }, el('h2', { text: 'À trouver à ' + VILLES.find((x) => x.id === v).nom }), el('div', { class: 'grille' }, reste.slice(0, nb).map((l) => el('button', { class: 'fichette vide', onclick: () => aller(adresseLieu(l)) }, el('div', { class: 'vue', 'aria-hidden': 'true', text: '?' }), el('div', { class: 'bold', text: l.nom }), el('div', { class: 'small mute', text: POINTS.or + ' points' })))), nb < reste.length ? el('button', { class: 'btn ghost', onclick: () => { S.toutChercher = true; rendre(); }, text: `Voir les ${reste.length} incontournables à trouver` }) : null));
  } else if (onglet === 'photos') {
    const P = Carnet.prises.slice().sort((a, b) => ((a.jour || '') + a.quand < (b.jour || '') + b.quand ? 1 : -1));
    sortie.push(P.length ? el('div', { class: 'mur' }, P.map(vignette)) : el('div', { class: 'note mute', text: 'Pas encore de photo.' }));
    sortie.push(el('div', { class: 'stack' }, el('h2', { text: 'Garder une copie' }), el('div', { class: 'mute small', text: 'Tes photos sont seulement dans ce téléphone. Effacer les données du navigateur effacerait le carnet : enregistre une copie de temps en temps.' }),
      el('div', { class: 'duo' }, el('button', { class: 'btn ghost', onclick: sauvegarder, text: 'Enregistrer une copie' }), el('button', { class: 'btn ghost', onclick: () => document.getElementById('copie').click(), text: 'Reprendre une copie' })), el('div', { id: 'copie-dit', role: 'status', class: 'small' })));
  } else {
    const D = prochaines().filter((x) => !filtre || x.l.v === filtre), nb = S.toutesDates ? D.length : 20;
    sortie.push(el('div', { class: 'mute', text: `Un lieu photographié un jour qui compte pour lui devient brillant : ${POINTS.brillante} points de plus.` }), el('div', { class: 'stack' }, D.slice(0, nb).map(ligneDate)), nb < D.length ? el('button', { class: 'btn ghost', onclick: () => { S.toutesDates = true; rendre(); }, text: `Voir les ${D.length} dates de l’année` }) : null);
  }
  return sortie;
}
function vPrise(r) {
  const p = r.prise, l = lieuParId(p.lieu), g = S.gain && S.gain.id === p.id ? S.gain : null, img = el('img', { src: p.mini, alt: 'Ta photo de ' + p.nom });
  Carnet.photo(p.id).then((b) => { if (b) { const u = URL.createObjectURL(b); img.onload = () => URL.revokeObjectURL(u); img.src = u; } }).catch(() => {});
  const effacer = el('button', { class: 'lien rouge', onclick: () => effacer.replaceWith(el('div', { class: 'duo' }, el('button', { class: 'btn ghost', onclick: async () => { await Carnet.supprimer(p.id); majEpingles(); retour('carnet'); }, text: 'Oui, effacer' }), el('button', { class: 'btn ghost', onclick: () => rendre(), text: 'Garder' }))), text: 'Effacer cette photo' });
  return [el('div', { class: 'head' }, el('button', { class: 'back', 'aria-label': 'Retour au carnet', onclick: () => aller('carnet'), text: '‹' })),
    g ? el('div', { class: 'bravo', role: 'status' }, el('b', { text: g.points > 0 ? '+' + g.points + ' points' : 'Photo ajoutée' }), el('span', { text: [p.evt && g.points >= POINTS.brillante ? 'Version brillante !' : g.deja ? 'Ce lieu était déjà dans ton carnet.' : 'Nouveau lieu trouvé.', g.rang ? `Nouveau rang à ${g.ville} : ${g.rang}.` : ''].filter(Boolean).join(' ') })) : null,
    el('div', { class: 'grande' + (p.evt ? ' foil' : p.or ? ' or' : '') + (g ? ' neuve' : '') }, el('div', { class: 'vue' }, img), el('div', { class: 'legende' }, el('h1', { text: p.nom }), el('div', { class: 'small', text: `${VILLES.find((v) => v.id === p.ville) ? VILLES.find((v) => v.id === p.ville).nom + ' · ' : ''}${dateDe(p)}` }), p.evt ? el('div', { class: 'bold', text: `★ ${p.evt.t}${p.evt.a ? ', ' + p.evt.a : ''}` }) : null)),
    l ? el('button', { class: 'btn', onclick: () => aller(adresseLieu(l)), text: 'Ouvrir la fiche' }) : null,
    el('div', { class: 'duo' }, navigator.share ? el('button', { class: 'btn ghost', onclick: () => partager(p), text: 'Partager' }) : null, el('button', { class: 'btn ghost', onclick: () => aller('carnet'), text: 'Voir mon carnet' })), effacer];
}
async function partager(p) {
  try { const b = await Carnet.photo(p.id), f = new File([b], 'photo.jpg', { type: 'image/jpeg' }), d = { text: `${p.nom}${p.jour ? ', le ' + jourEnClair(p.jour) : ''}${p.evt ? ' : ' + p.evt.t : ''}` }; if (navigator.canShare && navigator.canShare({ files: [f] })) d.files = [f]; await navigator.share(d); } catch (e) { /* partage fermé */ }
}
// Bandeau de l'accueil : ce qui brille aujourd'hui près d'ici.
function majJour() {
  const z = document.getElementById('jour'); if (!z) return; z.replaceChildren(); if (dansClaude) return;
  const v = villeIci(), D = prochaines().filter((x) => x.jours === 0 && (!v || x.l.v === v.id) && !(Carnet.meilleure(x.l.id) || {}).evt).sort((a, b) => distance(a.l) - distance(b.l));
  if (D.length) z.append(el('div', { class: 'stack' }, el('div', { class: 'over', text: 'Brillant aujourd’hui' }), D.slice(0, 3).map(ligneDate)));
}

/* ---------- copie du carnet ---------- */
const enTexte = (b) => new Promise((ok, non) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = non; r.readAsDataURL(b); });
const direCopie = (t) => { const z = document.getElementById('copie-dit'); if (z) z.textContent = t; };
async function sauvegarder() {
  if (!Carnet.prises.length) { direCopie('Ton carnet est vide.'); return; }
  try {
    const morceaux = ['{"carnet":1,"prises":[\n']; for (const [i, p] of Carnet.prises.entries()) { const { id, ...x } = p; x.photo = await enTexte(await Carnet.photo(id)); morceaux.push((i ? ',\n' : '') + JSON.stringify(x)); } morceaux.push('\n]}');
    const a = el('a', { href: URL.createObjectURL(new Blob(morceaux, { type: 'application/json' })), download: `carnet-${aujourdhui()}.json` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); direCopie('Copie enregistrée dans tes téléchargements.');
  } catch (e) { direCopie('La copie n’a pas pu être faite.'); }
}
async function reprendreCopie(f) {
  const image = (s) => typeof s === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s), texte = (s, n) => String(s == null ? '' : s).slice(0, n);
  try {
    const d = JSON.parse(await f.text()); if (d.carnet !== 1 || !Array.isArray(d.prises)) throw new Error('format');
    const deja = new Set(Carnet.prises.map((p) => p.lieu + p.quand)); let n = 0;
    for (const p of d.prises) {
      if (!p || !image(p.mini) || !image(p.photo) || !(p.jour === null || /^\d{4}-\d\d-\d\d$/.test(p.jour)) || deja.has(p.lieu + p.quand)) continue;
      const u = p.evt && /^https:\/\//.test(p.evt.u) ? p.evt.u : '', o = Uint8Array.from(atob(p.photo.split(',')[1]), (c) => c.charCodeAt(0));
      await Carnet.ajouter({ lieu: texte(p.lieu, 60), nom: texte(p.nom, 160), ville: texte(p.ville, 30), or: p.or ? 1 : 0, main: p.main ? 1 : 0, jour: p.jour, quand: texte(p.quand, 30), evt: p.evt ? { t: texte(p.evt.t, 160), a: Number(p.evt.a) || null, u } : null, mini: p.mini, photo: new Blob([o], { type: 'image/jpeg' }) }); n++;
    }
    majEpingles(); rendre(); direCopie(n ? `${pluriel(n, 'photo')} de retour dans ton carnet.` : 'Tout était déjà dans ton carnet.');
  } catch (e) { direCopie('Ce fichier n’est pas une copie de carnet lisible.'); }
}
