// Appli utilisable sans réseau, avec la carte des quartiers déjà regardés. Le réseau d'abord, la copie sinon, pour toujours avoir la dernière version.
const APPLI = 'saumur-v0.15', CARTES = 'cartes-1'; // les cartes gardent leur propre boîte : une nouvelle version de l'appli ne les efface pas
const FICHIERS = ['./', 'app.js', 'autour.js', 'carnet.js', 'appareil.js', 'pays.js', 'suivi.js', 'fond.js', 'styles.css', 'manifest.webmanifest', ...['monuments', 'parcours', 'trajets', 'villes', 'fiches-paris', 'fiches-nantes', 'dates', 'pays', 'contours', 'carte', 'lieux/saumur', 'lieux/paris', 'lieux/nantes'].map((f) => `data/${f}.json`),
  'lib/maplibre.js', 'lib/maplibre.css', 'lib/pmtiles.js', 'lib/exifr.js', ...['Regular', 'Medium', 'Italic'].flatMap((p) => ['0-255', '256-511', '8192-8447'].map((r) => `lib/polices/${p}-${r}.pbf`)), ...['saumur', 'paris', 'nantes', 'anjou', 'ile-de-france', 'bretagne'].map((b) => `blasons/${b}.svg`), 'icones/icone-192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(APPLI).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('saumur-') && n !== APPLI).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/') || e.request.headers.has('range')) return; // un son lu par morceaux passe directement
  const copie = () => caches.match(e.request, { ignoreSearch: true });
  const carte = u.pathname.endsWith('.pmtiles');
  // « no-cache » : le navigateur redemande si le fichier a changé, sinon une nouvelle version resterait mélangée à l'ancienne.
  const reseau = () => fetch(e.request, carte ? {} : { cache: 'no-cache' }).then((r) => { if (r.ok) { const d = r.clone(); caches.open(carte ? CARTES : APPLI).then((c) => c.put(u.origin + u.pathname, d)); } return r; });
  // Les fichiers de carte sont gros et ne changent pas : la copie d'abord.
  if (carte) { e.respondWith(copie().then((r) => r || reseau())); return; }
  // Hors réseau, ou site en panne (réponse d'erreur) : la copie gardée dans le téléphone.
  e.respondWith(reseau().then((r) => (r.ok ? r : copie().then((c) => c || r)), () => copie().then((r) => r || caches.match('./'))));
});
