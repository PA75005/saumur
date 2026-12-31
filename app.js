// Appli Saumur v0.14, interface. Carte et lieux proches : autour.js et fond.js. Prise de photo : appareil.js. Carnet, points et dates : carnet.js. Régions : pays.js.
// La même page marche à deux endroits :
//   - sur son adresse web (GitHub Pages) : position du téléphone, carnet de photos, points ; un bouton ouvre la page Claude pour reconnaître un monument ;
//   - publiée comme page privée Claude : la photo est lue par Claude, avec l'abonnement de la personne connectée, sans clé API ;
//     la position du téléphone y est interdite par Claude, donc pas de carnet.
// La reconnaissance par server.js et une clé API reste dans la v0.7, pour une future appli de store.
const dansClaude = !!(window.claude && window.claude.use);
const PAGE_PHOTO = 'https://claude.ai/artifact/RojCRhdfovUfLZS8Y5W2sB#photo';
const utiliser = (nom) => (dansClaude ? window.claude.use(nom).catch(() => null) : Promise.resolve(null));

const app = document.getElementById('app');
const S = { photo: null, result: null, busy: false, err: '', tab: 'histoire', audio: false, vus: {}, ajout: null, cible: null, gain: null };
let MONUMENTS = [], PARCOURS = [], db = null, voix = null, demande = null;
const parId = (id) => MONUMENTS.find((m) => m.id === id);
const villeDe = (m) => m.ville || 'saumur'; // les douze premières fiches, celles de Saumur, n'ont pas de champ ville

function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.append(...siecles(v));
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
// « XVIIe » s'affiche avec un e en exposant. Toujours du texte, jamais du HTML.
function siecles(texte) {
  const out = []; let fin = 0;
  for (const m of String(texte).matchAll(/\b([IVX]+)(er|e)\b/g)) {
    const sup = document.createElement('sup'); sup.textContent = m[2];
    out.push(texte.slice(fin, m.index) + m[1], sup); fin = m.index + m[0].length;
  }
  out.push(String(texte).slice(fin));
  return out;
}

/* ---------- navigation ----------
   Chaque écran a son adresse (#lieu-chateau, #etape-1-3, #vu-chateau) : le bouton retour du téléphone
   revient à l'écran d'avant, et recharger la page garde la fiche ouverte. */
const defilement = {};
let pile = [];
function route() {
  const h = location.hash.slice(1);
  let m;
  if ((m = h.match(/^lieu-(.+)$/)) && parId(m[1])) return { vue: 'fiche', fiche: parId(m[1]), de: 'accueil' };
  if ((m = h.match(/^vu-(.+)$/)) && parId(m[1])) return { vue: 'fiche', fiche: parId(m[1]), de: 'photo' };
  if ((m = h.match(/^etape-(\d+)-(\d+)$/))) {
    const pi = m[1] - 1, si = m[2] - 1, e = PARCOURS[pi] && PARCOURS[pi].etapes[si];
    if (e) return { vue: 'fiche', fiche: parId(e.id), de: 'parcours', pi, si };
  }
  if ((m = h.match(/^pres-(.+)$/)) && parId(m[1])) return { vue: 'fiche', fiche: parId(m[1]), de: 'accueil' }; // lieu qui a reçu sa fiche complète depuis
  if ((m = h.match(/^pres-(.+)$/)) && lieuParId(m[1])) return { vue: 'pres', lieu: lieuParId(m[1]), de: 'accueil' };
  if ((m = h.match(/^prise-(\d+)$/))) { const p = Carnet.prises.find((x) => x.id === +m[1]); return p ? { vue: 'prise', prise: p, de: 'carnet' } : { vue: 'carnet' }; }
  if (h === 'pays') return { vue: 'pays', de: 'accueil' };
  if ((m = h.match(/^pays-(.+)$/)) && paysParId(m[1])) return { vue: 'pays', pays: paysParId(m[1]), de: 'accueil' };
  return { vue: ['photo', 'parcours', 'carnet'].includes(h) ? h : 'accueil' };
}
const aller = (h) => { if (location.hash === '#' + h) rendre(); else location.hash = h; };
function retour(parent) {
  if (pile[pile.length - 2] === parent) history.back(); else aller(parent);
}
addEventListener('hashchange', () => {
  const h = location.hash.slice(1) || 'accueil', avant = pile[pile.length - 1];
  if (h === avant) return;
  defilement[avant] = scrollY;
  const recule = pile[pile.length - 2] === h;
  if (recule) pile.pop(); else pile.push(h);
  stopAudio(); S.tab = 'histoire'; if (A.pleine && h !== 'accueil') pleinEcran(false); if (/^prise-/.test(avant)) S.gain = null;
  rendre(); scrollTo(0, recule ? defilement[h] || 0 : 0);
});

