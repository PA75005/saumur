// Prendre une photo. Deux chemins :
//   1. l'appareil photo dans l'appli (adresse web) : on ne quitte jamais la page, donc le téléphone ne peut pas la fermer pendant la prise ;
//   2. celui du téléphone, par un champ de fichier : page Claude, vieux navigateur, ou accès refusé.
// Aucun échec ne reste muet : si rien ne s'ouvre ou si aucune photo ne revient, l'écran le dit et propose une autre façon.
const V = { boite: null, video: null, dit: null, bouton: null, flux: null, tour: 0, fini: null };
const IPHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const peutViser = () => !dansClaude && isSecureContext && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const ouvrirCamera = () => (peutViser() ? ouvrirViseur() : parTelephone('cam'));
const ouvrirGalerie = () => parTelephone('gal');

/* ---------- 1. l'appareil photo dans l'appli ---------- */
function ouvrirViseur() {
  if (V.boite) return;
  V.video = el('video', { playsinline: true, autoplay: true, 'aria-label': 'Ce que voit l’appareil photo' }); V.video.muted = true;
  V.video.addEventListener('loadeddata', viseurPret); V.video.addEventListener('playing', viseurPret);
  V.dit = el('div', { class: 'viseur-dit', role: 'status' });
  V.bouton = el('button', { class: 'declencheur', 'aria-label': 'Prendre la photo', disabled: true, onclick: declencher });
  V.boite = el('div', { class: 'viseur', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Appareil photo' }, V.video, V.dit,
    el('div', { class: 'viseur-bas' }, el('button', { class: 'lien', onclick: () => fermerViseur(), text: 'Fermer' }), V.bouton, el('button', { class: 'lien', onclick: ouvrirGalerie, text: 'Mes photos' })));
  document.body.append(V.boite); document.documentElement.classList.add('vise-ouvert');
  history.pushState({ viseur: 1 }, ''); // le bouton retour du téléphone ferme l'appareil photo, sans quitter l'écran
  demarrerFlux();
}
const arreterFlux = () => { if (V.flux) V.flux.getTracks().forEach((t) => t.stop()); V.flux = null; if (V.video) V.video.srcObject = null; if (V.bouton) V.bouton.disabled = true; };
async function demarrerFlux() {
  const moi = ++V.tour, ici = () => moi === V.tour && V.boite;
  arreterFlux(); V.dit.replaceChildren(el('div', { class: 'spin' }), el('div', { text: 'J’ouvre l’appareil photo. Si ton téléphone demande l’autorisation, accepte-la.' }));
  setTimeout(() => { if (ici() && V.bouton.disabled && !V.dit.querySelector('.btn')) secours('L’appareil photo ne répond pas.', 'lent'); }, 9000);
  try {
    const demander = (video) => navigator.mediaDevices.getUserMedia({ audio: false, video });
    const flux = await demander({ facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }).catch((e) => { if (e.name === 'OverconstrainedError' || e.name === 'TypeError') return demander(true); throw e; });
    if (!ici()) { flux.getTracks().forEach((t) => t.stop()); return; }
    V.flux = flux; flux.getVideoTracks()[0].addEventListener('ended', () => { if (ici() && V.flux === flux) secours('L’appareil photo s’est coupé.', 'coupe'); });
    V.video.srcObject = flux; await V.video.play().catch(() => {}); viseurPret();
  } catch (e) { if (ici()) secours(raison(e.name), e.name); }
}
function viseurPret() {
  if (!V.flux || !V.video || !V.video.videoWidth || V.video.readyState < 2) return;
  V.bouton.disabled = false; V.dit.replaceChildren();
}
const raison = (nom) => (nom === 'NotAllowedError' || nom === 'SecurityError'
  ? 'Le navigateur n’a pas le droit d’utiliser l’appareil photo. ' + (IPHONE ? 'Pour l’autoriser : Réglages de l’iPhone, Apps, Safari, Appareil photo.' : 'Pour l’autoriser : touche l’icône à gauche de l’adresse, puis Autorisations, Appareil photo.')
  : nom === 'NotReadableError' || nom === 'AbortError' ? 'L’appareil photo est déjà utilisé par une autre appli. Ferme-la, puis réessaie.'
    : nom === 'NotFoundError' ? 'Aucun appareil photo trouvé.' : 'L’appareil photo n’a pas voulu s’ouvrir.');
// Une ligne à lire sur une capture d'écran, pour comprendre la panne à distance.
function detail(code) {
  const u = navigator.userAgent, m = u.match(/(SamsungBrowser|EdgA|OPR|CriOS|FxiOS|Firefox|Chrome|Version)\/(\d+)/), s = u.match(/Android \d+|OS \d+[_\d]*(?= like)/);
  return ['Détail : ' + code, s ? s[0].replace(/_/g, '.') : 'ordinateur', m ? m[1].replace('Version', 'Safari') + ' ' + m[2] : 'navigateur inconnu', matchMedia('(display-mode: standalone)').matches || navigator.standalone === true ? 'installée' : 'dans le navigateur'].join(' · ');
}
function secours(texte, code) {
  arreterFlux();
  V.dit.replaceChildren(el('div', { class: 'note stack' }, el('div', { text: texte }), el('button', { class: 'btn', onclick: () => parTelephone('cam'), text: 'Ouvrir celui du téléphone' }),
    el('button', { class: 'btn ghost', onclick: ouvrirGalerie, text: 'Choisir dans mes photos' }), el('button', { class: 'btn ghost', onclick: demarrerFlux, text: 'Réessayer' }), el('div', { class: 'small mute', text: detail(code) })));
}
// Tout noir : panne connue des applis installées sur iPhone. Une vraie photo de nuit garde toujours quelques points plus clairs.
function toutNoir(c) {
  const p = document.createElement('canvas'); p.width = p.height = 24; const x = p.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 24, 24);
  const d = x.getImageData(0, 0, 24, 24).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 6 || d[i + 1] > 6 || d[i + 2] > 6) return false; return true;
}
async function declencher() {
  const v = V.video; if (V.bouton.disabled || !v.videoWidth) return;
  V.bouton.disabled = true;
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
  if (toutNoir(c)) { secours('L’image est toute noire.', 'noir'); return; }
  await fermerViseur(); recevoir(c, null, true);
}
// Attend que le téléphone soit revenu d'un cran en arrière : sinon l'écran suivant s'ouvrirait sur une adresse qui recule.
function fermerViseur(parRetour) {
  if (!V.boite) return Promise.resolve();
  V.tour++; arreterFlux(); V.boite.remove(); V.boite = V.video = V.dit = V.bouton = null; document.documentElement.classList.remove('vise-ouvert');
  if (parRetour) return Promise.resolve();
  return new Promise((ok) => { V.fini = ok; setTimeout(ok, 600); history.back(); });
}
addEventListener('popstate', () => { if (V.fini) { const f = V.fini; V.fini = null; f(); } else if (V.boite) fermerViseur(true); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && V.boite) fermerViseur(); });
// Écran éteint ou autre appli : l'image se fige sur certains téléphones, donc on coupe et on rouvre au retour.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (N) N.parti = true; if (V.flux) { V.tour++; arreterFlux(); V.dormi = true; } } else if (V.dormi) { V.dormi = false; if (V.boite) demarrerFlux(); }
});