/* ---------- installation sur l'écran d'accueil (adresse web seulement) ---------- */
let invite = null; // Android : la demande d'installation, gardée jusqu'à ce que la personne touche le bouton
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); invite = e; if (route().vue === 'accueil') majInstaller(); });
addEventListener('appinstalled', () => { invite = null; majInstaller(true); });
function majInstaller(faite) {
  const z = document.getElementById('installer'); if (!z) return;
  let plusTard = false; try { plusTard = !!localStorage.getItem('saumur.installer'); } catch (e) { /* sans effet */ }
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), android = /Android/.test(navigator.userAgent);
  const deja = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  z.replaceChildren(); if (faite || deja || plusTard || dansClaude || !(invite || iphone || android)) return;
  const fermer = () => { try { localStorage.setItem('saumur.installer', 'non'); } catch (e) { /* sans effet */ } z.replaceChildren(); };
  z.append(el('div', { class: 'note installer' }, el('div', { class: 'bold', text: 'Installer l’appli sur ce téléphone' }),
    el('div', { class: 'mute', text: invite ? 'Elle aura son icône et s’ouvrira en plein écran.' : iphone ? 'Dans Safari, touche le bouton Partager, puis « Sur l’écran d’accueil ».' : 'Ouvre le menu du navigateur (les trois points), puis « Ajouter à l’écran d’accueil ».' }),
    el('div', { class: 'duo' }, invite ? el('button', { class: 'btn', onclick: async () => { const i = invite; invite = null; i.prompt(); const r = await i.userChoice.catch(() => null); if (r && r.outcome === 'accepted') majInstaller(true); else fermer(); }, text: 'Installer' }) : null,
      el('button', { class: 'btn ghost', onclick: fermer, text: invite ? 'Plus tard' : 'J’ai compris' }))));
}

/* ---------- photo ---------- */
async function onFile(f, directe) {
  let image; try { image = await decoder(f); } catch (e) { illisible(); return; }
  await recevoir(image, f, directe);
}
const illisible = () => { S.photo = null; S.result = null; S.ajout = null; S.err = "Cette image n'a pas pu être lue. Essaie une photo JPEG ou PNG."; aller('photo'); };
// image : une photo décodée, ou l'image prise par l'appareil photo de l'appli (sans fichier).
async function recevoir(bmp, f, directe) {
  if (demande) { const d = demande; demande = null; d.abort(); }
  try {
    // 1568 px et 1,15 million de pixels au plus : au-delà, Claude réduit l'image et les positions seraient décalées.
    const k = Math.min(1, 1568 / Math.max(bmp.width, bmp.height), Math.sqrt(1.15e6 / (bmp.width * bmp.height)));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
    S.photo = { url: c.toDataURL('image/jpeg', 0.88), blob, toile: c, largeur: c.width, hauteur: c.height };
    S.result = null; S.err = ''; S.busy = false; S.ajout = null;
    aller('photo'); if (dansClaude) analyser(); else verifierPhoto(f, directe);
  } catch (e) { illisible(); }
}

function consigne(photo) {
  // Les plus proches de l'endroit regardé quand la carte est sur une ville, plus les lieux les plus connus ; sinon les plus connus des trois villes.
  const v = villeIci(), connus = [...new Set([...(v ? A.lieux.filter((l) => l.v === v.id && (enAvant(l) || !A.pos)).slice(0, 60) : []), ...(v && A.pos ? A.lieux.map((l) => [distance(l), l]).sort((a, b) => a[0] - b[0]).slice(0, 60).map((x) => x[1]) : []), ...(v ? [v] : VILLES).flatMap((x) => (x.connus || []).map(lieuParId)), ...MONUMENTS.filter((m) => !v || villeDe(m) === v.id).map((m) => lieuParId(m.id) || m)].filter(Boolean))].slice(0, 260);
  const ou = v ? (v.id === 'saumur' ? 'Saumur (Maine-et-Loire)' : v.nom) : 'Saumur, Paris ou Nantes';
  return `Tu es un guide du patrimoine de ${ou}. L'image jointe est une photo prise par un promeneur, très probablement à ${ou} ou dans les environs.
Repère les monuments, bâtiments remarquables, ponts, églises ou sites reconnaissables qui y sont visibles. Ignore les personnes.
N'invente rien : si tu hésites, mets "confiance" à "probable" ; si tu ne reconnais rien, renvoie une liste vide. Si la photo n'est pas prise à ${ou}, dis-le dans "lieu".

Voici les monuments qui ont une fiche dans l'appli (identifiant : nom) :
${connus.map((m) => `- ${m.id} : ${m.nom}`).join('\n')}

Quand un monument de la photo est dans cette liste, donne son identifiant dans "id". Sinon mets "id" à null et donne quand même son nom.
Dans "lieu", dis en une courte phrase où la photo semble prise.
L'image mesure ${photo.largeur} x ${photo.hauteur} pixels. x et y donnent le centre du monument en pixels, depuis le coin en haut à gauche. Huit monuments au maximum, de gauche à droite.

Réponds seulement avec un objet JSON de cette forme :
{"lieu": "...", "monuments": [{"id": "${connus[0].id}", "nom": "...", "type": "...", "epoque": "...", "x": 640, "y": 210, "confiance": "sûr"}]}`;
}
const borne = (n, a, b) => Math.max(a, Math.min(b, Number.isFinite(Number(n)) ? Number(n) : 50));
function nettoyer(json, photo) {
  const liste = Array.isArray(json && json.monuments) ? json.monuments : [];
  return {
    lieu: String((json && json.lieu) || '').slice(0, 200),
    monuments: liste.slice(0, 8).filter((m) => m && m.nom).map((m) => ({
      id: parId(m.id) || lieuParId(m.id) ? m.id : null,
      nom: String(m.nom).slice(0, 90), type: String(m.type || '').slice(0, 40), epoque: String(m.epoque || '').slice(0, 40),
      x: borne((m.x / photo.largeur) * 100, 4, 96), y: borne((m.y / photo.hauteur) * 100, 6, 94),
      sur: m.confiance !== 'probable',
    })),
  };
}
async function reconnaitre(photo, signal) {
  if (dansClaude) { // l'adresse web ne lit pas les photos elle-même : elle ouvre cette page
    const sample = await utiliser('sample');
    const limites = sample && await sample.limits().catch(() => null);
    if (!sample || !limites || !limites.images) throw { code: 'indisponible' };
    return nettoyer(await sample.json(consigne(photo), { images: [photo.blob], signal }), photo);
  }
  throw { code: 'indisponible' };
}
const INDISPO = "La reconnaissance photo n'est pas disponible ici. Tu peux quand même ouvrir chaque lieu depuis l'accueil.";
const MESSAGES = {
  indisponible: "La reconnaissance marche quand la page est ouverte dans Claude, avec ton compte connecté. Les fiches et les parcours restent ouverts.",
  images_unavailable: INDISPO, sampling_disabled: INDISPO, capability_disabled: INDISPO, capability_removed: INDISPO, not_declared: INDISPO,
  not_granted: "Claude n'a pas l'autorisation de lire tes photos sur cette page. Recharge la page et accepte la demande pour l'activer.",
  session_expired: 'Ta connexion à Claude a expiré. Reconnecte-toi, puis réessaie.',
  rate_limited: 'Limite atteinte pour le moment. Réessaie un peu plus tard.',
  image_rejected: "Cette image n'a pas pu être envoyée. Essaie une autre photo.",
  invalid_json: "La réponse n'était pas lisible. Réessaie.",
};
async function analyser() {
  if (!S.photo || S.busy) return;
  const ctl = demande = new AbortController(), photo = S.photo;
  S.busy = true; S.err = ''; S.result = null; rendrePhoto();
  try {
    const r = await reconnaitre(photo, ctl.signal);
    if (demande !== ctl) return;
    S.result = r; r.monuments.forEach((m) => m.id && retenir(m.id));
  } catch (e) {
    if (demande !== ctl) return;
    const code = e && (e.code || e.name);
    if (code === 'cancelled' || code === 'AbortError') S.err = 'Recherche arrêtée.';
    else S.err = MESSAGES[code] || "L'analyse n'a pas abouti. Vérifie ta connexion puis réessaie.";
  }
  demande = null; S.busy = false; rendrePhoto();
}
const rendrePhoto = () => { if (route().vue === 'photo') rendre(); };