/* ---------- 2. l'appareil photo ou la galerie du téléphone ---------- */
let N = null; // la demande en cours : { id, parti }
const memoPrise = (v) => { try { if (v === undefined) return +localStorage.getItem('saumur.prise') || 0; if (v) localStorage.setItem('saumur.prise', v); else localStorage.removeItem('saumur.prise'); } catch (e) { /* stockage refusé */ } return 0; };
addEventListener('blur', () => { if (N) N.parti = true; });
function parTelephone(id) {
  const moi = N = { id, parti: false }; memoPrise(Date.now());
  document.getElementById(id).click();
  setTimeout(() => { if (N === moi && !moi.parti && !document.hidden) rienRecu(id, true); }, 3000);
}
const AUTRE = 'prends la photo avec l’appareil photo de ton téléphone, reviens ici, puis « Mes photos ».';
// muet : rien n'a bougé depuis l'appui. Sur certains téléphones le menu s'ouvre sans prévenir la page : d'où le « si ».
function rienRecu(id, muet) {
  if (V.boite) { if (id === 'cam') secours(muet ? 'Si l’appareil photo ne s’est pas ouvert : ' + AUTRE : 'Aucune photo n’est arrivée. Autre façon : ' + AUTRE, 'champ'); return; }
  if (S.photo) return;
  S.err = id === 'gal' ? 'Si tes photos ne se sont pas ouvertes : ' + (dansClaude ? 'ouvre cette page dans ton navigateur plutôt que dans l’appli Claude.' : 'recharge la page, puis réessaie.')
    : (muet ? 'Si l’appareil photo ne s’est pas ouvert : ' : 'Aucune photo n’est arrivée. Autre façon : ') + AUTRE;
  aller('photo');
}
function brancherChamps() {
  ['cam', 'gal'].forEach((id) => {
    const i = document.getElementById(id);
    i.addEventListener('change', async () => { const f = i.files[0]; N = null; memoPrise(0); if (!f) return; await fermerViseur(); await onFile(f, id === 'cam'); i.value = ''; });
    i.addEventListener('cancel', () => { N = null; memoPrise(0); if (id === 'cam') rienRecu(id, false); });
  });
}
// Le téléphone manquait de mémoire et a fermé la page pendant la photo : l'écran le dit au lieu de repartir comme si de rien n'était.
function reprendreApresPhoto() {
  const t = memoPrise(); memoPrise(0);
  if (!t || Date.now() - t > 6e5) return;
  S.err = 'Ton téléphone a relancé l’appli pendant la photo, et la photo n’est pas arrivée. Reprends-la, ou choisis-la dans « Mes photos ».'; aller('photo');
}
// Certains navigateurs refusent createImageBitmap sur des photos qu'ils savent pourtant afficher.
async function decoder(f) {
  try { return await createImageBitmap(f); } catch (e) {
    const u = URL.createObjectURL(f), i = new Image(); i.src = u;
    try { await i.decode(); return i; } finally { setTimeout(() => URL.revokeObjectURL(u), 10000); }
  }
}