/* ---------- lieux reconnus par Claude : gardés avec la page Claude ---------- */
function local(v) {
  try {
    if (v === undefined) return JSON.parse(localStorage.getItem('saumur.vus') || '{}');
    localStorage.setItem('saumur.vus', JSON.stringify(v));
  } catch (e) { /* stockage refusé : on garde en mémoire */ }
  return {};
}
function retenir(id) {
  const quand = new Date().toISOString();
  S.vus[id] = quand; local(S.vus);
  if (db) db.doc('decouvertes/' + id).set({ vu_le: quand }).catch(() => {});
}
async function brancherMemoire() {
  db = await utiliser('db');
  if (!db) return;
  db.collection('decouvertes').onSnapshot((snap) => {
    snap.docs.forEach((d) => { const x = d.data(); if (x && x.vu_le) S.vus[d.id] = String(x.vu_le); });
    const v = route().vue; if (v === 'accueil') majListe(); else if (v === 'photo' && !S.photo) rendre();
  }, () => {});
}

/* ---------- audio : voix enregistrée de la fiche, sinon voix de Claude si elle est offerte, sinon voix du téléphone ---------- */
const ORDINAUX = ['', 'premier', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième', 'onzième', 'douzième', 'treizième', 'quatorzième', 'quinzième', 'seizième', 'dix-septième', 'dix-huitième', 'dix-neuvième', 'vingtième', 'vingt et unième'];
function aDire(t) {
  const val = { I: 1, V: 5, X: 10 };
  return t.replace(/\b([IVX]+)(er|e)\b/g, (tout, r) => {
    let n = 0; for (let i = 0; i < r.length; i++) n += val[r[i]] < (val[r[i + 1]] || 0) ? -val[r[i]] : val[r[i]];
    return ORDINAUX[n] || tout;
  });
}
let lecture = 0;
const audioPossible = () => !!voix || 'speechSynthesis' in window;
async function parler(textes) {
  const moi = ++lecture, fini = () => { if (moi === lecture) { S.audio = false; majAudio(); } };
  S.audio = true; majAudio();
  if (voix) {
    try { await voix.speak(textes.map((text) => ({ text })), { language: 'fr' }); return fini(); }
    catch (e) { if (moi !== lecture || !['not_granted', 'capability_disabled', 'upstream_error', 'invalid_request'].includes(e && e.code)) return fini(); }
  }
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return fini();
  speechSynthesis.cancel();
  textes.forEach((t, i) => {
    const u = new SpeechSynthesisUtterance(t); u.lang = 'fr-FR'; u.rate = 0.95;
    if (i === textes.length - 1) { u.onend = fini; u.onerror = fini; }
    speechSynthesis.speak(u);
  });
}
// Voix enregistrée : un fichier par fiche, rangé dans l'appli. Demandé dès l'ouverture de la fiche, il part au premier appui et reste dans le téléphone.
let son = null;
function preparerVoix(m) {
  if (!m.voix || (son && son.id === m.id)) return;
  if (son && son.blob) URL.revokeObjectURL(son.blob);
  const s = son = { id: m.id, a: new Audio(), url: 'voix/' + m.voix, blob: '' }; s.a.preload = 'none';
  fetch(s.url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status)))).then((b) => { if (son === s) s.blob = URL.createObjectURL(b); }).catch(() => { /* pas de réseau : la voix du téléphone prendra la suite */ });
}
function ecouter(m, textes) {
  preparerVoix(m);
  const moi = ++lecture, a = son.a;
  // L'adresse du fichier d'abord, la copie gardée ensuite (Safari refuse parfois de lire une copie), la voix du téléphone en dernier.
  const pistes = (navigator.onLine === false ? [son.blob, son.url] : [son.url, son.blob]).filter(Boolean);
  const suivante = () => {
    if (moi !== lecture) return;
    if (!pistes.length) { a.onerror = null; a.removeAttribute('src'); parler(textes); return; }
    a.src = pistes.shift(); jouer();
  };
  const jouer = () => {
    let vu = false; const rate = () => { if (!vu) { vu = true; suivante(); } };
    a.onerror = rate; a.play().catch((e) => { if (e && e.name !== 'AbortError') rate(); });
  };
  S.audio = true; majAudio();
  a.onended = () => { if (moi === lecture) { S.audio = false; majAudio(); } };
  if (a.src && !a.error) jouer(); else suivante(); // déjà commencée : elle reprend où elle s'était arrêtée
}
const enPause = () => !!son && (route().fiche || {}).id === son.id && son.a.currentTime > 1 && !son.a.ended;
function stopAudio() {
  lecture++; S.audio = false;
  if (son) son.a.pause();
  if (voix) try { voix.stop(); } catch (e) { /* rien ne jouait */ }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
function basculerAudio(m) {
  if (S.audio) { stopAudio(); majAudio(); return; }
  const textes = [m.nom + '.', m.resume, ...m.histoire, ...m.architecture, ...m.anecdotes].filter(Boolean).map(aDire);
  if (m.voix) ecouter(m, textes); else parler(textes);
}
function majAudio() {
  const b = document.getElementById('lire'); if (!b) return;
  b.textContent = S.audio ? '■' : '▶'; b.setAttribute('aria-label', S.audio ? 'Arrêter la lecture' : 'Écouter la fiche');
  document.getElementById('lire-t').textContent = S.audio ? 'Lecture en cours…' : enPause() ? 'Reprendre la lecture' : 'Écouter la fiche';
}

/* ---------- vues ---------- */
const fleche = () => el('span', { class: 'mute', 'aria-hidden': 'true', text: '›' });
const ligne = (m, cls) => el('button', { class: cls, onclick: () => aller(adresseLieu(m)) },
  el('div', { class: 'grow' }, el('div', { class: 'bold', text: m.nom }), el('div', { class: 'mute small', text: [m.type, m.epoque || m.commune].filter(Boolean).join(' · ') })), fleche());
const boutonsPhoto = () => [el('div', { class: 'duo' }, el('button', { class: 'btn', onclick: () => { S.cible = null; ouvrirCamera(); }, text: 'Prendre une photo' }), el('button', { class: 'btn ghost', onclick: () => { S.cible = null; ouvrirGalerie(); }, text: 'Mes photos' }))];
function decouvertes() {
  const h = Object.keys(S.vus).sort((a, b) => (S.vus[a] < S.vus[b] ? 1 : -1)).map(lieuParId).filter(Boolean);
  return h.length ? el('div', { class: 'stack' }, el('div', { class: 'over mute', text: `Lieux reconnus par Claude · ${h.length}` }), h.map((l) => ligne(l, 'row'))) : null;
}
// Écarte les pastilles trop proches, pour que chacune reste lisible et touchable.
function placer(ms, photo) {
  const L = Math.min(480, innerWidth - 40), H = (L * photo.hauteur) / photo.largeur, mini = 36;
  const pts = ms.map((m) => ({ x: (m.x / 100) * L, y: (m.y / 100) * H }));
  for (let t = 0; t < 40; t++) {
    let bouge = false;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j]; let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= mini) continue;
      if (d < 1) { dx = 1; dy = 0; d = 1; }
      const p = (mini - d) / 2 + 0.5; bouge = true;
      a.x -= (dx / d) * p; a.y -= (dy / d) * p; b.x += (dx / d) * p; b.y += (dy / d) * p;
    }
    pts.forEach((p) => { p.x = borne(p.x, 18, L - 18); p.y = borne(p.y, 18, H - 18); });
    if (!bouge) break;
  }
  return pts.map((p) => 'left:' + (p.x / L) * 100 + '%;top:' + (p.y / H) * 100 + '%');
}
const vers = (id) => (parId(id) ? 'vu-' : 'pres-') + id;
function viser(i) {
  const r = document.getElementById('reconnu-' + i); if (!r) return;
  document.querySelectorAll('.vise').forEach((e) => e.classList.remove('vise'));
  r.classList.add('vise'); r.scrollIntoView({ block: 'center' });
}
function vPhoto() {
  if (!dansClaude) return vPhotoCarnet();
  const out = [entete(S.photo ? 'Ta photo, décodée' : 'Décoder une photo')];
  if (!S.photo) {
    out.push(el('div', { class: 'note' + (S.err ? '' : ' mute'), text: S.err || 'Claude reconnaît les monuments de ta photo et ouvre leur fiche. Cadre large, avec le monument bien visible.' }),
      ...boutonsPhoto(), decouvertes());
    return out;
  }
  const ms = S.result ? S.result.monuments : [], places = placer(ms, S.photo);
  out.push(el('div', { class: 'photo' }, el('img', { src: S.photo.url, alt: 'La photo analysée' }),
    ms.map((m, i) => el('button', { class: 'pin', 'aria-label': m.nom, style: places[i], onclick: m.id ? () => aller(vers(m.id)) : () => viser(i) }, el('span', { text: String(i + 1) })))));
  if (S.busy) out.push(el('div', { class: 'row' }, el('div', { class: 'spin' }), el('div', { class: 'grow' }, el('div', { text: 'Je cherche les monuments…' }), el('div', { class: 'mute small', text: 'Souvent moins d’une minute.' })), el('button', { class: 'lien', onclick: () => demande && demande.abort(), text: 'Arrêter' })));
  if (S.err) out.push(el('div', { class: 'note', text: S.err }), el('button', { class: 'btn ghost', onclick: analyser, text: 'Réessayer' }));
  if (S.result) {
    if (S.result.lieu) out.push(el('div', { class: 'mute', text: S.result.lieu }));
    if (!ms.length) out.push(el('div', { class: 'note', text: 'Je ne reconnais aucun monument sur cette photo. Essaie un cadrage plus large ou plus net.' }));
    else out.push(el('div', { class: 'stack' }, el('div', { class: 'over mute', text: ms.length + (ms.length > 1 ? ' lieux reconnus' : ' lieu reconnu') }),
      ms.map((m, i) => el(m.id ? 'button' : 'div', { class: m.id ? 'row' : 'row sans', id: 'reconnu-' + i, onclick: m.id ? () => aller(vers(m.id)) : null }, el('div', { class: 'num', text: String(i + 1) }),
        el('div', { class: 'grow' }, el('div', { class: 'bold', text: m.nom }), el('div', { class: 'mute small', text: [m.type, m.epoque, m.sur ? '' : 'à confirmer', m.id ? '' : 'pas encore de fiche'].filter(Boolean).join(' · ') })),
        m.id ? fleche() : null))));
  }
  if (!S.busy) out.push(el('div', { class: 'duo' }, el('button', { class: 'btn ghost', onclick: ouvrirCamera, text: 'Nouvelle photo' }), el('button', { class: 'btn ghost', onclick: ouvrirGalerie, text: 'Mes photos' })));
  return out;
}
function vFiche(r) {
  const m = r.fiche;
  const out = [el('div', { class: 'head' }, el('button', { class: 'back', 'aria-label': 'Retour', onclick: () => retour(r.de), text: '‹' }),
    r.de === 'parcours' ? el('div', { class: 'over', text: 'Étape ' + (r.si + 1) + ' sur ' + PARCOURS[r.pi].etapes.length }) : null)];
  const vu = r.de === 'photo' && S.photo && S.result ? S.result.monuments.find((x) => x.id === m.id) : null;
  if (vu) out.push(el('div', { class: 'photo crop' }, el('img', { src: S.photo.url, alt: 'Ta photo, agrandie sur ' + m.nom, style: `object-position:${vu.x}% ${vu.y}%;transform-origin:${vu.x}% ${vu.y}%` })));
  out.push(el('div', { class: 'stack', style: 'gap:6px' }, el('div', { class: 'over', text: m.epoque }), el('h1', { text: m.nom }), el('div', { class: 'mute', text: m.resume })));
  const ici = lieuParId(m.id);
  if (ici) out.push(ajoutCarnet(ici), el('div', { class: 'stack' }, el('div', { class: 'small mute', text: phraseDistance(ici) }), el('div', { class: 'duo' }, itineraire(ici), el('button', { class: 'btn ghost', onclick: () => surLaCarte(ici), text: 'Voir sur la carte' }))));
  preparerVoix(m);
  if (audioPossible() || m.voix) out.push(el('div', { class: 'audio' }, el('button', { id: 'lire', 'aria-label': 'Écouter la fiche', onclick: () => basculerAudio(m), text: '▶' }), el('div', { class: 'bold', id: 'lire-t', text: 'Écouter la fiche' })));
  const corps = el('div', { class: 'stack', style: 'gap:14px' });
  const onglets = () => corps.replaceChildren(
    el('div', { class: 'tabs3' }, [['histoire', 'Histoire'], ['architecture', 'Architecture'], ['anecdotes', 'Anecdotes']].map((t) => el('button', { 'aria-pressed': String(S.tab === t[0]), onclick: () => { S.tab = t[0]; onglets(); }, text: t[1] }))),
    ...m[S.tab].map((p) => el('p', { class: 'para', text: p })));
  onglets(); out.push(corps);
  if (m.chronologie.length) {
    const long = m.chronologie.some((c) => c.date.length > 11);
    out.push(el('div', { class: 'stack', style: 'gap:12px' }, el('h2', { text: 'Chronologie' }), m.chronologie.map((c) => el('div', { class: long ? 'date long' : 'date' }, el('b', { text: c.date }), el('span', { text: c.texte })))));
  }
  if (m.a_reperer.length) out.push(el('div', { class: 'stack' }, el('h2', { text: 'À repérer sur place' }), m.a_reperer.map((p) => el('div', { class: 'note', text: p }))));
  if (m.epoque_img) out.push(el('div', { class: 'stack' }, el('h2', { text: 'Avant / maintenant' }),
    el('div', { class: 'epoque' }, el('img', { src: m.epoque_img, alt: m.nom + ", photo d'époque" }), vu ? el('img', { src: S.photo.url, alt: m.nom + " aujourd'hui", style: 'object-position:' + vu.x + '% ' + vu.y + '%' }) : null)));
  else out.push(el('div', { class: 'stack' }, el('h2', { text: "Photos d'époque" }), el('a', { class: 'btn ghost', target: '_blank', rel: 'noopener', href: 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent('carte postale ancienne ' + m.nom + ' ' + VILLES.find((v) => v.id === villeDe(m)).nom), text: 'Chercher sur Google Images' })));
  if (m.sources.length) out.push(el('div', { class: 'stack', style: 'gap:6px' }, el('div', { class: 'over mute', text: 'Sources' }), m.sources.map((s) => el('a', { href: s.url, target: '_blank', rel: 'noopener', class: 'small', style: 'overflow-wrap:anywhere;padding:6px 0', text: s.titre }))));
  if (m.une_source) out.push(el('div', { class: 'note mute', text: 'Fiche écrite d’après cet article, pas encore recoupée avec une deuxième source.' }));
  else if (!m.verifie) out.push(el('div', { class: 'note mute', text: 'Fiche en première version : une partie de ses dates et de ses faits reste à vérifier.' }));
  if (r.de === 'parcours') {
    const suivant = PARCOURS[r.pi].etapes[r.si + 1];
    out.push(suivant
      ? el('button', { class: 'btn', onclick: () => aller('etape-' + (r.pi + 1) + '-' + (r.si + 2)), text: 'Étape suivante : ' + parId(suivant.id).nom })
      : el('button', { class: 'btn', onclick: () => aller('parcours'), text: 'Parcours terminé' }));
  }
  return out;
}
// Longueur d'un parcours : les étapes reliées en ligne droite, donc un minimum. Vide si une étape n'a pas de position.
function auMoins(p) {
  const pts = p.etapes.map((e) => lieuParId(e.id)); if (pts.some((l) => !l)) return '';
  const m = pts.slice(1).reduce((t, l, i) => t + metres([pts[i].lat, pts[i].lon], [l.lat, l.lon]), 0);
  return 'au moins ' + (Math.floor(m / 100) / 10).toLocaleString('fr-FR') + ' km';
}
function vParcours() {
  // La ville où l'on est d'abord, puis les autres, de la plus proche à la plus lointaine.
  const villes = VILLES.slice().sort((a, b) => metres(repere(), a.centre) - metres(repere(), b.centre));
  return [el('div', { class: 'stack', style: 'gap:6px' }, entete('Parcours'), el('div', { class: 'mute', text: 'Des balades guidées, avec la fiche audio à chaque étape.' })),
    villes.map((v) => [el('div', { class: 'ville-parcours' }, blason(v.id, 30), el('h2', { text: v.nom })),
      PARCOURS.map((p, pi) => (p.ville !== v.id ? null : el('div', { class: 'pc' }, el('div', {}, el('div', { class: 'over', text: [p.etapes.length + ' étapes', auMoins(p), p.mode].filter(Boolean).join(' · ') }), el('h2', { style: 'margin-top:4px', text: p.titre })),
        el('div', { class: 'stack', style: 'gap:12px' }, p.etapes.map((e, si) => el('button', { class: 'step', onclick: () => aller('etape-' + (pi + 1) + '-' + (si + 1)) }, el('i', { text: String(si + 1) }), el('div', { class: 'grow' }, el('div', { class: 'bold', text: parId(e.id).nom }), el('div', { class: 'mute small', text: e.note }))))),
        el('button', { class: 'btn', onclick: () => aller('etape-' + (pi + 1) + '-1'), text: 'Démarrer le parcours' }))))])].flat(3);
}
function rendre() {
  if (!S.pret) return; // les fiches ne sont pas encore là
  const r = route();
  app.replaceChildren(...{ accueil: vAutour, photo: vPhoto, fiche: vFiche, parcours: vParcours, pres: vPres, carnet: vCarnet, prise: vPrise, pays: vPays }[r.vue](r).flat().filter(Boolean));
  if (r.vue === 'accueil') { majInstaller(); carteAffichee(); majAccueil(); }
  majBlason();
  if (S.audio || enPause()) majAudio();
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.dataset.v === (r.de || r.vue)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}
brancherChamps();
document.getElementById('copie').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) reprendreCopie(f); });

(async function demarrer() {
  try { history.scrollRestoration = 'manual'; } catch (e) { /* cadre qui refuse : sans effet */ }
  try {
    const lire = (f) => fetch(f).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
    let fiches, cartes;
    [PARCOURS, VILLES, DATES, PAYS, CONTOURS, cartes, ...fiches] = await Promise.all(['parcours', 'villes', 'dates', 'pays', 'contours', 'carte', 'monuments', 'fiches-paris', 'fiches-nantes'].map((f) => lire('data/' + f + '.json?v=0.14')));
    MONUMENTS = fiches.flat(); CARTES = new Set(cartes);
    // La carte d'abord ; les listes de lieux et le carnet arrivent pendant qu'elle se dessine.
    const lieux = chargerLieux(true), carnet = Carnet.ouvrir(); creerCarte(); positionAuDepart(true); await Promise.all([lieux, carnet]); majEpingles();
  } catch (e) {
    console.warn(e);
    app.replaceChildren(el('div', { class: 'note', text: "Les fiches n'ont pas pu être chargées. Recharge la page." }));
    return;
  }
  if (dansClaude) S.vus = local() || {};
  pile = [location.hash.slice(1) || 'accueil']; S.pret = true;
  rendre();
  positionAuDepart(); reprendreApresPhoto();
  brancherMemoire();
  // Hors réseau : l'appli et la carte restent disponibles.
  if (!dansClaude && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  utiliser('tts').then((t) => { if (t) { voix = t; if (route().vue === 'fiche' && !document.getElementById('lire')) rendre(); } });
})();
