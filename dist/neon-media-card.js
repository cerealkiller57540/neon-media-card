// neon-media-card : façade d'autoradio double DIN, écran WebGL (aurore + spectre LED) sous du verre HTML.
// Sources : dossier de médias HA et DLNA lus par le navigateur (vrai spectre via AnalyserNode),
// Spotify piloté par son media_player (le son sort ailleurs : spectre simulé).
const VERSION = "0.28.0";
const TAG = "neon-media-card";
const OLD_TAG = "autoradio-card"; // nom jusqu'à la 0.16 : alias du type et reprise des réglages par appareil
const MODULE_URL = new URL(import.meta.url);
// HACS sert le module depuis /hacsfiles/, mais les préréglages eq/ sont dans www/neon-media-card (/local/).
const DATA_BASE = MODULE_URL.pathname.startsWith("/hacsfiles/") ? "/local/neon-media-card/" : new URL(".", MODULE_URL).pathname;
// Les clés localStorage dérivent de TAG : celles de l'ancien nom sont recopiées une fois.
try {
  for (const k of [".play", ".eq", ".sink", ".set"]) {
    const v = localStorage.getItem(OLD_TAG + k);
    if (v !== null && localStorage.getItem(TAG + k) === null) localStorage.setItem(TAG + k, v);
  }
} catch (e) { /* stockage bloqué */ }
const Q = MODULE_URL.search; // ?hacstag=… propagé aux sous-fichiers pour casser le cache avec la card

// Valeurs réglées à l'œil au banc d'essai (ha-card-preview-bench, 2026-11-17) : ne pas les rechoisir au jugé.
const LOOK = { hue: 217, hue2: 272, vivid: 0, glow: 0.8, glass: 0.12, blur: 18, aurora: 0.6, text: 1.0, fond: 0.75 };
const RANGES = {
  hue: [0, 360, 1], glow: [0, 1.5, 0.05], glass: [0, 0.4, 0.01],
  blur: [0, 40, 1], aurora: [0, 1.5, 0.05], text: [0.7, 1.4, 0.05], hue2: [0, 360, 1], vivid: [0, 1, 0.05], fond: [0, 1, 0.05],
};
const THEMES = ["graphite", "anthracite", "silver", "black"];
// Polices : [clé, famille, graisses]. Fichiers woff2 latin de Google Fonts inchangés (SIL OFL 1.1), font-<clé>.woff2 à côté du module,
// déclarés dans le document (un @font-face dans un shadow root ne charge rien) et téléchargés seulement à l'usage.
const SYS_FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
const FONTS = [["system", "Système", ""], ["orbitron", "Orbitron", "400 700"], ["exo2", "Exo 2", "400 700"], ["saira", "Saira", "400 700"],
  ["oxanium", "Oxanium", "400 700"], ["jura", "Jura", "400 700"], ["sharetechmono", "Share Tech Mono", "400"]];
const FONT_IDS = FONTS.map((f) => f[0]);
const DETACH_MS = 60000;
// Cartes construites : HA recree l'element a chaque retour sur la vue ; la nouvelle reprend celle qui joue encore.
const LIVE = new Set();
// Carte qui tient les gestionnaires Media Session (globaux a la page) : seule elle peut les retirer.
let MS_OWNER = null;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

let msMod = null;
const mediaSource = () => (msMod ||= import(new URL("media-source.js" + Q, MODULE_URL).href));
let tgMod = null;
const tagsMod = () => (tgMod ||= import(new URL("tags.js" + Q, MODULE_URL).href));
const TAG_CACHE = 60; // titres dont on garde tags et pochette (object URL) en mémoire
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => (Number.isFinite(Number(v)) && v !== "" && v !== null ? Number(v) : d);
const fmt = (s) => (Number.isFinite(s) && s >= 0 ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0") : "--:--");

const I = {
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
  home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/>',
  back: '<path d="M9 7 4 12l5 5"/><path d="M4 12h10.5a5 5 0 0 1 0 10H12"/>',
  volup: '<path d="M3.5 9.5H7L11.5 5.5v13L7 14.5H3.5z"/><path d="M15.5 12h5M18 9.5v5"/>',
  voldn: '<path d="M3.5 9.5H7L11.5 5.5v13L7 14.5H3.5z"/><path d="M15.5 12h5"/>',
  mp3: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  spotify: '<circle cx="12" cy="12" r="9.5"/><path d="M7.2 9.4c3.2-1 6.8-.6 9.6.9M7.8 12.6c2.6-.7 5.4-.4 7.6.8M8.5 15.5c2-.5 4.1-.3 5.8.6"/>',
  dlna: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5v5M12 12.5 6.6 17.2M12 12.5l5.4 4.7"/>',
  lists: '<path d="M3 6h13M3 11h13M3 16h8"/><circle cx="16.5" cy="18" r="2.5"/><path d="M19 18V8.5l2.5-1"/>',
  eq: '<path d="M5 4v16M12 4v16M19 4v16"/><rect x="3" y="13" width="4" height="3" rx="1"/><rect x="10" y="7" width="4" height="3" rx="1"/><rect x="17" y="10.5" width="4" height="3" rx="1"/>',
  out: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><circle cx="12" cy="14.5" r="3.5"/><circle cx="12" cy="7" r="1.2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  prev: '<path d="M6 5v14" stroke-width="2.4"/><path d="M19 5 9 12l10 7z" fill="currentColor" stroke="none"/>',
  next: '<path d="M18 5v14" stroke-width="2.4"/><path d="M5 5l10 7-10 7z" fill="currentColor" stroke="none"/>',
  play: '<path d="M7.5 4.5v15l12.5-7.5z"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.6" fill="currentColor" stroke="none"/>',
  shuffle: '<path d="M3 7h3.5c4 0 6 10 10 10H21M3 17h3.5c1.7 0 3-1.8 4-4M14 7.5c.8-.3 1.6-.5 2.5-.5H21M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  repeat: '<path d="M4 11V9a3 3 0 0 1 3-3h12M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M7 21l-3-3 3-3"/>',
  repeat1: '<path d="M4 11V9a3 3 0 0 1 3-3h12M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M7 21l-3-3 3-3M10.5 10.6l1.7-1.1v5.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  grip: '<path d="M7 7h10M7 12h10M7 17h10"/>',
  radio: '<rect x="3" y="8.5" width="18" height="12" rx="2"/><path d="M7 8.5 17 3.5"/><circle cx="15.5" cy="14.5" r="3"/><path d="M6.5 12.5h3M6.5 16h3"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z"/>',
};
const svg = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + I[k] + "</svg>";
const COLL = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
// Recherche insensible à la casse et aux accents.
const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Langue de l'interface : celle du profil HA (hass.locale), repli sur la page tant que hass n'est pas arrivé.
// Les textes sont écrits en français dans le code ; hors français, EN les remplace (texte absent = français).
let LANG = String(document.documentElement.lang || navigator.language || "en").toLowerCase();
const setLang = (h) => { const l = h?.locale?.language || h?.language; if (l) LANG = String(l).toLowerCase(); };
const isFr = () => LANG.startsWith("fr");
const LOC = () => (isFr() ? "fr-FR" : LANG);
const tx = (s) => (isFr() || s == null ? s : Object.hasOwn(EN, s) ? EN[s] : s);
// Source d'image venue d'un état ou d'une liste : seuls http(s), blob, data:image et les chemins de HA passent.
const safeSrc = (u) => (typeof u === "string" && /^\s*(https?:|blob:|data:image\/|\/)/i.test(u) ? u : "");
const EN = {
  "après ": "after ",
  "jamais": "never",
  "coupé": "off",
  "Marche / arrêt": "Power",
  "Accueil": "Home",
  "Retour": "Back",
  "Égaliseur": "Equalizer",
  "Sorties": "Outputs",
  "Réglages": "Settings",
  "Plat": "Flat",
  "Classique": "Classical",
  "Électro": "Electro",
  "Basses+": "Bass+",
  "Voix": "Vocal",
  "Origine": "Original",
  "Boréale": "Boreal",
  "Glace": "Ice",
  "Coucher": "Sunset",
  "Braise": "Ember",
  "Ambre": "Amber",
  "Améthyste": "Amethyst",
  "Teinte": "Hue",
  "Seconde teinte": "Second hue",
  "Éclat des couleurs": "Color vividness",
  "Halo": "Glow",
  "Opacité du verre": "Glass opacity",
  "Flou du verre": "Glass blur",
  "Aurore": "Aurora",
  "Fond pochette": "Cover backdrop",
  "Fond pochette (0 = coupé)": "Cover backdrop (0 = off)",
  "Fond de la zone en lecture : la pochette, floutée": "Now-playing backdrop: the blurred cover",
  "Taille du texte": "Text size",
  "Replier les tuiles": "Collapse tiles",
  "Éteindre l'écran": "Screen off",
  "Fondu entre titres": "Crossfade",
  "Système": "System",
  "Configuration invalide": "Invalid configuration",
  "Aléatoire": "Shuffle",
  "Précédent": "Previous",
  "Lecture": "Play",
  "Suivant": "Next",
  "Répéter": "Repeat",
  "Arrêt": "Stop",
  "Répéter tout": "Repeat all",
  "Répéter le titre": "Repeat one",
  "Appui long : relire la bibliothèque": "Long press: rescan the library",
  "Personnalisée": "Custom",
  "Personnalisé": "Custom",
  "Égaliseur · 10 bandes": "Equalizer · 10 bands",
  "Préréglages en fichier .feq": "Presets from .feq files",
  "‹ Précédent": "‹ Back",
  "Tout lire": "Play all",
  "Chercher : artiste, album, titre…": "Search: artist, album, title…",
  "« ": "“",
  " » : version suivante": "”: coming in a later version",
  "Lecteur Spotify non réglé (éditeur de la carte)": "Spotify player not set (card editor)",
  "En lecture · ": "Playing · ",
  "Lecture du dossier…": "Reading folder…",
  " titres": " tracks",
  " actus": " headlines", " actu": " headline",
  "Dossier": "Folder",
  "Non réglé": "Not set",
  "Entité introuvable": "Entity not found",
  "Coupé": "Off",
  " listes": " lists",
  "Listes et file": "Lists and queue",
  "Thème ": "Theme ",
  " · réglé ici": " · set here",
  "Bientôt": "Soon",
  "Dossier non réglé (éditeur de la carte)": "Folder not set (card editor)",
  "Dossier illisible : ": "Folder unreadable: ",
  "Aucun serveur DLNA (intégration DLNA Digital Media Server absente)": "No DLNA server (DLNA Digital Media Server integration missing)",
  "Bibliothèque": "Library",
  "Mise à jour de la bibliothèque…": "Updating the library…",
  "Service pyscript.neon_media_index absent : relecture seule": "Service pyscript.neon_media_index missing: rescan only",
  "Mise à jour refusée : ": "Update refused: ",
  "Bibliothèque : ": "Library: ",
  "Index introuvable": "Index not found",
  "EQ coupé": "EQ off",
  "EQ actif": "EQ on",
  "Égaliseur sans effet sur Spotify : le son sort ailleurs": "Equalizer has no effect on Spotify: audio plays elsewhere",
  "Égaliseur sans effet : le son sort sur ": "Equalizer has no effect: audio plays on ",
  "Égaliseur sans effet sur ce flux (autre serveur)": "Equalizer has no effect on this stream (other server)",
  "format inattendu": "unexpected format",
  "Préréglage borné à ±12 dB": "Preset clamped to ±12 dB",
  "Préréglage illisible : ": "Preset unreadable: ",
  "Bloqué : flux http dans une page https": "Blocked: http stream in an https page",
  "Lecture impossible : ": "Cannot play: ", "En attente du fichier…": "Waiting for the file…",
  "titre": "track",
  "Prêt": "Ready",
  "Touchez pour lire": "Tap to play",
  "Ce lecteur ne sait pas avancer dans le titre": "This player cannot seek",
  " ne s'allume pas": " does not turn on",
  "Sortie audio indisponible : ": "Audio output unavailable: ",
  "Navigateur": "Browser",
  "Où sort le son": "Where audio plays",
  "Accès refusé : noms des sorties indisponibles": "Access denied: output names unavailable",
  "en lecture": "playing",
  "en pause": "paused",
  "en attente": "idle",
  "éteint": "off",
  "allumé": "on",
  "injoignable": "unavailable",
  "chargement": "buffering",
  "Ce navigateur": "This browser",
  "Sortie par défaut": "Default output",
  "celle du système": "the system one",
  "AirPlay ou réglages de l'appareil pour changer": "use AirPlay or the device settings to change it",
  "Sortie audio ": "Audio output ",
  "Lister les sorties": "List outputs",
  "demande l'accès au micro une fois, pour leurs noms": "asks for microphone access once, to read their names",
  "Lecteurs de la maison · MP3": "Home players · MP3",
  "Aucun lecteur : option outputs de la carte": "No player: card option outputs",
  " · enchaîne seul": " · queues by itself",
  " · enchaîné par la carte": " · queued by the card",
  "introuvable": "not found",
  "Lecteur Spotify non réglé": "Spotify player not set",
  "Aucun appareil Spotify Connect": "No Spotify Connect device",
  "Spotify sur ": "Spotify on ",
  "Sortie des MP3 : ": "MP3 output: ",
  "ce navigateur": "this browser",
  " (Spotify garde son appareil)": " (Spotify keeps its device)",
  "Cet appareil": "This device",
  "Revenir à la valeur de la carte": "Back to the card value",
  "Façade": "Faceplate",
  "Thème": "Theme",
  "Couleurs": "Colors",
  "Thème HA": "HA theme",
  "Teintes de la couleur principale et de la couleur d'accent du thème Home Assistant": "Hues of the Home Assistant theme primary and accent colors",
  "Écran": "Display",
  "Police": "Font",
  "Son": "Sound",
  "Relire le dossier MP3": "Rescan the MP3 folder",
  "Lecture en cours…": "Reading…",
  " · index du ": " · index of ",
  "régénère l'index côté HA puis le relit": "rebuilds the index on HA, then reloads it",
  "Revenir aux réglages de la carte": "Back to the card settings",
  " réglages faits ici, prioritaires": " settings made here override",
  " réglage fait ici, prioritaire": " setting made here overrides",
  " sur ceux de l'éditeur": " the editor ones",
  "aucun réglage propre à cet appareil": "no setting specific to this device",
  "Réglages de la carte rétablis": "Card settings restored",
  "Lecteur Spotify introuvable": "Spotify player not found",
  "Réveil de Spotify sur ": "Waking Spotify on ",
  "Spotify ne répond pas sur ": "Spotify does not respond on ",
  "Chargement…": "Loading…",
  "Lecture : ": "Playing: ",
  "Disque du jour": "Record of the day",
  "Rien ici": "Nothing here",
  "Spotify indisponible": "Spotify unavailable",
  "Service pyscript.neon_media_playlists absent : seule la file en cours est disponible": "Service pyscript.neon_media_playlists missing: only the current queue is available",
  "Listes illisibles : ": "Lists unreadable: ",
  "‹ Annuler": "‹ Cancel",
  "Fichiers (": "Files (",
  "dossier ": "folder ",
  "racine": "root",
  " titre": " track",
  "‹ Listes": "‹ Lists",
  "Artiste": "Artist",
  "Aucun titre audio dans ce dossier": "No audio track in this folder",
  "Valider": "OK",
  "Ajouter « ": "Add “",
  " » à…": "” to…",
  "File en cours": "Current queue",
  "vide": "empty",
  "Nouvelle liste": "New list",
  "Chargement des listes…": "Loading lists…",
  "+ Titre en cours": "+ Current track",
  "Ce titre seulement": "This track only",
  "Tout le dossier « ": "Whole folder “",
  " » (": "” (",
  "Trier": "Sort",
  "Nom": "Name",
  "Mélanger": "Shuffle",
  "Inverser": "Reverse",
  "Ajouter ces ": "Add these ",
  " titres à une liste": " tracks to a list",
  "Enregistrer comme liste": "Save as list",
  "Renommer": "Rename",
  "Supprimer": "Delete",
  "File vide : lancez une source": "Queue empty: start a source",
  "Liste vide : ajoutez des titres depuis la file (+)": "List empty: add tracks from the queue (+)",
  "Aucun titre pour « ": "No track for “",
  " »": "”",
  "Ajouter à une liste": "Add to a list",
  "Retirer de la liste": "Remove from the list",
  "Nom vide": "Empty name",
  "Trop de titres : ": "Too many tracks: ",
  " au plus par liste, affinez la recherche": " at most per list, refine the search",
  "File trop longue : ": "Queue too long: ",
  " titres au plus par liste": " tracks at most per list",
  "Enregistrer la file": "Save the queue",
  "Renommer la liste": "Rename the list",
  "Dossier trop grand : ": "Folder too large: ",
  " titres au plus": " tracks at most",
  "Listes indisponibles": "Lists unavailable",
  " listes au plus": " lists at most",
  "Ajouté à « ": "Added to “",
  "Liste pleine : ": "List full: ",
  " » modifiée sur un autre appareil : rechargée": "” changed on another device: reloaded",
  "Enregistrement refusé : ": "Save refused: ",
  "erreur": "error",
  "Confirmer la suppression": "Confirm deletion",
  "Suppression refusée : ": "Deletion refused: ",
  "Liste « ": "List “",
  " » supprimée": "” deleted",
  "Lecture aléatoire coupée : la file suit l'ordre choisi": "Shuffle off: the queue follows the chosen order",
  "Spotify en veille": "Spotify asleep",
  "Lecteur introuvable": "Player not found",
  "Aspect": "Appearance",
  "Égaliseur et fondu": "Equalizer and crossfade",
  "Visu plein écran": "Full-screen visualizer",
  "Toucher la pochette ouvre la visu": "Tapping the cover opens the visualizer",
  "Dans l'écran de la carte (⛶ pour le plein écran)": "Inside the card screen (⛶ for full screen)",
  "En plein écran": "Full screen",
  "Plein écran": "Full screen",
  "Visu plein écran (toucher pour fermer)": "Full-screen visualizer (tap to close)",
  "Taille de la pochette (fraction de l'écran)": "Cover size (fraction of the screen)",
  "Sensibilité du spectre": "Spectrum sensitivity",
  "Traînées": "Trails",
  "Résolution (fraction de l'écran, plus bas = moins de chauffe)": "Resolution (fraction of the screen, lower = cooler device)",
  "Façade d'autoradio double DIN : dossier de médias, DLNA, Spotify et webradio, spectre WebGL, égaliseur 10 bandes, fondu enchaîné.": "Double-DIN car radio faceplate: media folder, DLNA, Spotify and web radio, WebGL spectrum, 10-band equalizer, crossfade.",
  "Lecteur Spotify (media_player)": "Spotify player (media_player)",
  "Appareil à réveiller si Spotify dort (sinon le premier de la liste)": "Device to wake if Spotify sleeps (otherwise the first in the list)",
  "Disque du jour (capteur dont l'état est un lien spotify:, optionnel)": "Record of the day (sensor whose state is a spotify: link, optional)",
  "Lecteurs proposés dans Sorties (vide = aucun)": "Players offered in Outputs (empty = none)",
  "Dossier MP3 (media-source)": "MP3 folder (media-source)",
  "Dossier DLNA (media-source)": "DLNA folder (media-source)",
  "Police de l'écran": "Display font",
  "Couleurs du thème Home Assistant (remplacent les teintes)": "Home Assistant theme colors (replace the hues)",
  "Halo de la courbe": "Curve glow",
  "Remplissage sous la courbe": "Fill under the curve",
  "Spectre derrière la courbe": "Spectrum behind the curve",
  "Taille des curseurs": "Slider size",
  "Largeur des bandes (Q)": "Band width (Q)",
  "Fondu entre titres (s, 0 = coupé)": "Crossfade (s, 0 = off)",
  "Replier les tuiles après (s sans geste, 0 = jamais)": "Collapse tiles after (s without touch, 0 = never)",
  "Éteindre l'écran après (min sans lecture ni geste, 0 = jamais)": "Turn the screen off after (min without playback or touch, 0 = never)",
  "Titres en veille (flux RSS)": "Headlines while asleep (RSS feed)",
  "Flux RSS (URL, espace entre deux, vide = l'heure seule)": "RSS feeds (URL, space between, empty = clock only)",
  "Voile sous le titre (%)": "Shade behind the headline (%)",
  "Flou de la photo": "Photo blur",
  "Taille du titre": "Headline size",
  "Luminosité du texte (%)": "Text brightness (%)",
  "Durée d'un titre (s)": "Time per headline (s)",
  "Durée du fondu (s)": "Fade duration (s)",
  "Veille": "Sleep screen", "Titres (flux RSS)": "Headlines (RSS feed)", "l'heure seule": "clock only", "lecture du flux…": "reading the feed…", "flux illisible : ": "unreadable feed: ",
  "script neon_media_news absent de Home Assistant": "neon_media_news script missing in Home Assistant", "adresses des flux (espace entre deux), vide = l'heure seule": "feed addresses (space between), empty = clock only",
  "adresse invalide": "invalid address", "flux trop gros": "feed too large", "ce n'est pas un flux RSS": "not an RSS feed", "flux sans article": "no article in the feed", "flux vide": "empty feed",
  "flux absent de news_feeds (configuration pyscript)": "feed not listed in news_feeds (pyscript configuration)", "redirection vers une adresse absente de news_feeds": "redirect to an address not listed in news_feeds",
  "Dossier des préréglages .feq (URL, avec index.json)": "Folder of .feq presets (URL, with index.json)",
  "Seconde teinte (mélangée à la première)": "Second hue (blended with the first)",
  "Éclat des couleurs (0 = pastel d'origine, 1 = couleur pure)": "Color vividness (0 = original pastel, 1 = pure color)",
  "Flou du verre (px)": "Glass blur (px)",
  "Favoris": "Favorites",
  "Parcourir": "Browse",
  "favori": "favorite",
  "favoris": "favorites",
  "Webradio": "Web radio",
  "Chercher une station…": "Search a station…",
  "Choisissez une station": "Pick a station",
  "EN DIRECT": "LIVE",
  "Station injoignable : ": "Station unreachable: ",
  "Flux interrompu : ": "Stream interrupted: ",
  "Aucun favori : touchez l'étoile d'une station.": "No favorites: tap a station's star.",
  "Aucune station pour « ": "No station for “",
  "Recherche impossible : radio-browser.info ne répond pas": "Search failed: radio-browser.info is not answering",
  "Ajouter aux favoris": "Add to favorites",
  "Retirer des favoris": "Remove from favorites",
  "Station injoignable en https : ": "Station unreachable over https: ",
  "Flux HLS : non lu par ce navigateur": "HLS stream: not played by this browser",
  "Parcours impossible : radio-browser.info ne répond pas": "Browsing failed: radio-browser.info is not answering",
  "Près de chez vous": "Near you",
  "Populaires": "Popular",
  "Langues": "Languages",
  "Pays": "Countries",
  " favoris au plus": " favorites at most",
  "Favoris modifiés ailleurs : rechargés, refaites le geste": "Favorites changed elsewhere: reloaded, try again",
  "Favoris non enregistrés : ": "Favorites not saved: ",
  "Minuterie": "Sleep timer",
  "coupée": "off",
  "non": "off",
  "fin du titre en cours": "ends with the track",
  "service pyscript.neon_media_sleep absent": "pyscript.neon_media_sleep service missing",
  "Minuterie refusée : ": "Sleep timer refused: ",
  "Arrêt dans ": "Stopping in ",
  "Minuterie annulée": "Sleep timer cancelled",
  "Minuterie : bonne nuit": "Sleep timer: good night",
  "Volume égal": "Even volume",
  "service pyscript.neon_media_gain absent": "pyscript.neon_media_gain service missing",
  "entre les morceaux, son de cet appareil seulement": "between tracks, this device's sound only",
  "coupé · son de cet appareil seulement": "off · this device's sound only",
  "actif": "on",
  "Volume égal entre les morceaux (son du navigateur, service pyscript.neon_media_gain)": "Even volume between tracks (browser sound, pyscript.neon_media_gain service)",
  "Ressors-moi un truc": "Dig something out",
  "album au hasard": "random album",
  "Recherche d'un album…": "Looking for an album…",
  "Bibliothèque indisponible : ouvrez d'abord la source MP3": "Library unavailable: open the MP3 source first",
  "Aucun album trouvé dans la bibliothèque": "No album found in the library",
  "Pas écouté depuis ": "Not played for ",
  " mois": " months",
  " jours": " days",
};

const AUDIO_RE = /\.(mp3|flac|ogg|oga|opus|m4a|aac|wav|webm)$/i;
const LONG_MS = 650;
// Bits MediaPlayerEntityFeature : sans appareil actif, l'intégration Spotify n'annonce que SELECT_SOURCE.
const SP_PLAY = 16384, SP_PLAY_MEDIA = 512, SP_BROWSE = 131072;
// Lecteurs de la maison : fonctions media_player utilisées par la page Sorties.
const MP_SEEK = 2, MP_PREV = 16, MP_NEXT = 32, MP_ON = 128, MP_STOP = 4096, MP_REPEAT = 262144, MP_ENQUEUE = 2097152;
const PAL_MS = 450; // fondu entre deux palettes
const XQ = 0.8; // durée du fondu sur précédent/suivant (s)
const OUT_DFLT = [];
// Titres confiés d'avance à un lecteur qui a sa propre file (Sonos) : il enchaîne même carte fermée.
const RM_WIN = 30;
const CHAIN_MAX = 200; // titres confiés d'un coup à pyscript.neon_media_chain : une page cachée ne peut plus compléter la liste
const CHAIN_SENSOR = "sensor.neon_media_chain";
const SLEEP_SENSOR = "sensor.neon_media_sleep";
const SLEEP_MIN = [15, 30, 45, 60, 90];
const SLEEP_FADE = 20000; // baisse du son du navigateur avant l'arrêt (ms)
const MS_LOCAL = "media-source://media_source/local/";
// Volume égal : sonie visée (LUFS), crête laissée sous 0 dBFS, et correction d'un titre pas encore mesuré (masters courants ≈ -9 LUFS).
const LV_TARGET = -14, LV_PEAK = -1, LV_MAX = 9, LV_MIN = -20, LV_GUESS = -5;
const LV_AHEAD = 12;
// Album : nombre de titres plausible, sous-dossiers de disque réunis (même règle que neon_media_index.py).
const AG_MIN = 5, AG_MAX = 60, AG_OLD = 60 * 86400;
const DISC_DIR = /^(bonus[\s_.-]*)?(cd|dvd|dis[ck]|disque)[\s_.-]*\w{0,2}$/i;
const LISTEN_MS = 30000; // écoute à partir de laquelle un album compte comme ressorti
const RM_ASK_MS = 6000; // après un ordre de la carte, les états transitoires du lecteur ne comptent pas
// Titres suivants signés d'avance pour le son du navigateur (≈ 2 h) : HA coupe la connexion d'une page
// cachée depuis 5 min, et sans connexion plus aucune URL ne peut être signée.
const PRESIGN = 30;
// Le son de Web Audio sort par l'AudioContext : seul son setSinkId change la sortie (Chrome, pas Safari).
const SINK = typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype;
const PL_MAX = 2000, PL_LISTS = 100; // plafonds du service pyscript.neon_media_playlists
const PL_DRAG_MAX = 2000; // au-delà, le glisser dans la file n'a plus de sens : tris seulement
const PL_SAVE_MS = 600;
const SP_MAX = 300; // vignettes rendues par niveau (l'intégration plafonne déjà ses listes)
const SP_LABEL = { current_user_playlists: "Playlists", current_user_followed_artists: "Artistes suivis", current_user_saved_albums: "Albums",
  current_user_saved_tracks: "Titres likés", current_user_saved_shows: "Podcasts", current_user_recently_played: "Écoutés récemment",
  current_user_top_artists: "Top artistes", current_user_top_tracks: "Top titres" };

const TILES = [
  { id: "mp3", ic: "mp3", t: "MP3", src: true },
  { id: "spotify", ic: "spotify", t: "Spotify", src: true },
  { id: "dlna", ic: "dlna", t: "DLNA", src: true },
  { id: "radio", ic: "radio", t: "Radio", src: true },
  { id: "lists", ic: "lists", t: "Playlists" },
  { id: "eq", ic: "eq", t: "Égaliseur" },
  { id: "out", ic: "out", t: "Sorties" },
  { id: "set", ic: "gear", t: "Réglages" },
];
// Webradio : station = {id, url, title, sub, thumb, live}. id = média Radio Browser de HA quand l'intégration est là
// (Sonos le reçoit alors en mode radio), sinon l'URL du flux ; url = flux joué tel quel par le navigateur.
const RB = "media-source://radio_browser";
const RB_API = "https://all.api.radio-browser.info/json/";
const RD_MAX = 200; // plafond du service pyscript.neon_media_playlists (MAX_RADIOS)
const RD_TRIES = 3; // reconnexions d'un flux coupé avant d'abandonner
const RF_ICON = (k) => "https://www.radiofrance.fr/external/favicons/" + k + "/favicon.png";
const RF = (uuid, k, title) => ({ id: RB + "/" + uuid, url: "https://icecast.radiofrance.fr/" + k + "-hifi.aac", title, sub: "FR · AAC · 192 kb/s", thumb: RF_ICON(k), live: true });
const DEFAULT_RADIOS = [
  RF("31074f8a-e6f4-11e9-a96c-52543be04c81", "franceinfo", "France Info"),
  RF("f760fce4-6d26-4203-9eb6-cf25e8799716", "franceinter", "France Inter"),
  RF("a349e1e9-2844-443a-973b-09a02fa12c8e", "fip", "FIP"),
  RF("6a1440b2-e6f0-11e9-a96c-52543be04c81", "franceculture", "France Culture"),
];
const RD_FLAG = (cc) => "https://flagcdn.com/w80/" + cc.toLowerCase() + ".png";
// Le drapeau HLS de l'API n'est pas enregistré : il se déduit de l'URL au rechargement.
const rdHls = (u) => /\.m3u8(\?|$)/i.test(u || "");
// Ligne enregistrée [id, url, titre, sous-titre, image] -> station ; un id http(s) sert aussi d'URL.
const rdRow = (t) => {
  if (!Array.isArray(t) || typeof t[0] !== "string" || !t[2]) return null;
  const url = t[1] || (/^https?:\/\//.test(t[0]) ? t[0] : "");
  return { id: t[0], url, title: String(t[2]), sub: t[3] || "", thumb: t[4] || "", hls: rdHls(url), live: true };
};
// Même station sous deux formes : id Radio Browser (avec ou sans l'intégration HA) ou même flux.
const rdSame = (a, b) => !!a && !!b && (a.id === b.id || (!!a.url && a.url === b.url) ||
  (!!a.uuid && b.id === RB + "/" + a.uuid) || (!!b.uuid && a.id === RB + "/" + b.uuid));
const KEYS = [["power", "Marche / arrêt"], ["home", "Accueil"], ["back", "Retour"], ["volup", "Volume +"], ["voldn", "Volume −"]];

/* ── égaliseur : 10 bandes d'octave ; l'axe x est logarithmique et centre chaque bande dans sa colonne ── */
const FREQ = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const FLAB = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
const F0 = FREQ[0] / Math.SQRT2, F1 = FREQ[9] * Math.SQRT2;
const fOf = (x) => F0 * Math.pow(F1 / F0, x);
const GMAX = 12;
const qg = (g) => clamp(Math.round(g * 2) / 2, -GMAX, GMAX);
const PRESETS = [
  ["Plat", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ["Rock", [5, 4, 3, 1, -1, -1, 1, 3, 4, 5]],
  ["Pop", [-1, 1, 3, 4, 3, 1, -1, -1, 0, 1]],
  ["Jazz", [3, 2, 1, 2, -1, -1, 0, 1, 2, 3]],
  ["Classique", [3, 2, 1, 0, 0, 0, -1, -1, 1, 2]],
  ["Électro", [6, 5, 1, 0, -2, 1, 1, 2, 4, 5]],
  ["Basses+", [8, 7, 5, 2, 0, 0, 0, 0, 0, 0]],
  ["Voix", [-3, -2, -1, 1, 4, 5, 4, 2, 0, -2]],
];
// Valeurs réglées à l'œil au banc de l'égaliseur (ha-card-preview-bench, 2026-11-17) : ne pas les rechoisir au jugé.
const EQ_LOOK = { eq_curve_glow: 1.0, eq_fill: 0.18, eq_spec: 0.55, eq_thumb: 1.0, eq_q: 1.4 };
const XFADE = 4;
const TILES_HIDE = 15;
const SLEEP_AFTER = 5; // min sans lecture ni geste avant la veilleuse horloge
// Titres RSS en veille. Valeurs réglées à l'œil au banc (ha-card-preview-bench, 2026-12-24) : ne pas les rechoisir au jugé.
const NEWS_LOOK = { news_photo: 45, news_veil: 80, news_blur: 0, news_size: 3.2, news_text: 85, news_every: 25, news_fade: 1.2 };
const NEWS_TTL = 900000, NEWS_RETRY = 120000, NEWS_STALE = 6 * 3600000; // ms : relecture du flux, nouvel essai après un échec, âge où l'heure revient
const NEWS_HOLD = 10000; // ms sans rotation après un mouvement de souris sur le titre : il ne change pas sous le clic
let TOUCHED = false; // un geste a déjà ouvert le lecteur depuis le chargement de la page ; au module : HA recrée la carte à chaque changement de vue
const NEWS_LATE = 15000; // ms sans réponse de HA au premier chargement : les titres ne priment plus
const NEWS_WAIT = 2000; // ms sans changement d'adresse avant de la demander : l'éditeur renvoie la config à chaque frappe
// Page Réglages : ce qu'on règle sur l'appareil, gardé dans ce navigateur et prioritaire sur la config de la carte.
// Palettes : [nom, teinte, seconde teinte]. La première est l'aspect par défaut.
const PALETTES = [["Origine", 217, 272], ["Tokyo", 188, 318], ["Vapor", 275, 175], ["Boréale", 150, 200], ["Glace", 195, 230],
  ["Coucher", 18, 330], ["Braise", 2, 32], ["Ambre", 32, 48], ["Jade", 160, 95], ["Améthyste", 265, 300]];
const SET_UI = {
  hue: ["Teinte", (v) => v + "°"], hue2: ["Seconde teinte", (v) => v + "°"], vivid: ["Éclat des couleurs", (v) => Math.round(v * 100) + " %"], glow: ["Halo", (v) => v.toFixed(2)], glass: ["Opacité du verre", (v) => v.toFixed(2)],
  blur: ["Flou du verre", (v) => v + " px"], aurora: ["Aurore", (v) => v.toFixed(2)], text: ["Taille du texte", (v) => Math.round(v * 100) + " %"], fond: ["Fond pochette", (v) => (v ? Math.round(v * 100) + " %" : tx("coupé"))],
  tiles_hide: ["Replier les tuiles", (v) => (v ? tx("après ") + v + " s" : tx("jamais"))],
  sleep_after: ["Éteindre l'écran", (v) => (v ? tx("après ") + v + " min" : tx("jamais"))], crossfade: ["Fondu entre titres", (v) => (v ? v + " s" : tx("coupé"))],
};
const SET_KEYS = ["theme", "font", "palette_ha", "level", "news_url", ...Object.keys(SET_UI)];
// Tuiles repliées, la zone de lecture occupe toute la largeur : seule une bande au bord droit les rouvre, sinon une souris qui traîne sur le titre ou les commandes les ferait revenir.
const WAKE_ZONE = 0.14; // fraction de la largeur de l'écran, depuis le bord droit
const WAKE_DWELL = 1500; // ms d'arrêt de la souris dans cette bande avant de rouvrir : un simple passage ne compte pas
const NO_WAKE = ".transport, .bar, .knob, .np .cover, .nmv"; // commandes du lecteur, pochette et visu : les toucher ne rouvre pas les tuiles
Object.assign(RANGES, {
  eq_curve_glow: [0, 2, 0.05], eq_fill: [0, 0.6, 0.01], eq_spec: [0, 1, 0.05], eq_thumb: [0.6, 1.6, 0.05], eq_q: [0.5, 3, 0.1],
  crossfade: [0, 12, 1], tiles_hide: [0, 120, 5], sleep_after: [0, 60, 1],
  news_photo: [0, 100, 5], news_veil: [0, 100, 5], news_blur: [0, 3, 0.1], news_size: [2, 7, 0.1], news_text: [20, 100, 5], news_every: [5, 120, 5], news_fade: [0, 4, 0.1],
});

// Âge d'un article dans la langue de HA ; vide sans date, ou si l'horloge du flux est en avance de plus d'une heure.
function newsAge(t) {
  const m = t ? Math.round((Date.now() / 1000 - t) / 60) : NaN;
  if (!(m > -60)) return "";
  const [v, u] = m < 60 ? [Math.max(1, m), "minute"] : m < 1440 ? [Math.round(m / 60), "hour"] : [Math.round(m / 1440), "day"];
  return new Intl.RelativeTimeFormat(LOC(), { style: "short" }).format(-v, u);
}

// Fichiers .feq de foobar2000 : 18 gains en dB, un par ligne, sur ces bandes ; ramenés à nos 10 octaves en log2 f.
const FEQ18 = [55, 77, 110, 156, 220, 311, 440, 622, 880, 1200, 1800, 2500, 3500, 5000, 7000, 10000, 14000, 20000];
function cap(t) {
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}
function feqTo10(g) {
  if (g.length === 10) return g;
  const xs = FEQ18.map(Math.log2);
  return FREQ.map((f) => {
    const x = Math.log2(f);
    if (x <= xs[0]) return g[0];
    for (let i = 0; i < 17; i++) if (x <= xs[i + 1]) return g[i] + ((g[i + 1] - g[i]) * (x - xs[i])) / (xs[i + 1] - xs[i]);
    return g[17];
  });
}

// Réponse en dB d'un BiquadFilterNode, d'après les formules de la spec Web Audio (shelf S = 1).
// Calculée ici plutôt que par getFrequencyResponse, qui lit le gain en cours de lissage (setTargetAtTime).
function biquadDb(type, f0, gain, q, fs, f) {
  const A = Math.pow(10, gain / 40), w0 = (2 * Math.PI * f0) / fs, c = Math.cos(w0), s = Math.sin(w0);
  let b0, b1, b2, a0, a1, a2;
  if (type === "peaking") {
    const al = s / (2 * q);
    [b0, b1, b2, a0, a1, a2] = [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
  } else {
    const al = (s / 2) * Math.SQRT2, k = 2 * Math.sqrt(A) * al, sg = type === "lowshelf" ? 1 : -1;
    b0 = A * (A + 1 - sg * (A - 1) * c + k);
    b1 = sg * 2 * A * (A - 1 - sg * (A + 1) * c);
    b2 = A * (A + 1 - sg * (A - 1) * c - k);
    a0 = A + 1 + sg * (A - 1) * c + k;
    a1 = -sg * 2 * (A - 1 + sg * (A + 1) * c);
    a2 = A + 1 + sg * (A - 1) * c - k;
  }
  const w = (2 * Math.PI * f) / fs, cw = Math.cos(w), sw = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * cw + b2 * c2, ni = b1 * sw + b2 * s2, dr = a0 + a1 * cw + a2 * c2, di = a1 * sw + a2 * s2;
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/* ── WebGL : aurore + spectre LED 32 bandes + reflet de la vitre ── */
const NB = 32;
const VS = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FS = [
  "#ifdef GL_FRAGMENT_PRECISION_HIGH", "precision highp float;", "#else", "precision mediump float;", "#endif",
  "uniform vec2 R;uniform float T,AUR,GLW,ON,SPI,BASE,NSEG;uniform vec3 A,A2;uniform vec4 SP;uniform sampler2D B;",
  "float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}",
  "float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);",
  " return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}",
  "float fbm(vec2 p){float s=0.,a=.5;for(int k=0;k<5;k++){s+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}",
  "void main(){",
  " vec2 fc=gl_FragCoord.xy, p=fc/R; float asp=R.x/R.y;",
  " vec3 col=mix(vec3(.010,.013,.024),vec3(.022,.020,.045),p.y);",
  " for(int k=0;k<2;k++){ float fk=float(k);",
  "  float w=fbm(vec2(p.x*asp*.55+T*.025+fk*3.1,T*.04+fk));",
  "  float y0=.62-fk*.22+(w-.5)*.45;",
  "  float d=p.y-y0; float curtain=exp(-d*d*(d>0.?9.:38.));",
  "  float str=.55+.45*fbm(vec2(p.x*asp*7.+fk*5.,T*.15));",
  "  col+=AUR*curtain*str*mix(A,A2,clamp(p.x+fk*.3-.1,0.,1.))*(.42-fk*.12);",
  " }",
  " col*=1.-.55*pow(length((p-.5)*vec2(1.,1.3)),2.2);",
  " vec3 c0=col;",
  " vec2 q=(fc-SP.xy)/SP.zw;",
  " if(q.x>=0.&&q.x<=1.&&q.y>=0.&&q.y<=1.){",
  "  float fi=floor(q.x*32.); float u=fract(q.x*32.);",
  "  vec4 b=texture2D(B,vec2((fi+.5)/32.,.5)); float lev=b.r, pkv=b.g;",
  "  float base=BASE, hh=1.-base, segH=hh/NSEG;",
  "  float cell=step(.14,u)*step(u,.86), hb=step(.001,BASE);",
  "  float y=q.y-base;",
  "  vec3 bc=mix(A,A2,q.x); vec3 hot=mix(bc,vec3(1.),.55);",
  "  if(y>=0.){",
  "   float seg=step(fract(y/segH),.72);",
  "   float on=step(y,lev*hh);",
  "   vec3 c=mix(bc,hot,y/hh);",
  "   col=mix(col,c*1.15,on*seg*cell);",
  "   col+=c*mix(.05,.07,hb)*seg*cell*(1.-on);",
  "   float pkY=pkv*hh; col+=hot*cell*smoothstep(segH*.35,0.,abs(y-pkY))*.95*step(.02,pkv);",
  "   col+=hb*bc*GLW*.18*exp(-max(y-lev*hh,0.)*22.)*smoothstep(0.,.5,u*(1.-u)*4.);",
  "  } else {",
  "   float ry=-y; float seg=step(fract(ry/segH),.72);",
  "   float on=step(ry,lev*hh*.55);",
  "   col+=bc*on*seg*cell*.22*(1.-ry/base);",
  "  }",
  "  col=mix(c0,col,SPI);",
  " }",
  " float g=p.x*.55+p.y; col+=vec3(.9,.95,1.)*.035*smoothstep(.95,1.15,g)*smoothstep(1.55,1.15,g);",
  " float v=clamp((ON-.15)/.85,0.,1.), hw=clamp(ON/.15,0.,1.);",
  " float hh2=mix(.004,.62,v*v), ww=mix(0.,.62,hw*hw); vec2 dc=abs(p-.5);",
  " float msk=(1.-smoothstep(hh2-.004,hh2+.004,dc.y))*(1.-smoothstep(ww-.01,ww+.01,dc.x));",
  " col=(col+vec3(.85,.9,1.)*(1.-v)*step(.001,ON)*.9)*msk;",
  " col+=vec3(.9,.95,1.)*.03*smoothstep(1.2,1.5,g)*(1.-ON);",
  " gl_FragColor=vec4(col,1.);",
  "}",
].join("\n");

// Éclat 0 = aspect validé au banc (90 %/62 %, 85 %/66 %) ; 1 = couleur pure (100 %/50 %).
function fontLoad(f) {
  const id = TAG + "-font-" + f[0];
  if (!f[2] || document.getElementById(id)) return;
  const el = document.createElement("style");
  el.id = id;
  el.textContent = "@font-face{font-family:'" + f[1] + "';src:url(\"" + new URL("font-" + f[0] + ".woff2" + Q, MODULE_URL).href +
    "\") format('woff2');font-weight:" + f[2] + ";font-display:swap}";
  document.head.appendChild(el);
}
function fontStack(f) {
  return f[2] ? "'" + f[1] + "'," + SYS_FONT : SYS_FONT;
}
function accCols(h, h2, v) {
  return [hsl(h, 0.9 + 0.1 * v, 0.62 - 0.12 * v), hsl(h2, 0.85 + 0.15 * v, 0.66 - 0.16 * v)];
}
function rgbs(v, a) {
  const c = v.map((x) => Math.round(x * 255)).join(",");
  return a === undefined ? "rgb(" + c + ")" : "rgba(" + c + "," + a + ")";
}
function hsl(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  const f = (n) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/* ── visu plein écran « couloir spectre » (WebGL2) ──
   Immeubles = bandes du spectre (graves devant), flux au sol poussés par les basses, pochette au centre.
   Calque posé sur document.body : un ancêtre de la carte avec transform ou contain piégerait un position:fixed.
   Contexte WebGL2 créé à l'ouverture et rendu à la fermeture : la carte n'en garde qu'un (le WebGL1 de l'écran). */
// Valeurs réglées à l'œil au banc d'essai (ha-card-preview-bench, 2026-12-05) : ne pas les rechoisir au jugé.
const VISU = { bands: 28, gain: 0.5, smooth: 0.82, height: 0.45, width: 16, density: 0.9, psize: 1.1, edge: 0.22, speed: 0.9, kick: 3.8,
  cover: 0.32, pulse: 0.085, rim: 0.8, halo: 0.6, bloom: 0.55, bloomr: 1.6, thresh: 0.35, trail: 0.6, chroma: 0.0035, grain: 0.035,
  vign: 0.55, sway: 0.6, scale: 0.7 };
// Seuls ces réglages passent par l'éditeur (visu_<clé>) ; les autres restent ceux du banc.
const VISU_ED = ["cover", "gain", "bloom", "trail", "scale"];
Object.assign(RANGES, { visu_cover: [0.12, 0.7, 0.01], visu_gain: [0.3, 3, 0.05], visu_bloom: [0, 2, 0.05], visu_trail: [0, 0.95, 0.01], visu_scale: [0.35, 1, 0.05] });

const VZ_COMMON = `
uniform mat4 uVP;
uniform float uE[64];
uniform float uN, uW, uStep, uZ0, uHgt, uTravel, uT, uBass, uPS, uRes, uL, uDepth, uEdge;
uniform vec3 uC1, uC2;
float eOf(float b){ return uE[int(clamp(b,0.0,63.0))]; }
float bh(float band, float rnd, float row){
  float h = 2.0 + rnd*3.0 + eOf(band)*uHgt*16.0;
  return row > 0.5 ? h*1.35 + 4.0 + rnd*7.0 : h;
}
float innerX(float side, float row){ return side*(uW*0.5 + 1.0 + row*(uDepth + 2.5)); }
float zCen(float band, float row){ return -(uZ0 + band*uStep + row*uStep*0.5); }
vec3 sideCol(float side, float band){
  vec3 a = side < 0.0 ? uC1 : uC2; vec3 b = side < 0.0 ? uC2 : uC1;
  return mix(a, b, band/max(uN,1.0)*0.35);
}
float fade(float w){ return smoothstep(uL*1.05, uL*0.45, w) * smoothstep(0.6, 3.0, w); }`;
const VZ_FSV = `#version 300 es
out vec2 vUv;
void main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); vUv = p; gl_Position = vec4(p*2.0-1.0,0.0,1.0); }`;
const VZ_LINE = `#version 300 es
precision highp float;
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
${VZ_COMMON}
out vec3 vCol; out float vA;
void main(){
  float band=aB.x, side=aB.y, rnd=aB.z, row=aB.w;
  float h = bh(band, rnd, row), hl = uStep*0.42;
  float xi = innerX(side,row), xo = xi + side*uDepth;
  vec3 p = vec3(mix(xi,xo,aA.x), aA.y*h, zCen(band,row) + (aA.z-0.5)*2.0*hl);
  gl_Position = uVP*vec4(p,1.0);
  float e = eOf(band);
  vCol = mix(sideCol(side,band), vec3(1.0), e*0.25);
  vA = uEdge*(0.6 + e*1.2)*(row>0.5?0.55:1.0)*fade(gl_Position.w);
}`;
const VZ_PT = `#version 300 es
precision highp float;
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
${VZ_COMMON}
out vec3 vCol; out float vA;
void main(){
  float kind = aB.w; vec3 p; float a; float sz = 1.0;
  if (kind < 0.5){
    float band=aB.x, side=aB.y, row=aB.z, rnd = aA.z;
    float h = bh(band, rnd, row), hl = uStep*0.42;
    float xi = innerX(side,row), xo = xi + side*uDepth;
    if (aA.w < 0.65) p = vec3(xi + side*0.03, aA.y*h, zCen(band,row) + (aA.x-0.5)*2.0*hl);
    else             p = vec3(mix(xi,xo,aA.x), aA.y*h, zCen(band,row) + hl);
    float e = eOf(band);
    float tw = 0.55 + 0.45*sin(uT*(0.7+fract(aA.w*7.3)*2.5) + aA.w*40.0);
    a = (0.38 + e*0.5 + smoothstep(0.7,1.0,aA.y)*(0.4+e*1.4)) * tw * (row>0.5?0.6:1.0);
    vCol = mix(sideCol(side,band), vec3(1.0), smoothstep(0.85,1.0,aA.y)*e*0.6);
  } else if (kind < 1.5){
    float z = -uL + mod(aA.z*uL + uTravel*0.45, uL);
    float side = sign(aA.x);
    p = vec3(aA.x*(uW*0.5) + side*(uW*0.5+2.0), aA.y, z);
    a = 0.22 + 0.12*sin(uT*1.7 + aA.w*30.0);
    vCol = side < 0.0 ? uC1 : uC2; sz = 0.8;
  } else {
    float side = aB.x;
    float z = -uL + mod(aA.y*uL + uTravel*(0.75+0.5*aA.z), uL);
    p = vec3(side*(uW*0.5-1.7) + (aA.x-0.5)*2.8, 0.03 + aA.w*0.06, z);
    a = (0.5 + uBass*1.1) * (0.6 + 0.4*aA.z);
    vCol = mix(side < 0.0 ? uC1 : uC2, vec3(1.0), 0.15 + uBass*0.25); sz = 1.25;
  }
  gl_Position = uVP*vec4(p,1.0);
  float w = gl_Position.w;
  gl_PointSize = clamp(uPS*sz*uRes*70.0/max(w,0.1), 1.6, 22.0*uRes);
  vA = a*fade(w);
}`;
const VZ_ADD = `#version 300 es
precision highp float;
in vec3 vCol; in float vA; out vec4 o;
uniform float uPt;
void main(){
  float k = 1.0;
  if (uPt > 0.5){ vec2 c = gl_PointCoord*2.0-1.0; float d = dot(c,c); if (d>1.0) discard; k = exp(-d*2.6); }
  o = vec4(vCol*vA*k, 1.0);
}`;
const VZ_TRAIL = `#version 300 es
precision highp float;
uniform sampler2D uScene, uPrev; uniform float uTrail; in vec2 vUv; out vec4 o;
void main(){ o = vec4(max(texture(uScene,vUv).rgb, texture(uPrev,vUv).rgb*uTrail), 1.0); }`;
const VZ_BRIGHT = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uTh; in vec2 vUv; out vec4 o;
void main(){ vec3 c = texture(uTex,vUv).rgb; float l = max(c.r,max(c.g,c.b)); o = vec4(c*smoothstep(uTh, uTh+0.35, l), 1.0); }`;
const VZ_BLUR = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uDir; in vec2 vUv; out vec4 o;
void main(){
  vec3 c = texture(uTex,vUv).rgb*0.227027;
  c += (texture(uTex,vUv+uDir*1.3846).rgb + texture(uTex,vUv-uDir*1.3846).rgb)*0.3162162;
  c += (texture(uTex,vUv+uDir*3.2308).rgb + texture(uTex,vUv-uDir*3.2308).rgb)*0.0702703;
  o = vec4(c,1.0);
}`;
// La pochette est une <img> posée sur le canvas : une image d'une autre origine sans CORS (Spotify) ne peut pas devenir une texture.
const VZ_COMP = `#version 300 es
precision highp float;
uniform sampler2D uAcc, uB1, uB2;
uniform float uBloom, uChroma, uGrain, uVign, uT, uHalo, uBass, uCov, uAsp;
uniform vec2 uCtr; uniform vec3 uC1, uC2;
in vec2 vUv; out vec4 o;
float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 c = vUv-0.5;
  vec2 off = c*uChroma*3.0;
  vec3 col = vec3(texture(uAcc,vUv+off).r, texture(uAcc,vUv).g, texture(uAcc,vUv-off).b);
  col += (texture(uB1,vUv).rgb + texture(uB2,vUv).rgb*1.4)*uBloom;
  vec2 p = vUv - (uCtr*0.5+0.5); p.x *= uAsp;
  vec2 q = abs(p) - vec2(uCov*0.5);
  float db = length(max(q,0.0));
  vec3 hc = mix(uC1, uC2, 0.5+0.5*sin(atan(p.y,p.x) + uT*0.4));
  col += hc*uHalo*(0.5+uBass*1.2)*exp(-db*9.0)*step(0.0005, db);
  col = 1.0 - exp(-col*1.25);
  col *= 1.0 - uVign*smoothstep(0.35, 0.95, length(c*vec2(1.0, 1.1))*1.25);
  col += (h21(vUv*vec2(1931.0,1173.0) + fract(uT)*17.0) - 0.5)*uGrain;
  o = vec4(col, 1.0);
}`;
const VZ_EDGES = [[0,0,0,1,0,0],[0,1,0,1,1,0],[0,0,1,1,0,1],[0,1,1,1,1,1],[0,0,0,0,1,0],[1,0,0,1,1,0],
  [0,0,1,0,1,1],[1,0,1,1,1,1],[0,0,0,0,0,1],[1,0,0,1,0,1],[0,1,0,0,1,1],[1,1,0,1,1,1]];
const VZ_CSS = `
.nmv{position:fixed;inset:0;z-index:2147483000;background:#000;cursor:zoom-out;opacity:0;transition:opacity .45s ease;touch-action:none;overflow:hidden}
.nmv.in{opacity:1}
.nmv canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.nmv .cv{position:absolute;left:50%;aspect-ratio:1;border-radius:4%;overflow:hidden;transform-origin:50% 50%;will-change:transform}
.nmv .cv img{width:100%;height:100%;object-fit:cover;display:block}
.nmv .cv i{position:absolute;inset:-50%;background:linear-gradient(135deg,transparent 46%,rgba(255,255,255,.22) 50%,transparent 54%);animation:nmvSheen 16s linear infinite}
.nmv .tx{position:absolute;left:0;right:0;bottom:6%;text-align:center;color:#f4f4ff;pointer-events:none;padding:0 6vw;
  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-shadow:0 0 24px rgba(0,0,0,.9),0 0 3px #000}
.nmv .t1{font-size:clamp(20px,3.4vw,46px);font-weight:200;letter-spacing:.08em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nmv .t2{margin-top:.5em;font-size:clamp(11px,1.2vw,15px);font-weight:500;letter-spacing:.3em;text-transform:uppercase;opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nmv.inl{position:absolute;z-index:6;border-radius:inherit}
.nmv.inl .tx{bottom:5%;padding:0 4cqw}
.nmv.inl .t1{font-size:clamp(13px,4.2cqw,34px)}
.nmv.inl .t2{font-size:clamp(9px,1.6cqw,13px)}
.nmv .fsb{position:absolute;top:2.5%;right:2%;z-index:2;width:44px;height:44px;border-radius:10px;border:1px solid rgba(255,255,255,.28);
  background:rgba(8,10,22,.55);color:#fff;display:grid;place-items:center;cursor:pointer;padding:0}
.nmv .fsb:hover{background:rgba(40,44,80,.7)}
.nmv .fsb:focus-visible{outline:2px solid #fff;outline-offset:2px}
.nmv .fsb svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
@keyframes nmvSheen{from{transform:translate(-60%,-60%)}to{transform:translate(60%,60%)}}
@media (prefers-reduced-motion:reduce){.nmv .cv i{animation:none;display:none}}`;

class NeonVisu {
  // inl : dans l'écran de la carte (bouton ⛶ pour passer en plein écran) ; sinon calque plein écran sur la page.
  constructor(card, inl) {
    this.card = card;
    this.inl = !!inl;
    this.E = new Float32Array(64);
    this.bass = this.bassSlow = this.kick = this.travel = 0;
    this.cur = 0;
    this.built = { n: -1, d: -1 };
  }

  // Ouvre le calque ; false si WebGL2 manque ou si un shader est refusé (l'appelant garde l'ancien zoom).
  open() {
    // Dans l'écran, le calque vit dans le shadow root de la carte : les styles du document n'y entrent pas.
    const home = this.inl ? this.card._root : document.head;
    if (!home.querySelector("#nmv-css")) {
      const s = document.createElement("style");
      s.id = "nmv-css";
      s.textContent = VZ_CSS;
      home.appendChild(s);
    }
    const el = document.createElement("div");
    el.className = this.inl ? "nmv inl" : "nmv";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", tx("Visu plein écran (toucher pour fermer)"));
    el.innerHTML = '<canvas></canvas><div class="cv"><img alt="" referrerpolicy="no-referrer"><i></i></div><div class="tx"><div class="t1"></div><div class="t2"></div></div>' +
      (this.inl ? '<button class="fsb" type="button" aria-label="' + tx("Plein écran") + '"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>' : "");
    this.el = el;
    this.cv = el.querySelector("canvas");
    this.cvBox = el.querySelector(".cv");
    this.img = el.querySelector(".cv img");
    try {
      this._init();
    } catch (err) {
      console.warn(TAG + ": visu indisponible,", err.message);
      this.gl = null;
      return false;
    }
    (this.inl ? this.card.$(".screen") : document.body).appendChild(el);
    requestAnimationFrame(() => el.classList.add("in"));
    this._close = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.(); // dans l'écran, le clic remonterait jusqu'aux tuiles de la carte
      if (e?.target?.closest?.(".fsb")) this.card._visuFull();
      else this.card._visuClose();
    };
    this._key = (e) => { if (e.key === "Escape") this._close(e); };
    this._fsc = () => { if (this._fs && !(document.fullscreenElement || document.webkitFullscreenElement)) this._close(); };
    el.addEventListener("click", this._close);
    window.addEventListener("keydown", this._key);
    document.addEventListener("fullscreenchange", this._fsc);
    document.addEventListener("webkitfullscreenchange", this._fsc);
    // Plein écran du navigateur en plus du calque quand il est permis (refusé dans l'app Companion iOS : le calque suffit).
    const rq = this.inl ? null : el.requestFullscreen || el.webkitRequestFullscreen;
    try {
      const r = rq?.call(el);
      if (r?.then) r.then(() => { this._fs = true; }, () => {});
      else if (rq) this._fs = true;
    } catch (e) { /* refusé : le calque couvre déjà la fenêtre */ }
    this.t0 = this.last = performance.now();
    const loop = (now) => {
      if (!this.gl) return;
      this._raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      // Une image qui lève lèverait à chaque image : on ferme plutôt que de laisser une visu figée.
      try { this._frame(now); } catch (err) { console.warn(TAG + ": visu arrêtée,", err.message); this.card._visuClose(); }
    };
    this._raf = requestAnimationFrame(loop);
    return true;
  }

  close() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener("keydown", this._key);
    document.removeEventListener("fullscreenchange", this._fsc);
    document.removeEventListener("webkitfullscreenchange", this._fsc);
    if (this._fs && (document.fullscreenElement || document.webkitFullscreenElement) === this.el) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      // Libérés un par un : loseContext seul laisse certains pilotes garder la mémoire jusqu'au ramasse-miettes.
      for (const pr of Object.values(this.P || {})) gl.deleteProgram(pr.p);
      for (const v of [this.vaoL, this.vaoP, this.vaoE]) gl.deleteVertexArray(v);
      for (const b of [...(this.bufL || []), ...(this.bufP || [])]) gl.deleteBuffer(b);
      for (const x of Object.values(this.T || {})) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    this.gl = null;
    this.T = null;
    const el = this.el;
    if (el) { el.classList.remove("in"); setTimeout(() => el.remove(), 450); }
    this.el = null;
  }

  _init() {
    const gl = this.cv.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 indisponible");
    this.gl = gl;
    this.half = !!gl.getExtension("EXT_color_buffer_float");
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader : " + gl.getShaderInfoLog(s));
      return s;
    };
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Link : " + gl.getProgramInfoLog(p));
      const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ""); u[nm] = gl.getUniformLocation(p, nm); }
      return { p, u };
    };
    this.P = { line: prog(VZ_LINE, VZ_ADD), pt: prog(VZ_PT, VZ_ADD), trail: prog(VZ_FSV, VZ_TRAIL), bright: prog(VZ_FSV, VZ_BRIGHT),
      blur: prog(VZ_FSV, VZ_BLUR), comp: prog(VZ_FSV, VZ_COMP) };
    this.vaoL = gl.createVertexArray();
    this.vaoP = gl.createVertexArray();
    this.vaoE = gl.createVertexArray();
    this.bufL = [gl.createBuffer(), gl.createBuffer()];
    this.bufP = [gl.createBuffer(), gl.createBuffer()];
    this.T = null;
    this.tw = this.th = 0;
    // La perte volontaire (close) arrive après coup : elle ne doit pas fermer la visu rouverte entre-temps (bouton ⛶).
    this.cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (this.card._visu === this) this.card._visuClose(); }, { once: true });
  }

  _bind(vao, bufs, A, B) {
    const gl = this.gl;
    gl.bindVertexArray(vao);
    [A, B].forEach((arr, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[i]);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 0, 0);
    });
    gl.bindVertexArray(null);
  }

  _build(N, dens) {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const LA = [], LB = [], PA = [], PB = [];
    for (const side of [-1, 1]) for (let row = 0; row < 2; row++) for (let b = 0; b < N; b++) {
      const r = rnd();
      for (const e of VZ_EDGES) { LA.push(e[0], e[1], e[2], 0, e[3], e[4], e[5], 0); LB.push(b, side, r, row, b, side, r, row); }
      const cnt = Math.round(dens * (row ? 120 : 170));
      for (let i = 0; i < cnt; i++) { PA.push(rnd(), rnd(), r, rnd()); PB.push(b, side, row, 0); }
    }
    for (let i = 0, n = Math.round(5000 * dens); i < n; i++) { const s = rnd() < 0.5 ? -1 : 1; PA.push(s * (0.2 + rnd() * 3.5), rnd() * 34, rnd(), rnd()); PB.push(0, 0, 0, 1); }
    for (const side of [-1, 1]) for (let i = 0, n = Math.round(4200 * dens); i < n; i++) { PA.push(rnd(), rnd(), rnd(), rnd()); PB.push(side, 0, 0, 2); }
    this._bind(this.vaoL, this.bufL, new Float32Array(LA), new Float32Array(LB));
    this._bind(this.vaoP, this.bufP, new Float32Array(PA), new Float32Array(PB));
    this.nL = LA.length / 4;
    this.nP = PA.length / 4;
    this.built = { n: N, d: dens };
  }

  _target(w, h) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, this.half ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, this.half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }

  _size(w, h) {
    const gl = this.gl;
    if (this.T) for (const x of Object.values(this.T)) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }
    const w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1), w4 = Math.max(1, w >> 2), h4 = Math.max(1, h >> 2);
    this.T = { scene: this._target(w, h), a0: this._target(w, h), a1: this._target(w, h), h0: this._target(w2, h2), h1: this._target(w2, h2),
      q0: this._target(w4, h4), q1: this._target(w4, h4) };
    this.tw = w;
    this.th = h;
  }

  // Vrai spectre seulement si le son passe par le Web Audio de la carte ; sinon une dérive calme, sans faux coups de basse.
  _energy(N, t, V) {
    const k = this.card, an = k._an, E = this.E;
    const live = k.S.on && k.S.src !== "spotify" && an && k._wa(k._audio) && k._playing();
    if (live) {
      if (!this.fft || this.fft.length !== an.frequencyBinCount) this.fft = new Uint8Array(an.frequencyBinCount);
      if (this.binsN !== N || this.binsSr !== k._actx.sampleRate) {
        const nyq = k._actx.sampleRate / 2, nb = an.frequencyBinCount, lo = 35, hi = 14000;
        this.bins = [];
        for (let i = 0; i < N; i++) {
          const f0 = lo * Math.pow(hi / lo, i / N), f1 = lo * Math.pow(hi / lo, (i + 1) / N);
          const b0 = Math.min(nb - 1, Math.floor((f0 / nyq) * nb)), b1 = Math.min(nb, Math.max(b0 + 1, Math.ceil((f1 / nyq) * nb)));
          this.bins.push([b0, b1]);
        }
        this.binsN = N;
        this.binsSr = k._actx.sampleRate;
      }
      an.getByteFrequencyData(this.fft);
      for (let i = 0; i < N; i++) {
        const [b0, b1] = this.bins[i];
        let s = 0;
        for (let j = b0; j < b1; j++) s += this.fft[j];
        const v = Math.min(1, Math.pow(s / (b1 - b0) / 255, 1.3) * V.gain * (1 + (i / N) * 0.8));
        E[i] += (v - E[i]) * (v > E[i] ? 0.6 : 1 - V.smooth);
      }
    } else {
      const lvl = k._playing() ? 1 : 0.5;
      for (let i = 0; i < N; i++) {
        const v = (0.2 + 0.12 * Math.sin(t * 0.45 + i * 0.37) + 0.06 * Math.sin(t * 1.1 - i * 0.9)) * lvl;
        E[i] += (v - E[i]) * 0.05;
      }
    }
    const nb = Math.max(1, Math.round(N * 0.08));
    let b = 0;
    for (let i = 0; i < nb; i++) b += E[i];
    b /= nb;
    this.bass = b;
    this.bassSlow += (b - this.bassSlow) * 0.03;
    const kk = live ? Math.min(1, Math.max(0, (b - this.bassSlow * 1.05) * 4)) : 0;
    this.kick = Math.max(kk, this.kick * 0.9);
  }

  _frame(now) {
    const gl = this.gl, k = this.card, V = k._cfg.visu, T0 = this.P;
    const dt = Math.min(0.05, (now - this.last) / 1000), t = (now - this.t0) / 1000;
    this.last = now;
    // Calque pas encore mis en page : rien à dessiner, et la pochette serait placée hors écran.
    if (!this.cv.clientWidth || !this.cv.clientHeight) return;
    const N = Math.round(V.bands);
    if (N !== this.built.n || V.density !== this.built.d) this._build(N, V.density);
    const d = Math.min(2, devicePixelRatio || 1);
    const W = Math.max(64, Math.round(this.cv.clientWidth * d * V.scale)), H = Math.max(36, Math.round(this.cv.clientHeight * d * V.scale));
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    if (W !== this.tw || H !== this.th) this._size(W, H);
    this._energy(N, t, V);
    if (!REDUCED) this.travel += dt * V.speed * 18 * (1 + V.kick * this.kick);

    const asp = W / H, L = 150, step = (L - 8) / N, sw = REDUCED ? 0 : V.sway;
    const eye = [Math.sin(t * 0.13) * 0.9 * sw, 1.7 + Math.sin(t * 0.09) * 0.35 * sw, 2.0];
    const VP = vzMul(vzPersp((72 * Math.PI) / 180, asp, 0.08, 360), vzLook(eye, [Math.sin(t * 0.07) * 1.2 * sw, 2.6, -60], [Math.sin(t * 0.05) * 0.02 * sw, 1, 0]));
    const [c1, c2] = k._pal ? accCols(...k._pal) : accCols(k._cfg.hue, k._cfg.hue2, k._cfg.vivid);
    const res = H / 720, TT = this.T;

    gl.bindFramebuffer(gl.FRAMEBUFFER, TT.scene.f);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.006, 0.008, 0.02, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (const [pr, vao, mode, n, pt] of [[T0.line, this.vaoL, gl.LINES, this.nL, 0], [T0.pt, this.vaoP, gl.POINTS, this.nP, 1]]) {
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, VP);
      gl.uniform1fv(pr.u.uE, this.E);
      const set = (u, v) => { if (pr.u[u] != null) gl.uniform1f(pr.u[u], v); };
      set("uN", N); set("uW", V.width); set("uStep", step); set("uZ0", 6); set("uHgt", V.height); set("uTravel", this.travel);
      set("uT", t); set("uBass", this.bass); set("uPS", V.psize); set("uRes", res); set("uL", L); set("uDepth", 6); set("uEdge", V.edge); set("uPt", pt);
      gl.uniform3fv(pr.u.uC1, c1);
      gl.uniform3fv(pr.u.uC2, c2);
      gl.bindVertexArray(vao);
      gl.drawArrays(mode, 0, n);
    }
    gl.disable(gl.BLEND);

    const half = V.cover * (1 + V.pulse * this.kick + V.pulse * 0.5 * this.bass), ctr = [0, 0.04];
    const A = this.cur ? TT.a1 : TT.a0, Pv = this.cur ? TT.a0 : TT.a1;
    this.cur ^= 1;
    const pass = (pr, tgt) => { gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.f : null); gl.viewport(0, 0, tgt ? tgt.w : W, tgt ? tgt.h : H); gl.useProgram(pr.p); gl.bindVertexArray(this.vaoE); };
    const tex = (pr, name, tx0, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx0); gl.uniform1i(pr.u[name], unit); };
    pass(T0.trail, A); tex(T0.trail, "uScene", TT.scene.t, 0); tex(T0.trail, "uPrev", Pv.t, 1); gl.uniform1f(T0.trail.u.uTrail, REDUCED ? 0 : V.trail); gl.drawArrays(gl.TRIANGLES, 0, 3);
    pass(T0.bright, TT.h0); tex(T0.bright, "uTex", A.t, 0); gl.uniform1f(T0.bright.u.uTh, V.thresh); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const blur = (src, dst, dx, dy) => { pass(T0.blur, dst); tex(T0.blur, "uTex", src.t, 0); gl.uniform2f(T0.blur.u.uDir, (dx * V.bloomr) / dst.w, (dy * V.bloomr) / dst.h); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    blur(TT.h0, TT.h1, 1, 0); blur(TT.h1, TT.h0, 0, 1);
    blur(TT.h0, TT.q0, 1, 0); blur(TT.q0, TT.q1, 0, 1);
    const U = T0.comp.u;
    pass(T0.comp, null);
    tex(T0.comp, "uAcc", A.t, 0); tex(T0.comp, "uB1", TT.h0.t, 1); tex(T0.comp, "uB2", TT.q1.t, 2);
    gl.uniform1f(U.uBloom, V.bloom); gl.uniform1f(U.uChroma, V.chroma); gl.uniform1f(U.uGrain, V.grain); gl.uniform1f(U.uVign, V.vign);
    gl.uniform1f(U.uT, t); gl.uniform1f(U.uHalo, V.halo); gl.uniform1f(U.uBass, this.bass); gl.uniform1f(U.uCov, half); gl.uniform1f(U.uAsp, asp);
    gl.uniform2f(U.uCtr, ctr[0], ctr[1]); gl.uniform3fv(U.uC1, c1); gl.uniform3fv(U.uC2, c2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pochette et titres : en CSS, au-dessus du canvas, calés sur la même géométrie que le halo.
    const ch = this.cv.clientHeight, side = V.cover * ch, b = this.cvBox;
    const src = k.$(".cover img")?.src || "";
    if (src !== this.src) { this.src = src; this.img.src = src; }
    b.style.width = b.style.height = side + "px";
    b.style.top = ((1 - ctr[1]) * 0.5 * ch - side / 2) + "px";
    b.style.marginLeft = -side / 2 + "px";
    b.style.transform = "scale(" + (half / V.cover).toFixed(4) + ")";
    if (now - (this.txT || 0) > 500) {
      this.txT = now;
      const glow = rgbs(c1, 0.9), glow2 = rgbs(c2, 0.9), r = (V.rim * (1.2 + this.bass * 1.5)).toFixed(2);
      b.style.boxShadow = "0 0 0 1px rgba(255,255,255,.18), 0 0 " + 14 * r + "px " + 2 * r + "px " + glow + ", 0 0 " + 32 * r + "px " + glow2;
      this.el.querySelector(".t1").textContent = k.$(".title")?.textContent || "";
      this.el.querySelector(".t2").textContent = k.$(".artist")?.textContent || "";
    }
  }
}
function vzPersp(fy, a, n, f) {
  const t = 1 / Math.tan(fy / 2), nf = 1 / (n - f);
  return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0];
}
function vzLook(e, c, u) {
  let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = Math.hypot(zx, zy, zz);
  zx /= l; zy /= l; zz /= l;
  let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx;
  l = Math.hypot(xx, xy, xz);
  xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
}
function vzMul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}

class NeonMediaCard extends HTMLElement {
  static getStubConfig(hass) {
    const ids = Object.keys(hass?.states ?? {});
    return { entity: ids.find((id) => id.startsWith("media_player.spotify")) ?? "", media_folder: "media-source://media_source/local" };
  }

  static getConfigElement() {
    return document.createElement(TAG + "-editor");
  }

  constructor() {
    super();
    this._cfg = null;
    this._hass = null;
    this._root = this.attachShadow({ mode: "open" });
    this._built = false;
    this._raf = 0;
    this._tick = 0;
    this._detach = 0;
    this._visible = true;
    this._lv = new Float32Array(NB);
    this._pk = new Float32Array(NB);
    this._px = new Uint8Array(NB * 4);
    // src : source affichée ; queue : pistes du navigateur [{id,title}] ; libs : dossiers déjà parcourus
    this.S = { on: true, src: "mp3", vol: 50, shuffle: false, repeat: true, queue: [], idx: -1, fails: 0, libs: {}, loading: "", page: "home", eq: this._eqLoad() };
    Object.assign(this.S, this._playLoad());
    this._timers = new Map();
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error(tx("Configuration invalide"));
    this._cfgRaw = config;
    if (this._adopted) { this._adopted.setConfig(config); return; }
    config = { ...config, ...this._setLoad() };
    const c = { theme: "graphite", media_folder: "media-source://media_source/local", dlna_folder: "media-source://dlna_dms", entity: "", source: "", ...config };
    const dflt = { ...LOOK, ...EQ_LOOK, crossfade: XFADE, tiles_hide: TILES_HIDE, sleep_after: SLEEP_AFTER, ...NEWS_LOOK };
    for (const k of Object.keys(dflt)) c[k] = clamp(num(config[k], dflt[k]), RANGES[k][0], RANGES[k][1]);
    c.visu_open = config.visu_open === "full" ? "full" : "screen";
    c.visu = { ...VISU };
    for (const k of VISU_ED) c.visu[k] = clamp(num(config["visu_" + k], VISU[k]), RANGES["visu_" + k][0], RANGES["visu_" + k][1]);
    // seconde teinte non réglée : elle suit la teinte (écart historique de 55°)
    if (!Number.isFinite(+config.hue2) || config.hue2 === null || config.hue2 === "") c.hue2 = (c.hue + 55) % 360;
    c.news_url = typeof config.news_url === "string" ? config.news_url.trim().replace(/\s+/g, " ") : "";
    const outs = Array.isArray(config.outputs) ? config.outputs : typeof config.outputs === "string" ? [config.outputs] : [];
    c.outputs = outs.filter((e) => typeof e === "string" && e.startsWith("media_player.")).map((e) => e.trim());
    c.eq_folder = typeof config.eq_folder === "string" && config.eq_folder.trim() ? config.eq_folder.trim() : DATA_BASE + "eq/";
    if (!THEMES.includes(c.theme)) c.theme = "graphite";
    if (!FONT_IDS.includes(c.font)) c.font = "system";
    c.palette_ha = config.palette_ha === true || Number(config.palette_ha) === 1;
    c.level = config.level === true || Number(config.level) === 1;
    const prev = this._cfg;
    this._cfg = c;
    if (prev && (prev.media_folder !== c.media_folder || prev.dlna_folder !== c.dlna_folder)) { this.S.libs = {}; this._idxP = null; }
    if (prev && prev.eq_folder !== c.eq_folder) this._feqP = this._feq = null;
    if (prev && prev.news_url !== c.news_url) this._nwEdit = true;
    if (this._built) { this._applyLook(); this._idleArm(); }
    else if (this.isConnected) this.connectedCallback();
  }

  set hass(h) {
    setLang(h);
    this._hass = h;
    if (this._adopted) { this._adopted.hass = h; return; }
    // Les variables du theme sont posees par HA apres la mise a jour de hass : relecture differee.
    const tk = JSON.stringify([h.themes?.theme, h.themes?.darkMode, h.selectedTheme]);
    if (tk !== this._thk) { this._thk = tk; if (this._built && this._cfg.palette_ha) setTimeout(() => { this._applyLook(); this._setRender(); }, 80); }
    if (this._built) {
      this._syncSpotify(); this._syncRemote();
      if (this.S.page === "out") this._outRender();
      const tr = this.S.queue[this.S.idx];
      if (tr && this._tagFor !== tr.id && this._tagC?.get(tr.id)?.lost && !this._offline()) this._tagsFor(tr);
    }
  }

  getCardSize() {
    return 7;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  connectedCallback() {
    clearTimeout(this._detach);
    this._rmUnwatch(); // HA lui passe de nouveau hass
    if (!this._cfg) return;
    if (this._adopted) {
      if (this._adopted.parentNode === this._root) return; // reconnectee avec l'hote
      if (!this._adopted.isConnected) { this._root.appendChild(this._adopted); return; }
      this._adopted = null; // reprise entre-temps par une autre carte
    }
    if (!this._built) {
      const o = [...LIVE].reverse().find((x) => !x.isConnected && (x._playing() || x._rmSub || (x._audio && x.S.queue.length)));
      if (o) { this._adopt(o); return; }
      this._build();
      LIVE.add(this);
    }
    if (!this._gl && !this._glFailed) this._initGL();
    // Rien ne joue, ou titres pas encore quittés d'un geste : la carte s'affiche en veilleuse.
    this._lastAct = performance.now();
    this._setSleep(!!this._cfg.sleep_after && (!this._playing() || this._newsHold()));
    this._idleArm();
    this._loop();
  }

  // La carte orpheline est deplacee telle quelle : audio, graphe WebAudio et ecouteurs restent lies au meme objet.
  _adopt(o) {
    this._adopted = o;
    const s = document.createElement("style");
    s.textContent = ":host{display:block}";
    this._root.append(s, o);
    o.setConfig(this._cfgRaw);
    if (this._hass) o.hass = this._hass;
    if (o._audio && !o._audio.paused) o._msOwn();
  }

  disconnectedCallback() {
    if (this._adopted) return;
    this._visuClose();
    this._dwellStop();
    this._tagAb?.abort();
    this._tagFor = null;
    clearTimeout(this._idleT);
    cancelAnimationFrame(this._raf);
    clearTimeout(this._tick);
    this._raf = this._tick = 0;
    clearTimeout(this._detach);
    this._rmWatch();
    // Changement de vue : on garde tout une minute ; la musique du navigateur continue même au-delà.
    // Entre deux titres rien ne joue : une sortie suivie ou une reprise attendue compte comme une lecture.
    this._detach = setTimeout(() => {
      if (this.isConnected) return;
      this._releaseGL();
      if (!this._playing() && !this._rmSub && !this._connW) { this._releaseAudio(); LIVE.delete(this); }
    }, DETACH_MS);
  }

  /* ── construction du DOM ── */
  _build() {
    const theme = new URL("facade-" + this._cfg.theme + ".webp" + Q, MODULE_URL).href;
    this._themeOf = this._cfg.theme;
    this._cover = new URL("cover.webp" + Q, MODULE_URL).href;
    this._root.innerHTML =
      '<link rel="stylesheet" href="' + new URL("neon-media-card.css" + Q, MODULE_URL).href + '">' +
      "<style>:host{display:block}ha-card{background:none;border:0;box-shadow:none;overflow:visible}</style>" +
      '<ha-card><div class="ar" style="background-image:url(&quot;' + theme + '&quot;)">' +
      '<div class="keys">' + KEYS.map((k) => '<button class="key" data-k="' + k[0] + '" aria-label="' + tx(k[1]) + '"><span>' + svg(k[0]) + "</span></button>").join("") + "</div>" +
      '<div class="knob" role="slider" tabindex="0" aria-label="Volume" aria-valuemin="0" aria-valuemax="100">' +
      '<div class="cap"></div><svg viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="46"/><circle class="arc" cx="50" cy="50" r="46" transform="rotate(135 50 50)"/></svg></div>' +
      '<div class="screen"><canvas></canvas><div class="nite" aria-hidden="true"></div><div class="news" aria-hidden="true"><div class="lay"><i></i><a class="ntx" target="_blank" rel="noopener noreferrer" tabindex="-1"><h4></h4><p></p></a></div><div class="lay"><i></i><a class="ntx" target="_blank" rel="noopener noreferrer" tabindex="-1"><h4></h4><p></p></a></div></div><div class="ui">' +
      '<header class="status"><span class="clock">--:--</span>' +
      '<span class="pill"><i></i><span class="srcn"></span></span><span class="sp"></span>' +
      '<button class="pill slp" data-a="setgo" hidden aria-label="' + tx("Minuterie") + '"><span class="ic">' + svg("moon") + '</span><span class="sln"></span></button>' +
      '<span class="pill"><span class="ic">' + svg("out") + '</span><span class="outn"></span></span>' +
      '<span class="pill"><span class="ic">' + svg("volup") + '</span><span class="voln"></span></span></header>' +
      '<section class="np glass"><div class="cover"><img alt="" referrerpolicy="no-referrer"></div><div class="meta">' +
      '<div class="kicker"></div><div class="title"></div><div class="artist"></div>' +
      '<div class="prog"><span class="t0">0:00</span><div class="bar"><i></i></div><span class="t1"></span></div>' +
      '<div class="transport">' +
      '<button class="tb mini" data-t="shuffle" aria-label="' + tx("Aléatoire") + '"><span>' + svg("shuffle") + "</span></button>" +
      '<button class="tb" data-t="prev" aria-label="' + tx("Précédent") + '"><span>' + svg("prev") + "</span></button>" +
      '<button class="tb big" data-t="play" aria-label="' + tx("Lecture") + '"><span class="pp">' + svg("play") + "</span></button>" +
      '<button class="tb" data-t="next" aria-label="' + tx("Suivant") + '"><span>' + svg("next") + "</span></button>" +
      '<button class="tb mini" data-t="repeat" aria-label="' + tx("Répéter") + '"><span>' + svg("repeat") + "</span></button>" +
      '<button class="tb mini" data-t="stop" aria-label="' + tx("Arrêt") + '"><span>' + svg("stop") + "</span></button>" +
      "</div></div></section>" +
      '<div class="spec"></div>' +
      '<nav class="tiles">' + TILES.map((t) =>
        '<button class="tile glass" style="--i:' + TILES.indexOf(t) + '" data-id="' + t.id + '"' + (t.id === "mp3" ? ' title="' + tx("Appui long : relire la bibliothèque") + '"' : "") + '><span class="ic">' + svg(t.ic) +
        "</span><span><b>" + tx(t.t) + "</b><small></small></span></button>").join("") +
      "</nav>" + this._eqHTML() + this._spHTML() + "</div>" +
      '<div class="toast" role="status"></div><div class="volpop"></div></div></div></ha-card>';
    const $ = (s) => this._root.querySelector(s);
    this.$ = $;
    this._ar = $(".ar");
    this._scr = $(".screen");
    this._spec = $(".ui > .spec");
    this._espec = $(".zone .spec");
    this._zone = $(".zone");
    this._bindBands();
    $("select.feq").addEventListener("change", (e) => { if (e.target.value) this._feqLoad(e.target.value); });
    this._arc = $(".knob .arc");
    this._ARC = 2 * Math.PI * 46 * 0.75; // anneau de 270°
    this._arc.style.strokeDasharray = this._ARC + " 999";
    $(".cover img").src = this._cover;
    this._ar.addEventListener("click", (e) => this._onClick(e));
    this._bindLongPress();
    for (const ev of ["pointerdown", "pointermove", "pointerleave", "wheel", "keydown"]) this._ar.addEventListener(ev, (e) => this._wake(e), { passive: true });
    // L'encart change de largeur à la fin du repli : le défilement du titre se recalcule.
    $(".ui").addEventListener("transitionend", (e) => { if (e.propertyName === "grid-template-columns") this._mq(); });
    this._bindKnob();
    new ResizeObserver(() => { this._fit(); this._mq(); if (this.S.page === "lists" && this._plView) this._plRows(true); }).observe(this._scr);
    this.$(".spg").addEventListener("scroll", () => { if (this.S.page === "lists" && this._plView) this._plRows(); }, { passive: true });
    this.$(".spg").addEventListener("pointerdown", (e) => this._plDragStart(e));
    this.$(".spg").addEventListener("input", (e) => {
      const r = e.target.closest?.('input[type="range"][data-k]');
      if (!r || this.S.page !== "set") return;
      const k = r.dataset.k;
      if ((k === "hue" || k === "hue2") && this._cfg.palette_ha) this._setPut({ hue: this._cfg.hue, hue2: this._cfg.hue2, [k]: +r.value, palette_ha: 0 });
      else this._setPut(k, +r.value);
      r.closest(".setr").querySelector(".nm small").textContent = SET_UI[k][1](this._cfg[k]);
      if (k === "vivid") this._root.querySelectorAll('.spg [data-a="setpal"] .sw').forEach((e, i) => {
        const [A, A2] = accCols(PALETTES[i][1], PALETTES[i][2], this._cfg.vivid);
        e.style.background = "linear-gradient(90deg," + rgbs(A) + "," + rgbs(A2) + ")";
      });
      if (k === "hue" || k === "hue2") {
        // mise à jour sur place : redessiner la page détruirait le curseur en plein geste
        const c = this._cfg, i = PALETTES.findIndex((p) => p[1] === c.hue && p[2] === c.hue2);
        this._root.querySelectorAll('.spg [data-a="setpal"]').forEach((b) => b.classList.toggle("on", +b.dataset.o === i));
        const pl = this.$('.spg [data-a="setpal"]')?.closest(".setr")?.querySelector(".nm small");
        if (pl) pl.textContent = i < 0 ? tx("Personnalisée") : tx(PALETTES[i][0]);
        this.$('.spg [data-a="setpalha"]')?.classList.remove("on");
      }
    });
    // Le conteneur écoute le clavier pour le réveil de l'écran : la saisie ne doit pas lui parvenir.
    for (const ev of ["keydown", "keyup", "keypress", "input"]) this.$(".spg").addEventListener(ev, (e) => {
      const t = e.target;
      if (!t.matches?.(".nwu")) return;
      e.stopPropagation();
      this._lastAct = performance.now(); // taper compte comme un geste : pas de veille en pleine saisie
      if (ev !== "keydown" || e.isComposing) return;
      if (e.key === "Enter") { e.preventDefault(); this._newsSet(t.value); }
      else if (e.key === "Escape") { e.preventDefault(); t.value = this._cfg.news_url; }
    });
    this.$(".spg").addEventListener("change", (e) => { if (e.target.matches?.(".nwu") && e.target.value.trim() !== this._cfg.news_url) this._newsSet(e.target.value); });
    this.$(".spg").addEventListener("change", (e) => { if (this.S.page === "set" && e.target.matches?.('input[type="range"]')) this._setRender(); });
    // Logos de stations : beaucoup d'URL mortes ; l'icône radio remplace l'image cassée.
    this.$(".spg").addEventListener("error", (e) => { const t = e.target; if (this.S.page === "radio" && t.tagName === "IMG") { t.insertAdjacentHTML("afterend", svg("radio")); t.remove(); } }, true);
    const plq = this.$(".plq");
    // Même champ pour le filtre de la page Playlists et la recherche de stations.
    const q = (v) => (this.S.page === "radio" ? this._rdSearch(v) : this._plFilter(v));
    plq.addEventListener("input", () => q(plq.value));
    // Le conteneur écoute le clavier pour le réveil de l'écran : la saisie ne doit pas lui parvenir.
    for (const ev of ["keydown", "keyup", "keypress"]) plq.addEventListener(ev, (e) => {
      e.stopPropagation();
      if (ev === "keydown" && e.key === "Escape" && plq.value) { e.preventDefault(); plq.value = ""; q(""); }
    });
    new IntersectionObserver((en) => { this._visible = en.at(-1)?.isIntersecting !== false; }).observe(this._ar); // un lot peut contenir [hors écran, à l'écran] : la dernière entrée fait foi
    this._built = true;
    this._applyLook();
    this._setVol(this.S.vol, false);
    this._showSource();
    this._eqPaint();
  }

  _eqHTML() {
    return '<section class="eqpanel glass">' +
      '<div class="eqhead"><span class="kicker">' + tx("Égaliseur · 10 bandes") + '</span><span class="pre"></span>' +
      '<select class="chip feq" aria-label="' + tx("Préréglages en fichier .feq") + '" hidden></select>' +
      '<button class="chip" data-a="bypass"></button></div>' +
      '<div class="zone"><div class="spec"></div>' +
      [-6, 6].map((g) => '<div class="gridl" style="top:' + (50 - (g / GMAX) * 50) + '%"></div>').join("") +
      '<div class="grid0"></div>' +
      '<svg class="curve" viewBox="0 0 1000 1000" preserveAspectRatio="none"><defs><linearGradient id="eqf" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" class="s0"/><stop offset="1" class="s1"/></linearGradient></defs><path class="fl" fill="url(#eqf)"/><path class="ln"/></svg>' +
      '<div class="bands">' + FLAB.map((l, i) => '<div class="band" data-i="' + i + '" role="slider" tabindex="0" aria-label="' + l +
        ' Hz" aria-valuemin="-12" aria-valuemax="12"><span class="g">0</span><span class="tr"></span><span class="fi"></span><span class="th"></span><span class="f">' +
        l + "</span></div>").join("") + "</div></div></section>" +
      '<nav class="presets">' + PRESETS.map((p, i) => '<button class="chip" data-p="' + i + '">' + tx(p[0]) + "</button>").join("") +
      '<span class="sp"></span><button class="chip" data-a="back">' + tx("Retour") + '</button></nav>';
  }

  _spHTML() {
    return '<section class="sppanel glass"><div class="sphead"><span class="kicker">Spotify</span><span class="spt"></span><span class="spsort"></span></div>' +
      '<div class="spg"></div></section>' +
      '<nav class="spnav"><button class="chip" data-a="spup" hidden>' + tx("‹ Précédent") + '</button><button class="chip" data-a="spall" hidden>' + tx("Tout lire") + '</button>' +
      '<span class="plnav"></span><input class="plq" type="search" placeholder="' + tx("Chercher : artiste, album, titre…") + '" spellcheck="false" autocomplete="off" hidden>' +
      '<span class="sp"></span><button class="chip" data-a="back">' + tx("Retour") + '</button></nav>';
  }

  _applyLook() {
    const c = this._cfg, st = this._ar.style;
    // _own : teintes de la carte, reprises quand le theme n'a pas de couleur exploitable.
    if (c.palette_ha) { c._own ??= [c.hue, c.hue2]; [c.hue, c.hue2] = this._haHues() || c._own; }
    if (this._themeOf !== c.theme) {
      const theme = new URL("facade-" + c.theme + ".webp" + Q, MODULE_URL).href, old = this._cover, img = this.$(".cover img");
      this._themeOf = c.theme;
      this._cover = new URL("cover.webp" + Q, MODULE_URL).href;
      st.backgroundImage = 'url("' + theme + '")';
      // Seule la pochette par défaut suit le thème (y compris le repli d'une pochette de titre injoignable).
      if (img.getAttribute("src") === old) { delete img.dataset.src; this._setCover(""); }
    }
    const ink = c.palette_ha && this._haInk();
    if (ink) { st.setProperty("--ink", ink); st.setProperty("--ink-hi", ink); }
    else { st.removeProperty("--ink"); st.removeProperty("--ink-hi"); }
    const F = FONTS.find((f) => f[0] === c.font);
    fontLoad(F);
    st.setProperty("--ff", fontStack(F));
    this._paletteTo([num(c.hue, LOOK.hue), num(c.hue2, LOOK.hue), num(c.vivid, 0)]);
    st.setProperty("--glow", c.glow);
    st.setProperty("--glass", c.glass);
    st.setProperty("--blur", c.blur + "px");
    st.setProperty("--fond", c.fond);
    st.setProperty("--ts", c.text);
    st.setProperty("--n-ph", c.news_photo / 100);
    st.setProperty("--n-ve", c.news_veil / 100);
    st.setProperty("--n-tx", c.news_text / 100);
    st.setProperty("--n-sz", c.news_size);
    st.setProperty("--n-bl", c.news_blur ? "blur(" + c.news_blur + "cqw)" : "none");
    st.setProperty("--n-in", c.news_blur ? "-" + 2 * c.news_blur + "cqw" : "0px"); // déborde pour cacher les bords transparents du flou
    st.setProperty("--n-fo", (REDUCED ? 0 : c.news_fade) + "s");
    st.setProperty("--cg", c.eq_curve_glow);
    st.setProperty("--thumb", c.eq_thumb);
    this.$(".curve .s0").setAttribute("stop-opacity", c.eq_fill);
    this.$(".curve .s1").setAttribute("stop-opacity", 0);
    this._filt?.forEach((b, i) => { if (i && i < 9) b.Q.value = c.eq_q; });
    this._eqCurve();
  }

  // Changement de teintes : glissement de PAL_MS (teinte par le plus court chemin) au lieu d'un saut ;
  // this._pal = teintes affichées, lues aussi par le shader.
  _paletteTo(to) {
    cancelAnimationFrame(this._palR);
    const from = this._pal;
    if (!from || REDUCED || from.every((v, i) => v === to[i])) { this._pal = to; this._paintCols(to); return; }
    const t0 = performance.now(), arc = (a, b) => ((b - a + 540) % 360) - 180;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / PAL_MS), e = k * (2 - k);
      this._pal = k >= 1 ? to : [(from[0] + arc(from[0], to[0]) * e + 360) % 360, (from[1] + arc(from[1], to[1]) * e + 360) % 360, from[2] + (to[2] - from[2]) * e];
      this._paintCols(this._pal);
      if (k < 1) this._palR = requestAnimationFrame(step);
    };
    this._palR = requestAnimationFrame(step);
  }

  _paintCols([h, h2, v]) {
    const st = this._ar.style, [A, A2] = accCols(h, h2, v);
    st.setProperty("--h", h);
    st.setProperty("--h2", h2);
    st.setProperty("--acc", rgbs(A));
    st.setProperty("--acc-soft", rgbs(A, 0.22));
    st.setProperty("--acc-2", rgbs(A2));
    st.setProperty("--vs", 90 + 10 * v + "%");
    st.setProperty("--vl", -12 * v + "%");
    this.$(".curve .s0").setAttribute("stop-color", rgbs(A2));
    this.$(".curve .s1").setAttribute("stop-color", rgbs(A));
  }

  _flash(el, txt) {
    if (txt) el.textContent = txt;
    el.classList.add("show");
    clearTimeout(this._timers.get(el));
    this._timers.set(el, setTimeout(() => el.classList.remove("show"), 1600));
  }

  _toast(t) {
    this._flash(this.$(".toast"), t);
  }

  /* ── interactions ── */
  _onClick(e) {
    // Toucher qui vient de rallumer l'écran : sans ça, réveiller sur POWER couperait la musique.
    if (this._wokeAt) { const w = performance.now() - this._wokeAt < 1000; this._wokeAt = 0; if (w) return; }
    const tile = e.target.closest(".tile"), key = e.target.closest(".key"), tb = e.target.closest(".tb"), bar = e.target.closest(".bar");
    if (e.target.closest(".np .cover")) { this._visuOpen(); return; }
    const pre = e.target.closest("[data-p]"), act = e.target.closest("[data-a]"), spi = e.target.closest("[data-sp]"), rdi = e.target.closest("[data-rd]");
    if (pre) this._eqSet(PRESETS[+pre.dataset.p][1].slice(), PRESETS[+pre.dataset.p][0]);
    else if (act) {
      const a = act.dataset.a;
      if (a === "back") this._page("home");
      else if (a === "spup") this.S.page === "lists" ? this._plUp() : this.S.page === "radio" ? this._rdUp() : this._spUp();
      else if (a === "spall") this.S.page === "lists" ? this._plPlayView(-1) : this._spPlay(this._spNode);
      else if (a.startsWith("pl")) this._plAct(a, act);
      else if (a.startsWith("rd")) this._rdAct(a, act);
      else if (a.startsWith("out")) this._outAct(a, act.dataset.o ?? "");
      else if (a.startsWith("set")) this._setAct(a, act.dataset.o ?? "");
      else if (a === "disc") this._spPlayDisc();
      else if (a === "bypass") { this.S.eq.bypass = !this.S.eq.bypass; this._eqApply(); this._eqPaint(); this._eqSave(); }
    } else if (rdi) this._rdPick(+rdi.dataset.rd);
    else if (spi) this.S.page === "lists" ? this._plPick(+spi.dataset.sp) : this._spPick(+spi.dataset.sp);
    else if (tile) {
      if (this._lpFired) { this._lpFired = false; return; }
      const t = TILES.find((x) => x.id === tile.dataset.id);
      if (t.src) { this._selectSource(t.id); if (t.id === "spotify" || t.id === "radio") this._page(t.id); }
      else if (t.id === "eq") this._page("eq");
      else if (t.id === "lists") this._page("lists");
      else if (t.id === "out") this._page("out");
      else if (t.id === "set") this._page("set");
      else this._toast(tx("« ") + tx(t.t) + tx(" » : version suivante"));
    } else if (key) {
      const k = key.dataset.k;
      if (k === "power") this._power();
      else if (k === "volup") this._setVol(this.S.vol + 4);
      else if (k === "voldn") this._setVol(this.S.vol - 4);
      else if (k === "back" && this.S.page === "spotify" && this._spNav?.length) this._spUp();
      else if (k === "back" && this.S.page === "lists" && (this._plName || this._plPend || this._plView)) this._plUp();
      else if (k === "back" && this.S.page === "radio" && this._rdMode === "browse" && !this._rdQ && this._rdNav?.length) this._rdUp();
      else if (this.S.page !== "home") this._page("home");
      else if (this._cvz) this._coverZoom(false);
      else this._toast(k === "home" ? tx("Accueil") : tx("Retour"));
    } else if (tb) {
      const t = tb.dataset.t;
      if (t === "play") this._playPause();
      else if (t === "prev") this._step(-1);
      else if (t === "next") this._step(1);
      else if (t === "shuffle") this._toggleShuffle();
      else if (t === "repeat") this._toggleRepeat();
      else if (t === "stop") this._stop();
    } else if (bar) {
      const r = bar.getBoundingClientRect();
      this._seek(clamp((e.clientX - r.left) / r.width, 0, 1));
    }
  }

  _bindKnob() {
    const knob = this.$(".knob");
    let drag = null;
    const ang = (e) => {
      const r = knob.getBoundingClientRect();
      return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
    };
    knob.addEventListener("pointerdown", (e) => { drag = { a: ang(e), v: this.S.vol }; knob.setPointerCapture(e.pointerId); knob.classList.add("grab"); });
    knob.addEventListener("pointermove", (e) => {
      if (!drag) return;
      let d = ang(e) - drag.a;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      drag.v += (d * 100) / (1.5 * Math.PI);
      drag.a = ang(e);
      this._setVol(drag.v);
    });
    const end = () => { drag = null; knob.classList.remove("grab"); };
    knob.addEventListener("pointerup", end);
    knob.addEventListener("pointercancel", end);
    knob.addEventListener("wheel", (e) => { e.preventDefault(); this._setVol(this.S.vol + (e.deltaY < 0 ? 2 : -2)); }, { passive: false });
    knob.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); this._setVol(this.S.vol + 2); }
      if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); this._setVol(this.S.vol - 2); }
    });
  }

  _setVol(v, user = true) {
    const S = this.S;
    S.vol = clamp(Math.round(v), 0, 100);
    this._arc.style.strokeDashoffset = this._ARC * (1 - S.vol / 100);
    // Le repère du capuchon suit l'anneau : -135° à 0 %, +135° à 100 % (anneau de 270° qui part en bas à gauche).
    this.$(".knob .cap").style.rotate = (-135 + 2.7 * S.vol) + "deg";
    this.$(".voln").textContent = S.vol;
    this.$(".knob").setAttribute("aria-valuenow", S.vol);
    if (!user) return;
    this._playSave();
    this._flash(this.$(".volpop"), "Volume " + S.vol);
    if (S.src === "spotify") {
      // volume_set à chaque cran de molette saturerait l'API Spotify : un appel 300 ms après le dernier geste.
      clearTimeout(this._volT);
      this._volLock = Date.now() + 2500;
      this._volT = setTimeout(() => this._call("volume_set", { volume_level: S.vol / 100 }), 300);
    } else if (this._rmE()) {
      clearTimeout(this._volT);
      this._volLock = Date.now() + 2500;
      this._volT = setTimeout(() => this._rmCall("volume_set", { volume_level: S.vol / 100 }, true), 300);
    } else for (const a of [this._auWA, this._auWA2, this._auDirect]) if (a) a.volume = S.vol / 100;
  }

  _power() {
    const S = this.S;
    S.on = !S.on;
    this._scr.classList.toggle("off", !S.on);
    if (!S.on) {
      this._slCancel();
      if (S.src === "spotify") { if (this._spState()?.state === "playing") this._call("media_pause"); }
      else if (this._rmPlaying()) this._rmHalt();
      else if (this._rdLive()) this._rdStop();
      else this._audio?.pause();
    }
  }

  /* ── sources ── */
  _selectSource(id) {
    const S = this.S;
    if (!S.on) this._power();
    if (S.src !== id && S.src !== "spotify") {
      if (this._rdLive()) this._rdStop(); else this._audio?.pause();
      if (this._rmPlaying()) this._rmHalt();
    }
    S.src = id;
    this._playSave();
    this._showSource();
    if (id === "spotify") {
      if (!this._cfg.entity) this._toast(tx("Lecteur Spotify non réglé (éditeur de la carte)"));
      this._syncSpotify(true);
    } else if (id === "radio") this._rdFavLoad(); // la station se choisit dans la page, rien ne part seul
    else this._loadLib(id, true);
  }

  _showSource() {
    this._slMove();
    const S = this.S;
    for (const el of this._root.querySelectorAll(".tile")) el.classList.toggle("active", el.dataset.id === S.src);
    const t = TILES.find((x) => x.id === S.src);
    this.$(".srcn").textContent = tx(t.t) + " · " + this._tileSub(S.src);
    this.$(".kicker").textContent = (this._playing() ? tx("En lecture · ") : tx("Source · ")) + tx(t.t);
    this.$(".outn").textContent = this._outName();
    for (const tile of TILES) {
      const el = this._root.querySelector('.tile[data-id="' + tile.id + '"] small');
      if (el) el.textContent = this._tileSub(tile.id);
    }
    this.$('.tb[data-t="shuffle"]').classList.toggle("on", S.src === "spotify" ? !!this._spState()?.attributes?.shuffle : S.shuffle);
    const rep = S.src === "spotify" ? this._spState()?.attributes?.repeat ?? "off" : S.repeat === "one" ? "one" : S.repeat ? "all" : "off";
    const rb = this.$('.tb[data-t="repeat"]');
    rb.classList.toggle("on", rep !== "off");
    if (rb.dataset.m !== rep) { // trois états : coupé, tout, un seul titre (icône avec le 1)
      rb.dataset.m = rep;
      rb.querySelector("span").innerHTML = svg(rep === "one" ? "repeat1" : "repeat");
      rb.setAttribute("aria-label", tx(rep === "one" ? "Répéter le titre" : rep === "all" ? "Répéter tout" : "Répéter"));
    }
    if (S.src !== "spotify") this._showTrack();
  }

  _tileSub(id) {
    const S = this.S;
    if (id === "mp3" || id === "dlna") {
      const lib = S.libs[id];
      if (S.loading === id) return tx("Lecture du dossier…");
      if (lib) return lib.title + " · " + lib.tracks.length + (lib.truncated ? "+" : "") + tx(" titres");
      const f = id === "mp3" ? this._cfg.media_folder : this._cfg.dlna_folder;
      return f ? f.replace(/^media-source:\/\//, "").split("/").filter(Boolean).pop() || tx("Dossier") : tx("Non réglé");
    }
    if (id === "spotify") {
      const st = this._spState();
      return st ? st.attributes?.friendly_name || this._cfg.entity : this._cfg.entity ? tx("Entité introuvable") : tx("Non réglé");
    }
    if (id === "eq") { const E = this.S.eq; return E.bypass ? tx("Coupé") : tx(E.preset || "Personnalisé"); }
    if (id === "out") return this._outName();
    if (id === "lists") return this._pl?.lists ? this._pl.lists.length + tx(" listes") : tx("Listes et file");
    if (id === "set") return tx("Thème ") + cap(this._cfg.theme) + (Object.keys(this._setLoad()).length ? tx(" · réglé ici") : "");
    if (id === "radio") {
      if (this._rdOwn() && S.queue[S.idx]) return S.queue[S.idx].title;
      const n = this._rdFavs().length;
      return n + " " + tx(n > 1 ? "favoris" : "favori");
    }
    return tx("Bientôt");
  }

  // Parcours en largeur : une bibliothèque rangée Artiste/Album n'a aucun titre à sa racine.
  async _loadLib(id, autoplay) {
    const S = this.S;
    const folder = id === "mp3" ? this._cfg.media_folder : this._cfg.dlna_folder;
    if (!folder) { this._toast(tx("Dossier non réglé (éditeur de la carte)")); return; }
    if (!S.libs[id]) {
      if (S.loading) return;
      S.loading = id;
      this._showSource();
      try {
        const fromIdx = await this._libFromIndex(folder);
        if (fromIdx) S.libs[id] = fromIdx;
        else await this._browseLib(id, folder);
      } catch (e) {
        // Sans l'intégration dlna_dms, HA répond « Unknown media source » : absence normale, pas une panne.
        if (/unknown media source/i.test(e?.message || "")) this._toast(id === "dlna" ? tx("Aucun serveur DLNA (intégration DLNA Digital Media Server absente)") : tx("Dossier illisible : ") + e.message);
        else {
          console.warn(TAG + ": parcours de " + folder, e);
          this._toast(tx("Dossier illisible : ") + (e.message || e));
        }
      } finally {
        S.loading = "";
      }
    }
    const lib = S.libs[id];
    if (S.src !== id) return;
    this._showSource();
    if (!lib) return;
    if (!lib.tracks.length) { this._toast(tx("Aucun titre audio dans ce dossier")); return; }
    if (S.queueOf !== id) { S.queue = lib.tracks; S.queueOf = id; S.idx = S.shuffle ? Math.floor(Math.random() * S.queue.length) : 0; }
    if (autoplay) this._playIdx(S.idx);
    else this._showTrack();
  }

  // Repli sans index : le navigateur ne voit qu'un dossier par requête, d'où les plafonds.
  async _browseLib(id, folder) {
        const S = this.S;
        const { browseFolder } = await mediaSource();
        const tracks = [], todo = [folder];
        let title = "", visited = 0, truncated = false;
        while (todo.length && visited < 80 && tracks.length < 1000) {
          const r = await browseFolder(this._hass, todo.shift());
          if (!visited) title = r.title || tx("Dossier");
          visited++;
          for (const it of r.items) tracks.push({ id: it.media_content_id, title: it.title, thumb: it.thumbnail || "" });
          truncated ||= r.truncated;
          todo.push(...r.folders.map((f) => f.media_content_id));
        }
        S.libs[id] = { title, tracks: tracks.slice(0, 1000), truncated: truncated || todo.length > 0 || tracks.length > 1000 };
  }

  /* ── index de la bibliothèque (construit par pyscript.neon_media_index, reçu par pyscript.neon_media_library) ── */
  _index(force) {
    if (force) this._idxP = null;
    if (!this._hass?.services?.pyscript?.neon_media_library) return Promise.resolve(null);
    if (this._idxP) return this._idxP;
    const p = this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_library", service_data: {}, return_response: true })
      .then((r) => r?.response)
      .then((j) => (j && j.v === 1 && typeof j.root === "string" && Array.isArray(j.dirs) && Array.isArray(j.t) ? j : null))
      .catch(() => null)
      .then((j) => { if (!j && this._idxP === p) this._idxP = null; return j; }); // un échec n'est pas gardé
    return (this._idxP = p);
  }

  // null si l'index manque ou ne couvre pas ce dossier : l'appelant retombe sur le parcours.
  async _libFromIndex(folder) {
    const j = await this._index();
    if (!j) return null;
    const root = j.root.replace(/\/+$/, ""), f = folder.replace(/\/+$/, "");
    let rel;
    if (f === root || root.startsWith(f + "/")) rel = "";
    else if (f.startsWith(root + "/")) rel = f.slice(root.length + 1);
    else return null;
    const keep = j.dirs.map((d) => !rel || d === rel || d.startsWith(rel + "/"));
    const tracks = [], img = j.img && typeof j.img === "object" ? j.img : {};
    for (const [di, name] of j.t) {
      if (!keep[di] || typeof name !== "string") continue;
      const d = j.dirs[di], base = root + "/" + (d ? d + "/" : "");
      tracks.push({ id: base + name, title: name.replace(AUDIO_RE, ""), thumb: "", cover: img[di] ? base + img[di] : "" });
    }
    if (!tracks.length) return null;
    return { title: rel ? rel.split("/").pop() : tx("Bibliothèque"), tracks, truncated: false, indexed: j.generated || "" };
  }

  // Appui long sur la tuile MP3 : régénère l'index côté HA (≈45 s pour 30 000 titres) puis le relit.
  async _refreshLib() {
    const S = this.S;
    if (S.loading) return;
    S.loading = "mp3";
    this._showSource();
    const svc = !!this._hass?.services?.pyscript?.neon_media_index;
    this._toast(svc ? tx("Mise à jour de la bibliothèque…") : tx("Service pyscript.neon_media_index absent : relecture seule"));
    try {
      if (svc) await this._hass.callService("pyscript", "neon_media_index", {});
    } catch (e) {
      this._toast(tx("Mise à jour refusée : ") + (e.message || e));
    }
    await this._index(true);
    const old = S.libs.mp3;
    delete S.libs.mp3;
    S.loading = "";
    const folder = this._cfg.media_folder;
    try {
      const lib = folder && (await this._libFromIndex(folder));
      if (lib) S.libs.mp3 = lib;
      else if (old) S.libs.mp3 = old;
    } catch (e) {
      if (old) S.libs.mp3 = old;
    }
    const lib = S.libs.mp3;
    if (lib && S.queueOf === "mp3" && lib !== old) {
      const cur = S.queue[S.idx]?.id;
      S.queue = lib.tracks;
      S.idx = Math.max(0, lib.tracks.findIndex((t) => t.id === cur));
    }
    this._showSource();
    this._toast(lib ? tx("Bibliothèque : ") + lib.tracks.length.toLocaleString(LOC()) + tx(" titres") : tx("Index introuvable"));
  }

  _bindLongPress() {
    const nav = this.$(".tiles");
    let t = 0;
    const stop = () => clearTimeout(t);
    nav.addEventListener("pointerdown", (e) => {
      if (!e.target.closest('.tile[data-id="mp3"]')) return;
      this._lpFired = false;
      t = setTimeout(() => { this._lpFired = true; this._refreshLib(); }, LONG_MS);
    });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) nav.addEventListener(ev, stop);
    nav.addEventListener("contextmenu", (e) => { if (e.target.closest(".tile")) e.preventDefault(); });
  }

  /* ── tuiles repliées après tiles_hide s sans geste sur l'accueil ── */
  _idleArm() {
    clearTimeout(this._idleT);
    const d = this._cfg?.tiles_hide;
    if (!this._built || !d || this.S.page !== "home") { this._setIdle(false); return; }
    this._idleT = setTimeout(() => this._setIdle(true), d * 1000);
  }

  // Repliées, les tuiles ne reviennent au survol que si la souris s'attarde WAKE_DWELL ms sur leur emplacement
  // (mince bande au bord droit de l'écran) ; la molette règle le volume et ne les rouvre pas. Clic, toucher, clavier : partout sauf sur NO_WAKE.
  _wake(e) {
    // Écran en veille : un survol à la souris ou un geste le rallume ; le clic qui suit un toucher est avalé (_onClick).
    if (this._sleep) {
      // Titres affichés : seuls un clic, un toucher ou une touche rallument, et le titre lui-même ouvre l'article.
      if (e && (this._scr.classList.contains("hasnews") || this._newsHold())) {
        const on = e.target?.closest?.(".ntx[href]");
        if (on && e.type === "pointermove" && e.pointerType !== "touch") this._nwHover = Date.now();
        if ((on && e.type === "pointerdown") || e.type === "pointermove" || e.type === "wheel") return;
      }
      if (e && (e.type === "pointerdown" || e.type === "keydown" || e.type === "wheel" || (e.type === "pointermove" && e.pointerType !== "touch"))) {
        if (e.type === "pointerdown") this._wokeAt = performance.now();
        TOUCHED = true;
        this._setSleep(false);
      }
      return;
    }
    if (e?.type === "pointerdown" || e?.type === "keydown" || e?.type === "wheel") TOUCHED = true; // carte déjà allumée (lecture au chargement, flux en panne)
    if (e?.type !== "pointerleave") this._lastAct = performance.now();
    if (this._idle && e && (e.type === "wheel" || e.type === "pointerleave")) { this._dwellStop(); return; }
    if (this._idle && e && e.type === "pointermove" && e.pointerType !== "touch") {
      const r = this.$(".ui").getBoundingClientRect();
      const inZone = e.clientX >= r.right - r.width * WAKE_ZONE && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inZone || e.target?.closest?.(NO_WAKE)) this._dwellStop();
      else this._dwellT ||= setTimeout(() => { this._dwellT = null; this._setIdle(false); this._idleArm(); }, WAKE_DWELL);
      return;
    }
    if (this._idle && e?.target?.closest?.(NO_WAKE)) return;
    if (this._idle) this._setIdle(false);
    this._idleArm();
  }

  // Retour des tuiles : elles arrivent l'une après l'autre (animation CSS .tiles.in, retirée une fois jouée).
  _tilesIn() {
    if (REDUCED) return;
    const nav = this.$(".tiles");
    nav.classList.remove("in");
    void nav.offsetWidth;
    nav.classList.add("in");
    clearTimeout(this._tinT);
    this._tinT = setTimeout(() => nav.classList.remove("in"), 1400);
  }

  _dwellStop() {
    clearTimeout(this._dwellT);
    this._dwellT = null;
  }

  /* ── veille : sleep_after min sans lecture ni geste → veilleuse horloge, rendu WebGL coupé, boucle à 1 image/s ── */
  _setSleep(on) {
    if (!this._built || !!this._sleep === on) return;
    this._sleep = on;
    this._scr.classList.toggle("sleep", on);
    if (on) {
      this._visuClose(); // sa boucle tourne à part, à pleine cadence
      clearTimeout(this._idleT);
      this._dwellStop();
      this.$(".nite").textContent = this._clock || "";
    } else {
      this._lastAct = performance.now();
      this._idleArm();
      this._loop();
    }
  }

  /* ── veille : titres d'un flux RSS lu par pyscript.neon_media_news, l'heure tant qu'il n'y en a pas ── */
  // Appelé une fois par seconde par la boucle de veille. Date.now() et non performance.now(), qui peut se figer quand la tablette dort.
  _newsTick() {
    const d = Date.now(), url = this._cfg.news_url;
    if (this._nw?.url !== url) {
      const first = !this._nw && !this._nwEdit; // au chargement, l'adresse est complète : pas d'attente
      this._newsNew(url);
      if (!first) this._nw.ask = d + NEWS_WAIT;
    }
    const n = this._nw;
    if (!url || document.hidden || !this._visible) return;
    if (d >= n.ask && this._newsSvc()) this._newsAsk(n);
    if (n.items.length && d - n.at > NEWS_STALE) { n.items = []; n.next = 0; n.i = -1; n.k++; this._newsOff(); }
    if (!n.items.length || d < n.next || d - (this._nwHover || 0) < NEWS_HOLD) return;
    const every = this._cfg.news_every * 1000;
    n.next = d + every + 10000; // photo qui n'arrive jamais : on passe au suivant
    n.i = (n.i + 1) % n.items.length;
    const it = n.items[n.i], k = ++n.k;
    const show = (im) => {
      if (this._nw !== n || n.k !== k) return;
      n.next = Date.now() + every;
      this._newsShow(it, String(it.source || n.src), im); // flux mélangés : chaque article porte son site
    };
    const load = (l) => {
      const u = l.shift();
      if (!u) { show(null); return; }
      const im = new Image();
      im.alt = "";
      im.referrerPolicy = "no-referrer";
      im.onload = () => show(im);
      im.onerror = () => load(l);
      im.src = u;
    };
    load([...new Set([it.image, it.thumb])].filter((u) => /^https?:\/\//i.test(u || "")));
  }

  // Vrai tant que les titres priment sur une lecture lancée ailleurs : aucun geste depuis le chargement, et un flux utilisable.
  _newsHold() {
    if (TOUCHED || !this._cfg.news_url || (this._hass && !this._newsSvc())) return false;
    if (this.S.src !== "spotify" && !this._rmE() && this._playing()) return false; // son de ce navigateur : il a fallu un geste
    const n = this._nw;
    if (n?.url !== this._cfg.news_url || n.items.length) return true;
    return !n.err && !(n.busy && Date.now() - (n.ask - NEWS_TTL) > NEWS_LATE); // ask = début de la demande + NEWS_TTL
  }

  _newsSvc() {
    return !!this._hass?.services?.pyscript?.neon_media_news;
  }

  _newsNew(url) {
    this._nw = { url, ask: 0, at: 0, next: 0, i: -1, k: 0, items: [], src: "", err: "", busy: false };
    this._newsOff();
  }

  _newsAsk(n) {
    n.ask = Date.now() + NEWS_TTL;
    n.busy = true;
    return this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_news", service_data: { url: n.url }, return_response: true })
      .then((r) => {
        const x = r?.response, l = (Array.isArray(x?.items) ? x.items : []).filter((a) => a && typeof a.title === "string" && a.title);
        if (!l.length) throw new Error(x?.error || "flux vide");
        if (l[0].title !== n.items[0]?.title) n.i = -1; // du neuf : on repart du plus récent
        n.items = l; n.src = String(x.source || ""); n.at = Date.now(); n.err = "";
      })
      .catch((e) => { n.ask = Date.now() + NEWS_RETRY; n.err = String(e?.message || "flux vide"); })
      .then(() => { n.busy = false; });
  }

  // Champ « Titres (flux RSS) » de la page Réglages : l'adresse est gardée puis essayée tout de suite, le résultat s'affiche sous le nom.
  _newsSet(v) {
    v = v.split(/\s+/).filter(Boolean).map((u) => (/^[a-z]+:\/\//i.test(u) ? u : "https://" + u)).join(" "); // plusieurs adresses = flux mélangés
    const i = this.$(".spg .nwu");
    if (i) i.value = v;
    if (this._nw?.url === v && this._nw.busy && this._cfg.news_url === v) return; // Entrée puis OK, ou sortie du champ puis OK : un seul essai
    const raw = this._cfgRaw?.news_url, card = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
    this._setPut("news_url", v === card ? undefined : v);
    this._newsNew(v);
    if (v && this._newsSvc()) this._newsAsk(this._nw).then(() => this._newsRow());
    this._newsRow();
  }

  _newsInfo() {
    const url = this._cfg.news_url, n = this._nw?.url === url ? this._nw : null;
    if (!url) return tx("l'heure seule");
    if (!this._newsSvc()) return tx("script neon_media_news absent de Home Assistant");
    if (n?.busy) return tx("lecture du flux…");
    if (n?.err) return tx("flux illisible : ") + tx(n.err).slice(0, 90);
    if (n?.items.length) return (n.src ? n.src + " · " : "") + n.items.length + tx(n.items.length > 1 ? " actus" : " actu");
    try { return url.split(" ").map((u) => new URL(u).hostname).join(", "); } catch (e) { return tx("adresse invalide"); }
  }

  // Mise à jour sur place : redessiner la page ferait perdre la saisie en cours, ou le clic qui a fait quitter le champ.
  _newsRow() {
    const i = this.S.page === "set" && this.$(".spg .nwu");
    if (!i) return;
    const r = i.closest(".setr"), ov = this._setLoad(), all = this.$('.spg [data-a="setall"]');
    r.classList.toggle("mod", "news_url" in ov);
    r.querySelector(".rst").hidden = !("news_url" in ov);
    r.querySelector(".nm small").textContent = this._newsInfo();
    all.disabled = !Object.keys(ov).length;
    all.querySelector("small").textContent = this._setCount(ov);
  }

  // Deux calques en alternance : le nouveau se remplit caché puis les deux se fondent.
  _newsShow(it, src, im) {
    const [a, b] = this._root.querySelectorAll(".news .lay"), to = a.classList.contains("on") ? b : a;
    to.querySelector("img")?.remove();
    if (im) to.prepend(im);
    const l = to.querySelector(".ntx");
    if (/^https?:\/\//i.test(it.link || "")) l.href = it.link;
    else l.removeAttribute("href");
    to.querySelector("h4").textContent = it.title;
    to.querySelector("p").textContent = [src, newsAge(it.date)].filter(Boolean).join(" · ");
    (to === a ? b : a).classList.remove("on");
    to.classList.add("on");
    this._scr.classList.add("hasnews");
  }

  _newsOff() {
    this._scr.classList.remove("hasnews");
    for (const l of this._root.querySelectorAll(".news .lay")) l.classList.remove("on");
  }

  _setIdle(on) {
    this._dwellStop();
    if (!this._built || this._idle === on) return;
    this._idle = on;
    this.$(".ui").classList.toggle("idle", on);
    if (!on) this._tilesIn();
  }

  /* ── touches multimédia du clavier et lecteur du système (Media Session) ── */
  // Le navigateur n'envoie ces touches qu'à la page qui joue : seul le son du navigateur est concerné,
  // pas Spotify (le son sort ailleurs). Les gestionnaires sont globaux : la carte qui joue les reprend.
  _msOwn(release) {
    const ms = navigator.mediaSession;
    if (!ms) return;
    if (release && MS_OWNER && MS_OWNER !== this) return;
    MS_OWNER = release ? null : this;
    const h = release ? {} : {
      play: () => { if (!this._playing()) this._playPause(); },
      pause: () => { if (this._playing()) this._playPause(); },
      stop: () => { if (this._playing()) this._playPause(); },
      previoustrack: () => this._step(-1),
      nexttrack: () => this._step(1),
      // Un direct n'a pas de position : sans gestionnaire, le système retire la barre de son lecteur.
      seekto: this._rdLive() ? null : (d) => { if (this._audio && Number.isFinite(d.seekTime)) this._audio.currentTime = d.seekTime; },
    };
    for (const k of ["play", "pause", "stop", "previoustrack", "nexttrack", "seekto"]) {
      try { ms.setActionHandler(k, h[k] || null); } catch (e) { /* action inconnue de ce navigateur */ }
    }
    if (release) ms.metadata = null;
    ms.playbackState = release ? "none" : "playing";
  }

  _msMeta(title, artist, album, art) {
    const ms = navigator.mediaSession;
    if (!ms || typeof MediaMetadata !== "function" || this.S.src === "spotify") return;
    try { ms.metadata = new MediaMetadata({ title, artist, album, artwork: art ? [{ src: art }] : [] }); } catch (e) { /* idem */ }
  }

  /* ── réglages de lecture gardés d'un chargement à l'autre ── */
  _playLoad() {
    try {
      const v = JSON.parse(localStorage.getItem(TAG + ".play") || "null");
      if (!v || typeof v !== "object") return {};
      const o = {};
      if (TILES.some((t) => t.src && t.id === v.src)) o.src = v.src;
      if (Number.isFinite(v.vol)) o.vol = clamp(Math.round(v.vol), 0, 100);
      if (typeof v.shuffle === "boolean") o.shuffle = v.shuffle;
      if (typeof v.repeat === "boolean" || v.repeat === "one") o.repeat = v.repeat;
      if (typeof v.out === "string" && (!v.out || v.out.startsWith("media_player."))) o.out = v.out;
      return o;
    } catch (e) {
      return {};
    }
  }

  _playSave() {
    clearTimeout(this._playT);
    const S = this.S;
    this._playT = setTimeout(() => {
      try { localStorage.setItem(TAG + ".play", JSON.stringify({ src: S.src, vol: S.vol, shuffle: S.shuffle, repeat: S.repeat, out: S.out || "" })); } catch (e) { /* stockage bloqué */ }
    }, 400);
  }

  /* ── titre : défile s'il déborde ── */
  _setTitle(t) {
    const el = this.$(".title");
    if (el.dataset.t === t) return;
    el.dataset.t = t;
    el.innerHTML = '<span class="mqi">' + esc(t) + "</span>";
    this._mq();
  }

  _mq() {
    const el = this.$?.(".title"), inner = el?.firstElementChild;
    if (!inner) return;
    const over = inner.offsetWidth - el.clientWidth;
    const on = over > 2 && el.clientWidth > 0 && !REDUCED;
    el.classList.toggle("mq", on);
    if (!on) return;
    el.style.setProperty("--mq", -over + "px");
    // ≈40 px/s, plus les pauses aux deux bouts (15 % de chaque passe).
    el.style.setProperty("--mqd", (2 + over / 40).toFixed(1) + "s");
  }

  /* ── lecteur du navigateur ── */
  _ensureAudio() {
    if (this._audio) return;
    // Deux éléments reliés à Web Audio (même origine : égaliseur, vrai spectre, fondu de l'un à l'autre),
    // un direct pour les URL étrangères sans CORS (serveur DLNA), que Web Audio rendrait muettes.
    const mk = (cors) => {
      const a = new Audio();
      if (cors) a.crossOrigin = "anonymous";
      a.preload = "auto";
      a.addEventListener("ended", () => { if (a === this._audio) this._onEnded(); });
      a.addEventListener("timeupdate", () => { this._xfCheck(a); if (a === this._audio) this._slTick(); });
      a.addEventListener("error", () => this._onError(a));
      a.addEventListener("playing", () => {
        this.S.fails = 0;
        if (a === this._audio) { this._rdAt = Date.now(); this._rdEver = true; clearTimeout(this._rdWD); clearTimeout(this._rdRT); }
        this._msOwn();
        this._showSource();
        this._presign();
      });
      // Flux figé sans erreur ni fin (serveur muet, réseau perdu sans coupure) : relancé après 15 s d'attente.
      a.addEventListener("waiting", () => {
        if (a !== this._audio || !this._rdLive()) return;
        clearTimeout(this._rdWD);
        this._rdWD = setTimeout(() => { if (a === this._audio && this._rdLive() && !a.paused && a.readyState < 3) this._rdRetry(); }, 15000);
      });
      a.addEventListener("pause", () => { if (a === this._audio && navigator.mediaSession) navigator.mediaSession.playbackState = "paused"; this._showSource(); });
      return a;
    };
    this._auWA = mk(true);
    this._auWA2 = mk(true);
    this._auDirect = mk(false);
    this._audio = this._auWA;
    if (this._sinkId()) this._applySink();
  }

  _ensureGraph() {
    if (this._actx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    // éléments → gain de fondu (un par élément) → préampli → 10 filtres → analyser → sortie
    const ac = (this._actx = new AC());
    this._pre = ac.createGain();
    this._filt = FREQ.map((f, i) => {
      const b = ac.createBiquadFilter();
      b.type = i === 0 ? "lowshelf" : i === 9 ? "highshelf" : "peaking";
      b.frequency.value = f;
      b.Q.value = this._cfg.eq_q;
      b.gain.value = 0;
      return b;
    });
    this._an = ac.createAnalyser();
    this._an.fftSize = 2048;
    this._an.smoothingTimeConstant = 0.55;
    this._pre.connect(this._filt[0]);
    for (let i = 0; i < 9; i++) this._filt[i].connect(this._filt[i + 1]);
    this._filt[9].connect(this._an);
    // Gain maître de la minuterie, après l'analyser : le spectre ne s'éteint pas avec le son.
    this._mg = ac.createGain();
    this._an.connect(this._mg);
    this._mg.connect(ac.destination);
    this._rg = [ac.createGain(), ac.createGain()]; // volume égal, un par élément
    this._xg = [this._auWA, this._auWA2].map((a, i) => {
      const g = ac.createGain();
      ac.createMediaElementSource(a).connect(this._rg[i]);
      this._rg[i].connect(g);
      g.connect(this._pre);
      return g;
    });
    this._eqApply(true);
    if (this._sinkId()) this._applySink();
    this._fft = new Uint8Array(this._an.frequencyBinCount);
    const sr = ac.sampleRate, N = this._an.fftSize;
    // Bandes logarithmiques, au moins un bin chacune.
    const bins = (fa) => Array.from({ length: NB }, (_, i) => {
      const k0 = Math.max(1, Math.floor((fa(i / NB) * N) / sr));
      return [k0, Math.max(k0 + 1, Math.min(N / 2, Math.ceil((fa((i + 1) / NB) * N) / sr)))];
    });
    this._bands = bins((x) => 40 * Math.pow(400, x)); // accueil : 40 Hz → 16 kHz
    this._bandsEq = bins(fOf); // page égaliseur : même axe que la courbe
  }

  _wa(a) {
    return !!a && (a === this._auWA || a === this._auWA2);
  }

  // Coupe un fondu en cours : seul `keep` continue, à plein gain.
  _xfStop(keep) {
    this._xf = null;
    for (const a of [this._auWA, this._auWA2, this._auDirect]) if (a && a !== keep && !a.paused) a.pause();
    if (!this._xg) return;
    const t = this._actx.currentTime;
    [this._auWA, this._auWA2].forEach((a, i) => {
      const p = this._xg[i].gain;
      p.cancelScheduledValues(t);
      p.setValueAtTime(a === keep ? 1 : 0, t);
    });
  }

  // Fondu court (précédent/suivant) : `to` muet jusqu'à ce que sa lecture parte, `from` garde son gain d'ici là.
  _xfQuick(from, to) {
    this._xf = null;
    if (this._auDirect && !this._auDirect.paused) this._auDirect.pause();
    const t = this._actx.currentTime, g = this._xg[to === this._auWA ? 0 : 1].gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0, t);
  }

  _xfRamp(from, to) {
    const t = this._actx.currentTime, d = Math.min(XQ, this._cfg.crossfade);
    [[to, 1], [from, 0]].forEach(([a, v]) => {
      const g = this._xg[a === this._auWA ? 0 : 1].gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(v, t + d);
    });
    clearTimeout(this._xqT);
    this._xqT = setTimeout(() => { if (from !== this._audio && !from.paused) from.pause(); }, d * 1000 + 80);
  }

  _xfCheck(a) {
    const S = this.S, xf = this._cfg.crossfade;
    if (!xf || this._xf || a !== this._audio || !this._wa(a) || a.paused || S.src === "spotify" || S.queue.length < 2 || this._rdLive()) return;
    const dur = a.duration;
    if (!Number.isFinite(dur) || dur < xf * 3 || dur - a.currentTime > xf) return;
    const i = this._nextIdx(1, true);
    if (i < 0 || S.queue[i].live) return;
    this._xf = { from: a }; // reste posé si le fondu échoue : « ended » enchaîne alors sans fondu
    this._crossTo(a, i).catch((e) => console.warn(TAG + ": fondu", e));
  }

  async _crossTo(from, i) {
    const S = this.S, n = S.queue.length;
    i = ((i % n) + n) % n;
    const tr = S.queue[i];
    const url = await this._resolve(tr.id);
    if (S.queue[i] !== tr) i = S.queue.indexOf(tr);
    if (i < 0) return;
    if (this._xf?.from !== from || from !== this._audio || new URL(url, location.href).origin !== location.origin) return;
    const k = from === this._auWA ? 0 : 1, to = k ? this._auWA : this._auWA2;
    const gIn = this._xg[1 - k].gain, gOut = this._xg[k].gain;
    gIn.cancelScheduledValues(this._actx.currentTime);
    gIn.setValueAtTime(0, this._actx.currentTime);
    this._lvSet(to, tr);
    to.src = url;
    to.volume = S.vol / 100;
    await to.play();
    if (this._xf?.from !== from) { to.pause(); return; }
    const t = this._actx.currentTime, rem = Math.max(0.3, from.duration - from.currentTime);
    gIn.setValueAtTime(0, t);
    gIn.linearRampToValueAtTime(1, t + rem);
    gOut.cancelScheduledValues(t);
    gOut.setValueAtTime(1, t);
    gOut.linearRampToValueAtTime(0, t + rem);
    this._audio = to;
    S.idx = i;
    this._xf = null;
    this._showTrack();
    this._presign();
  }

  _nextIdx(d, auto) {
    const S = this.S;
    if (auto && S.repeat === "one" && S.queue.length) return S.idx; // fin de titre en « répéter le titre » ; les boutons suivant/précédent avancent toujours
    if (S.shuffle && S.queue.length > 1) {
      const j = d > 0 ? this._shufPeek() : -1;
      return j >= 0 ? j : (S.idx + 1 + Math.floor(Math.random() * (S.queue.length - 1))) % S.queue.length;
    }
    const i = S.idx + d;
    return auto && !S.shuffle && !S.repeat && i >= S.queue.length ? -1 : i;
  }

  // Aléatoire : tirage fait d'avance pour que les titres à venir soient signés ; le suivant est le premier de la liste.
  _shufPeek() {
    const S = this.S, L = this._shuf;
    if (!L || this._shufQ !== S.queue) return -1;
    while (L.length) {
      const j = L[0] === S.queue[S.idx] ? -1 : S.queue.indexOf(L[0]);
      if (j >= 0) return j;
      L.shift(); // titre en cours (déjà tiré) ou retiré de la file
    }
    return -1;
  }

  _shufFill(n) {
    const S = this.S, n0 = S.queue.length;
    if (this._shufQ !== S.queue) { this._shuf = []; this._shufQ = S.queue; }
    const L = this._shuf, cur = S.queue[S.idx];
    while (L.length && L[0] === cur) L.shift();
    const seen = new Set(L).add(cur);
    for (let k = 0; L.length < n && seen.size < n0 && k < n * 20; k++) {
      const t = S.queue[Math.floor(Math.random() * n0)];
      if (!seen.has(t)) { seen.add(t); L.push(t); }
    }
    return L;
  }

  _presign() {
    const S = this.S;
    this._lvAhead();
    if (!this._resolve || this._rmE() || S.src === "spotify" || S.queue.length < 2 || this._offline() || this._rdLive()) return;
    const next = S.shuffle ? this._shufFill(PRESIGN) : this._rmAhead(S.idx, PRESIGN).map((j) => S.queue[j]);
    for (const t of next) this._resolve(t.id).catch(() => {});
  }

  /* ── volume égal ── */
  _lvOn() {
    return !!this._cfg.level && !!this._hass?.services?.pyscript?.neon_media_gain;
  }

  _lvGain(tr) {
    if (!this._lvOn() || !tr || tr.live || !tr.id.startsWith(MS_LOCAL)) return 1;
    const m = this._lvC?.get(tr.id);
    const db = m && Number.isFinite(m[0]) && Number.isFinite(m[1]) ? clamp(Math.min(LV_TARGET - m[0], LV_PEAK - m[1]), LV_MIN, LV_MAX) : LV_GUESS;
    return Math.pow(10, db / 20);
  }

  // `ramp` (s) : valeur arrivée pendant la lecture, rejointe en douceur.
  _lvSet(a, tr, ramp = 0) {
    if (!this._rg || !this._wa(a)) return;
    const p = this._rg[a === this._auWA ? 0 : 1].gain, t = this._actx.currentTime, v = this._lvGain(tr);
    p.cancelScheduledValues(t);
    p.setValueAtTime(ramp ? p.value : v, t);
    if (ramp) p.linearRampToValueAtTime(v, t + ramp);
  }

  // Mesure le titre en cours puis les suivants ; le service n'en mesure qu'un par appel.
  async _lvAhead() {
    const S = this.S;
    if (this._lvBusy || !this._lvOn() || this._rmE() || S.src === "spotify" || this._rdLive()) return;
    this._lvBusy = true;
    try {
      const C = (this._lvC ||= new Map());
      for (let k = 0; k < 40 && this._lvOn() && !this._offline(); k++) {
        const cur = S.queue[S.idx];
        if (!cur || cur.live) return;
        const next = S.shuffle ? this._shufFill(PRESIGN) : this._rmAhead(S.idx, LV_AHEAD).map((j) => S.queue[j]);
        const ids = [cur, ...next.slice(0, LV_AHEAD)].map((t) => t.id).filter((id) => id.startsWith(MS_LOCAL) && !C.has(id));
        if (!ids.length) return;
        const r = await this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_gain", service_data: { ids }, return_response: true });
        const g = r?.response?.gains || {}, got = Object.keys(g);
        for (const id of got) C.set(id, g[id]);
        const now = S.queue[S.idx];
        if (now && g[now.id] && this._audio) this._lvSet(this._audio, now, 3);
        if (!got.length) return;
      }
    } catch (e) {
      console.warn(TAG + ": volume égal", e);
    } finally {
      this._lvBusy = false;
    }
  }

  /* ── minuterie d'arrêt ──
   * Lecteur de la maison et Spotify : tenue par HA (pyscript.neon_media_sleep), la page peut se fermer.
   * Son du navigateur : tenue ici, le son s'arrêterait de toute façon avec la page. */
  _slE() {
    return this.S.src === "spotify" ? this._cfg.entity || "" : this._rmE() || "";
  }

  _slEnd(e = this._slE()) {
    if (!e) return this._slAt || 0;
    const at = this._hass?.states?.[SLEEP_SENSOR]?.attributes?.timers?.[e];
    return at ? at * 1000 : 0;
  }

  _slOk() {
    return !this._slE() || !!this._hass?.services?.pyscript?.neon_media_sleep;
  }

  async _slPut(e, minutes) {
    if (e) {
      const r = await this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_sleep", service_data: { op: "set", entity_id: e, minutes }, return_response: true });
      if (!r?.response?.ok) throw new Error(r?.response?.error || "?");
      return;
    }
    this._slClear();
    if (!minutes) return;
    this._slAt = Date.now() + minutes * 60000;
    this._slTick();
  }

  async _slSet(minutes) {
    const e = this._slE();
    this._slFor = minutes ? { e, min: minutes, set: Date.now(), end: Date.now() + minutes * 60000 } : null;
    try {
      await this._slPut(e, minutes);
      this._toast(minutes ? tx("Arrêt dans ") + minutes + " min" : tx("Minuterie annulée"));
    } catch (err) {
      this._slFor = null;
      this._toast(tx("Minuterie refusée : ") + (err.message || err));
    }
    this._setRender();
  }

  // Arrêt ou extinction à la main : la minuterie n'a plus d'objet.
  _slCancel() {
    const e = this._slE();
    // _slFor : minuterie posée à l'instant, que le capteur n'affiche pas encore.
    if (!this._slEnd(e) && this._slFor?.e !== e) return;
    this._slFor = null;
    this._slPut(e, 0).catch(() => {});
  }

  // Sortie ou source changée : la minuterie posée ici suit le son.
  _slMove() {
    const F = this._slFor, e = this._slE();
    if (!F || F.e === e) return;
    const left = (F.end - Date.now()) / 60000;
    // Échue, ou annulée depuis un autre écran (le capteur met un instant à suivre la pose).
    if (left <= 0 || (!this._slEnd(F.e) && Date.now() - F.set > 5000)) { this._slFor = null; return; }
    if (!this._slOk()) return;
    const old = F.e;
    F.e = e;
    F.set = Date.now();
    this._slPut(old, 0).catch(() => {});
    this._slPut(e, left).catch((err) => { this._slFor = null; this._toast(tx("Minuterie refusée : ") + (err.message || err)); });
  }

  // Gain maître et volume de l'élément direct remis en place, sinon la lecture suivante serait muette.
  _slClear() {
    clearTimeout(this._slT);
    this._slAt = 0;
    if (!this._slFade) return;
    this._slFade = false;
    if (this._mg) {
      const t = this._actx.currentTime, g = this._mg.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(1, t + 0.3);
    }
    if (this._auDirect) this._auDirect.volume = this.S.vol / 100;
  }

  // Appelé par un délai ET par timeupdate : une page cachée n'exécute plus ses délais qu'une fois par minute.
  _slTick() {
    if (!this._slAt) return;
    const now = Date.now(), left = this._slAt - now, a = this._audio;
    clearTimeout(this._slT);
    if (left <= 0) {
      const live = this._rdLive();
      if (!this._rmE() && this.S.src !== "spotify") {
        if (live) this._rdStop();
        else if (a) { this._xfStop(a); a.pause(); }
      }
      this._slFor = null;
      this._slClear();
      this._toast(tx("Minuterie : bonne nuit"));
      this._showSource();
      this._setRender();
      return;
    }
    if (left <= SLEEP_FADE) {
      if (!this._slFade) {
        this._slFade = true;
        if (this._mg) {
          const t = this._actx.currentTime, g = this._mg.gain;
          g.cancelScheduledValues(t);
          g.setValueAtTime(1, t);
          g.linearRampToValueAtTime(0, t + left / 1000);
        }
      }
      if (a && a === this._auDirect) a.volume = clamp((this.S.vol / 100) * (left / SLEEP_FADE), 0, 1);
    }
    this._slT = setTimeout(() => this._slTick(), left > SLEEP_FADE ? left - SLEEP_FADE : Math.min(left, 250));
  }

  _slTxt() {
    const end = this._slEnd();
    if (!end) return "";
    const s = Math.ceil((end - Date.now()) / 1000);
    return s <= 0 ? tx("fin du titre en cours") : s < 60 ? s + " s" : Math.ceil(s / 60) + " min";
  }

  _slPaint() {
    const t = this._slTxt();
    const was = this._slShown;
    if (t === was) return;
    this._slShown = t;
    this.$(".slp").hidden = !t;
    this.$(".sln").textContent = t;
    if (this.S.page !== "set") return;
    // Le décompte seul ne refait pas la page : un curseur tenu sous le doigt serait remplacé.
    const sm = was && t && this.$(".slr .nm small");
    if (sm) sm.textContent = t;
    else this._setRender();
  }

  /* ── « Ressors-moi un truc » ── */
  // Dossier d'album d'un titre, sous la racine des médias ; CD1, CD2… comptent pour un seul album.
  _agKey(dir) {
    const i = dir.lastIndexOf("/");
    return i > 0 && DISC_DIR.test(dir.slice(i + 1)) ? dir.slice(0, i) : dir;
  }

  _agDir(id) {
    return id.startsWith(MS_LOCAL) ? id.slice(MS_LOCAL.length, Math.max(MS_LOCAL.length, id.lastIndexOf("/"))) : "";
  }

  _agAlbums(lib) {
    if (this._agOf === lib) return this._ag;
    const G = new Map(), par = new Set();
    for (const t of lib.tracks) {
      const d = this._agDir(t.id);
      if (!d) continue;
      const k = this._agKey(d), L = G.get(k);
      if (L) L.push(t);
      else {
        G.set(k, [t]);
        for (let p = k, i; (i = p.lastIndexOf("/")) > 0;) par.add((p = p.slice(0, i)));
      }
    }
    // Dossier de genre ou d'artiste où traînent des titres isolés : il contient d'autres albums et ses titres ne sont pas numérotés.
    const numd = (L) => L.filter((t) => /(^|[\s\-_.([])\d{1,3}([\s\-_.)\]]|$)/.test(t.title)).length >= L.length * 0.6;
    this._agOf = lib;
    return (this._ag = [...G].filter(([k, L]) => L.length >= AG_MIN && L.length <= AG_MAX && (!par.has(k) || numd(L))));
  }

  async _agPlayed() {
    const out = new Map();
    if (!this._hass?.services?.pyscript?.neon_media_history) return out;
    try {
      const r = await this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_history", service_data: { op: "get" }, return_response: true });
      for (const [d, at] of Object.entries(r?.response?.played || {})) { const k = this._agKey(d); out.set(k, Math.max(out.get(k) || 0, at)); }
    } catch (e) { console.warn(TAG + ": historique", e); }
    return out;
  }

  async _agGo() {
    const S = this.S;
    if (this._agBusy) return;
    this._agBusy = true;
    try {
      this._toast(tx("Recherche d'un album…"));
      let lib = S.libs.mp3;
      if (!lib && this._cfg.media_folder) {
        lib = await this._libFromIndex(this._cfg.media_folder).catch(() => null);
        if (lib) S.libs.mp3 = lib;
      }
      if (!lib) { this._toast(tx("Bibliothèque indisponible : ouvrez d'abord la source MP3")); return; }
      const played = await this._agPlayed(), seen = (this._agSeen ||= []), now = Date.now() / 1000;
      let all = this._agAlbums(lib);
      if (all.length > seen.length) all = all.filter(([k]) => !seen.includes(k));
      if (!all.length) { this._toast(tx("Aucun album trouvé dans la bibliothèque")); return; }
      const fresh = all.filter(([k]) => !played.has(k)), old = all.filter(([k]) => now - played.get(k) > AG_OLD);
      // Sans la part « déjà aimé », une grande bibliothèque ne ressortirait que de l'inconnu pendant des années.
      let pool = old.length && (!fresh.length || Math.random() < 0.34) ? old : fresh;
      if (!pool.length) pool = all.slice().sort((a, b) => played.get(a[0]) - played.get(b[0])).slice(0, Math.ceil(all.length / 4));
      const [key, L] = pool[Math.floor(Math.random() * pool.length)];
      seen.push(key);
      if (seen.length > 50) seen.shift();
      if (!S.on) this._power();
      if (S.src !== "mp3") { if (S.src !== "spotify") { if (this._rdLive()) this._rdStop(); else this._audio?.pause(); } S.src = "mp3"; }
      S.shuffle = false; // un album s'écoute dans l'ordre
      this._playSave();
      S.queue = L.slice().sort((a, b) => COLL.compare(a.id, b.id));
      S.queueOf = "mp3:alb:" + key;
      this._showSource();
      const days = played.has(key) ? Math.floor((now - played.get(key)) / 86400) : 0;
      this._toast(key.slice(key.lastIndexOf("/") + 1) + (days > 1 ? " · " + tx("Pas écouté depuis ") + (days > 60 ? Math.round(days / 30.4) + tx(" mois") : days + tx(" jours")) : ""));
      this._page("home");
      this._playIdx(0);
    } finally {
      this._agBusy = false;
    }
  }

  // Note l'album écouté ; une écoute trop courte ou en pause est revue plus tard.
  _hsArm(tr) {
    if (tr?.id === this._hsId) return;
    clearTimeout(this._hsT);
    this._hsId = tr?.id;
    const d = tr && !tr.live ? this._agKey(this._agDir(tr.id)) : "";
    if (!d || d === this._hsLast) return;
    const go = () => {
      const S = this.S;
      if (S.queue[S.idx]?.id !== tr.id) return;
      if (S.src === "spotify" || !this._playing() || this._offline() || (this._rmE() && !this._rmOwn())) { this._hsT = setTimeout(go, LISTEN_MS); return; }
      if (!this._hass?.services?.pyscript?.neon_media_history) return;
      this._hsLast = d;
      this._hass.callService("pyscript", "neon_media_history", { op: "add", folder: d }).catch(() => { this._hsLast = ""; });
    };
    this._hsT = setTimeout(go, LISTEN_MS);
  }

  _offline() {
    const c = this._hass?.connection;
    return !!c && !c.connected;
  }

  // Connexion coupée (page cachée, réseau) : le titre ne peut pas être signé. Pas un échec de lecture :
  // il part quand la connexion revient.
  _waitConn(tr) {
    this._connUnwait();
    const w = { conn: this._hass.connection };
    w.f = () => {
      if (this._connW !== w) return;
      this._connUnwait();
      const S = this.S;
      if (S.on && S.src !== "spotify" && !this._rmE() && S.queue[S.idx] === tr && !this._playing()) this._playIdx(S.idx);
    };
    w.conn.addEventListener("ready", w.f);
    this._connW = w;
  }

  _connUnwait() {
    const w = this._connW;
    if (!w) return;
    this._connW = null;
    // Différé : la connexion parcourt ses écouteurs pendant qu'on retire celui-ci, le suivant serait sauté.
    setTimeout(() => w.conn.removeEventListener("ready", w.f), 0);
  }

  /* ── égaliseur ── */
  _eqLoad() {
    try {
      const v = JSON.parse(localStorage.getItem(TAG + ".eq") || "null");
      if (v && Array.isArray(v.gains) && v.gains.length === 10)
        return { gains: v.gains.map((g) => qg(num(g, 0))), preset: typeof v.preset === "string" ? v.preset : "", bypass: !!v.bypass };
    } catch (e) { /* stockage bloqué : réglage plat */ }
    return { gains: new Array(10).fill(0), preset: "Plat", bypass: false };
  }

  _eqSave() {
    clearTimeout(this._eqT);
    this._eqT = setTimeout(() => { try { localStorage.setItem(TAG + ".eq", JSON.stringify(this.S.eq)); } catch (e) { /* idem */ } }, 400);
  }

  // Préampli : retire la moitié du gain positif maximal pour éviter l'écrêtage à fond de bande.
  _eqApply(now) {
    if (!this._actx) return;
    const E = this.S.eq, t = this._actx.currentTime, tc = now ? 0.001 : 0.03;
    let mx = 0;
    this._filt.forEach((b, i) => { const g = E.bypass ? 0 : E.gains[i]; mx = Math.max(mx, g); b.gain.setTargetAtTime(g, t, tc); });
    this._pre.gain.setTargetAtTime(Math.pow(10, (-mx * 0.5) / 20), t, tc);
  }

  _eqSet(gains, preset) {
    const E = this.S.eq;
    E.gains = gains.map(qg);
    E.preset = preset;
    this._eqApply();
    this._eqPaint();
    this._eqSave();
  }

  _eqGain(i, g) {
    const E = this.S.eq;
    E.gains[i] = qg(g);
    E.preset = "";
    this._eqApply();
    this._eqPaint();
    this._eqSave();
  }

  _eqPaint() {
    if (!this._bandEls) return;
    const E = this.S.eq;
    this._bandEls.forEach((el, i) => {
      const g = E.gains[i], y = 50 - (g / GMAX) * 50, fi = el.querySelector(".fi");
      el.querySelector(".th").style.top = y + "%";
      fi.style.top = Math.min(50, y) + "%";
      fi.style.height = Math.abs(50 - y) + "%";
      el.querySelector(".g").textContent = (g > 0 ? "+" : "") + g;
      el.setAttribute("aria-valuenow", g);
    });
    for (const c of this._root.querySelectorAll("[data-p]")) c.classList.toggle("on", PRESETS[+c.dataset.p][0] === E.preset);
    const sel = this.$("select.feq");
    sel.value = [...sel.options].find((o) => o.value && o.value.replace(/\.feq$/i, "") === E.preset)?.value ?? "";
    this.$(".pre").textContent = tx(E.preset || "Personnalisé");
    const by = this.$('[data-a="bypass"]');
    by.classList.toggle("on", !E.bypass);
    by.textContent = E.bypass ? tx("EQ coupé") : tx("EQ actif");
    const sub = this._root.querySelector('.tile[data-id="eq"] small');
    if (sub) sub.textContent = this._tileSub("eq");
    this._eqCurve();
  }

  // Courbe = somme des 10 filtres, calculée d'après leurs coefficients (biquadDb).
  _eqCurve() {
    if (!this._bandEls) return;
    const E = this.S.eq, fs = this._actx?.sampleRate || 48000, q = this._cfg.eq_q;
    let d = "";
    for (let i = 0; i < 160; i++) {
      const x = i / 159, f = Math.min(fOf(x), fs * 0.499);
      let db = 0;
      if (!E.bypass) for (let b = 0; b < 10; b++) if (E.gains[b]) db += biquadDb(b === 0 ? "lowshelf" : b === 9 ? "highshelf" : "peaking", FREQ[b], E.gains[b], q, fs, f);
      d += (i ? "L" : "M") + (x * 1000).toFixed(1) + " " + (500 - (clamp(db, -GMAX, GMAX) / GMAX) * 500).toFixed(1);
    }
    this.$(".curve .ln").setAttribute("d", d);
    this.$(".curve .fl").setAttribute("d", d + "L1000 500L0 500Z");
  }

  _bindBands() {
    this._bandEls = [...this._root.querySelectorAll(".band")];
    this._bandEls.forEach((el, i) => {
      const at = (e) => { const r = this._zone.getBoundingClientRect(); return (0.5 - (e.clientY - r.top) / r.height) * 2 * GMAX; };
      el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); el.classList.add("drag"); this._eqGain(i, at(e)); });
      el.addEventListener("pointermove", (e) => { if (el.classList.contains("drag")) this._eqGain(i, at(e)); });
      const end = () => el.classList.remove("drag");
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
      el.addEventListener("dblclick", () => this._eqGain(i, 0));
      el.addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp") { e.preventDefault(); this._eqGain(i, this.S.eq.gains[i] + 0.5); }
        if (e.key === "ArrowDown") { e.preventDefault(); this._eqGain(i, this.S.eq.gains[i] - 0.5); }
      });
    });
  }

  // Pochette touchée : la visu plein écran, ou l'ancien agrandissement dans l'écran si WebGL2 manque.
  _visuOpen(full = this._cfg.visu_open === "full") {
    if (this._visu) return;
    if (!this._visuKo) {
      const v = new NeonVisu(this, !full);
      if (v.open()) { this._visu = v; return; }
      this._visuKo = true;
    }
    this._coverZoom();
  }

  _visuClose() {
    const v = this._visu;
    this._visu = null;
    v?.close();
  }

  // Bouton ⛶ : appelé dans le geste de l'utilisateur, sinon le navigateur refuse le plein écran.
  _visuFull() {
    this._visuClose();
    this._visuOpen(true);
  }

  _coverZoom(on = !this._cvz) {
    this._cvz = on;
    this.$(".ui").classList.toggle("cvz", on);
    if (on) { clearTimeout(this._idleT); this._setIdle(false); } else this._idleArm();
    requestAnimationFrame(() => this._mq());
  }

  _page(p) {
    const S = this.S;
    S.page = p;
    // Des chargements reviennent à l'accueil d'eux-mêmes : seule une vraie autre page ferme la visu de l'écran.
    if (this._visu?.inl && p !== "home") this._visuClose();
    if (p !== "home" && this._cvz) this._coverZoom(false);
    if (p === "home") this._idleArm();
    else { clearTimeout(this._idleT); this._setIdle(false); }
    this.$(".ui").classList.toggle("eqp", p === "eq");
    this.$(".ui").classList.toggle("spp", p === "spotify" || p === "lists" || p === "out" || p === "set" || p === "radio");
    this.$(".spg").classList.toggle("rd", p === "radio");
    this.$(".plq").placeholder = p === "radio" ? tx("Chercher une station…") : tx("Chercher : artiste, album, titre…");
    if (p === "radio") { this._rdOpen(); return; }
    if (p === "out") { this._outOpen(); return; }
    if (p === "set") { this._setOpen(); return; }
    if (p === "spotify") { this._spOpen(); return; }
    if (p === "lists") { this._plOpen(); return; }
    if (p !== "eq") return;
    this._eqPaint();
    this._feqList();
    if (S.src === "spotify") this._toast(tx("Égaliseur sans effet sur Spotify : le son sort ailleurs"));
    else if (this._rmE()) this._toast(tx("Égaliseur sans effet : le son sort sur ") + this._outName());
    else if (this._audio && !this._wa(this._audio)) this._toast(tx("Égaliseur sans effet sur ce flux (autre serveur)"));
  }

  // Préréglages .feq déposés dans eq_folder, listés par index.json (HTTP ne liste pas un dossier).
  _feqList() {
    if (this._feqP) return this._feqP;
    const base = this._cfg.eq_folder.replace(/\/?$/, "/");
    this._feqP = fetch(base + "index.json", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : []))
      .then((j) => (Array.isArray(j) ? j.filter((x) => typeof x === "string" && /\.feq$/i.test(x)) : []))
      .catch(() => [])
      .then((l) => {
        this._feq = l;
        const sel = this.$("select.feq");
        sel.hidden = !l.length;
        sel.innerHTML = '<option value="">' + tx("Fichiers (") + l.length + ")</option>" +
          l.map((f) => '<option value="' + esc(f) + '">' + esc(f.replace(/\.feq$/i, "")) + "</option>").join("");
        this._eqPaint();
        return l;
      });
    return this._feqP;
  }

  async _feqLoad(name) {
    try {
      const r = await fetch(this._cfg.eq_folder.replace(/\/?$/, "/") + encodeURIComponent(name), { cache: "no-cache" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const g = (await r.text()).split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map(Number);
      if (!(g.length === 18 || g.length === 10) || g.some((v) => !Number.isFinite(v))) throw new Error(tx("format inattendu"));
      const g10 = feqTo10(g);
      this._eqSet(g10, name.replace(/\.feq$/i, ""));
      if (g10.some((v) => Math.abs(v) > GMAX)) this._toast(tx("Préréglage borné à ±12 dB"));
    } catch (e) {
      this._toast(tx("Préréglage illisible : ") + (e.message || e));
      this._eqPaint();
    }
  }

  async _playIdx(i) {
    const S = this.S;
    this._connUnwait();
    clearTimeout(this._rdRT);
    clearTimeout(this._rdWD);
    if (!S.queue.length) return;
    S.idx = ((i % S.queue.length) + S.queue.length) % S.queue.length;
    const tr = S.queue[S.idx];
    // Compteurs de reconnexion propres à la station : une autre station repart de zéro.
    if (tr !== this._rdOf) { this._rdOf = tr; this._rdAt = 0; this._rdTry = 0; this._rdEver = false; }
    if (tr.live) this._rdKeep(tr);
    if (this._rmE()) { this._xfStop(null); this._showTrack(); this._rmPlay(); return; }
    this._ensureAudio();
    this._ensureGraph();
    this._showTrack();
    // Flux d'une station : son URL est connue, aucune attente avant de changer d'élément (voir _onError).
    let url = tr.live ? tr.url : "";
    if (!url) {
      try {
        this._resolve ||= (await mediaSource()).lazyResolver(() => this._hass);
        url = await this._resolve(tr.id);
      } catch (e) {
        if (this._offline()) { if (S.queue[S.idx] === tr) this._waitConn(tr); }
        else this._onError(null, e);
        return;
      }
      if (S.queue[S.idx] !== tr) return; // un autre titre a été demandé pendant la résolution
    }
    this._liveUp = false;
    if (location.protocol === "https:" && url.startsWith("http:")) {
      if (!tr.live) { this._toast(tx("Bloqué : flux http dans une page https")); return; }
      // Page https : le flux http serait bloqué, sa version https est tentée (Chrome fait de même avec l'audio).
      url = "https:" + url.slice(5);
      this._liveUp = true;
    }
    const same = new URL(url, location.href).origin === location.origin;
    // Une station étrangère passe d'abord par Web Audio (égaliseur, vrai spectre) : la plupart envoient l'en-tête CORS.
    // Sans lui l'élément échoue, l'URL est notée et le flux rejoué sur l'élément direct.
    if (tr.live) this._liveUrl = url;
    const cur = this._audio, wa = this._wa(cur) ? cur : this._auWA;
    // Changement de titre pendant la lecture : fondu court sur l'autre élément Web Audio au lieu d'une coupure.
    const quick = !tr.live && same && this._cfg.crossfade > 0 && this._xg && this._auWA2 && this._wa(cur) && !cur.paused && cur.readyState > 2;
    const next = quick ? (cur === this._auWA ? this._auWA2 : this._auWA)
      : tr.live ? (this._noCors?.has(url) ? this._auDirect : wa) : same ? wa : this._auDirect;
    if (quick) this._xfQuick(cur, next);
    else this._xfStop(next);
    this._audio = next;
    this._lvSet(next, tr);
    next.src = url;
    next.volume = S.vol / 100;
    try {
      if (this._actx?.state === "suspended") await this._actx.resume();
      await next.play();
      if (quick && this._audio === next) this._xfRamp(cur, next);
    } catch (e) {
      // Chargement raté : l'élément émet « error » (traité par son écouteur) puis rejette play() en NotSupportedError.
      // Le traiter aussi ici compterait l'échec deux fois ; element.error ne peut pas trier, load() dans l'écouteur le remet à null.
      if (e.name !== "AbortError" && e.name !== "NotSupportedError") this._onError(next, e);
    }
  }

  _onEnded() {
    const S = this.S;
    if (this._rdLive()) { this._rdRetry(); return; } // un direct qui « finit » a été coupé
    if (!S.repeat && !S.shuffle && S.idx >= S.queue.length - 1) { this._showSource(); return; }
    this._step(1, true);
  }

  _onError(a, e) {
    const S = this.S;
    if (a && a !== this._audio) return;
    if (this._rdLive()) {
      const url = this._liveUrl, t = S.queue[S.idx].title;
      // NotAllowedError = lecture refusée faute de geste (autoplay) : ni CORS ni réseau.
      if (e?.name === "NotAllowedError") { this._toast(tx("Lecture impossible : ") + t); this._showSource(); return; }
      // La station a déjà joué : coupure réseau, on retente.
      if (this._rdEver) { this._rdRetry(); return; }
      // Premier essai sur un élément Web Audio : le serveur n'envoie sans doute pas l'en-tête CORS.
      if (this._wa(a) && url && !this._noCors?.has(url)) {
        (this._noCors ||= new Set()).add(url);
        // URL gardée sur la station : le rejeu change d'élément sans attendre une nouvelle résolution.
        const tr = S.queue[S.idx];
        if (!tr.url) tr.url = url;
        this._playIdx(S.idx);
        return;
      }
      console.warn(TAG + ": station", t, e || a?.error);
      this._toast(tx(this._liveUp ? "Station injoignable en https : " : "Station injoignable : ") + t);
      this._showSource();
      return;
    }
    console.warn(TAG + ": lecture", S.queue[S.idx]?.title, e || a?.error);
    S.fails++;
    this._toast(tx("Lecture impossible : ") + (S.queue[S.idx]?.title || tx("titre")));
    if (S.fails < 3 && S.queue.length > 1) this._step(1, true);
  }

  _playing() {
    if (this.S.src === "spotify") return this._spState()?.state === "playing";
    if (this._rmE()) return this._rmSt()?.state === "playing";
    return !!this._audio && !this._audio.paused && !this._audio.ended;
  }

  _showTrack() {
    this._hsArm(this.S.queue[this.S.idx]);
    const S = this.S, tr = S.queue[S.idx];
    if (S.src === "radio") {
      const t = this._rdOwn() && tr ? tr : this._rdLast();
      this._setTitle(t ? t.title : tx("Choisissez une station"));
      this.$(".artist").textContent = t?.sub || "";
      const art = t?.thumb || "";
      this._setCover(art);
      if (t) this._msMeta(t.title, t.sub || "", tx("Radio"), art || this._cover);
      this.$(".pp").innerHTML = svg(this._playing() ? "pause" : "play");
      if (S.page === "lists" && this._plView?.kind === "queue" && !this._plDrag) this._plRows(true);
      return;
    }
    const lib = S.libs[S.src];
    const m = tr && this._tagC?.get(tr.id);
    const title = m?.title || (tr ? tr.title.replace(/\.(mp3|flac|ogg|opus|m4a|aac|wav)$/i, "") : lib ? tx("Prêt") : tx("Touchez pour lire"));
    this._setTitle(m?.artist ? m.artist + " - " + title : title);
    this.$(".artist").textContent = this._cold ? tx("En attente du fichier…") : lib ? (m?.album || lib.title) + (tr ? " · " + (S.idx + 1) + "/" + S.queue.length : "") : "";
    const art = m?.art || (tr?.thumb ? this._abs(tr.thumb) : "");
    // Tags du titre pas encore lus : l'ancienne pochette reste, le fondu ira droit vers la nouvelle (sans passer par la neutre).
    if (!tr || m || tr.thumb) this._setCover(art);
    if (tr) this._msMeta(title, m?.artist || lib?.title || "", m?.album || lib?.title || "", art || this._cover);
    if (tr && !m) this._tagsFor(tr);
    else if (tr) this._tagsAhead();
    this.$(".pp").innerHTML = svg(this._playing() ? "pause" : "play");
    if (S.page === "lists" && this._plView?.kind === "queue" && !this._plDrag) this._plRows(true);
  }

  /* ── tags et pochette du titre courant : APIC/PICTURE intégré (tags.js), sinon image du dossier ── */
  // Lu à l'affichage du titre, deux requêtes Range au plus : pas de lecture de toute la bibliothèque.
  async _tagsFor(tr) {
    if (this.S.src === "spotify" || tr.live || this._tagFor === tr.id) return;
    this._tagFor = tr.id;
    this._tagAb?.abort();
    const ab = (this._tagAb = new AbortController());
    const m = await this._tagsRead(tr, ab);
    if (!m) return;
    if (m.lost && this._tagFor === tr.id) this._tagFor = null;
    this._tagPut(tr, m);
    if (this.S.queue[this.S.idx] === tr) this._showTrack();
  }

  // Titre suivant lu d'avance (pochette, artiste) : il s'affiche dès son départ, y compris sur une sortie déportée.
  async _tagsAhead() {
    const S = this.S;
    if (S.src === "spotify" || S.src === "radio" || S.queue.length < 2 || this._offline()) return;
    const tr = S.shuffle ? this._shufFill(1)[0] : S.queue[this._rmAhead(S.idx, 1)[0]];
    if (!tr || tr.live || this._tagC?.has(tr.id) || this._tagPre === tr.id) return;
    this._tagPre = tr.id;
    this._tagPreAb?.abort();
    const ab = (this._tagPreAb = new AbortController());
    const m = await this._tagsRead(tr, ab);
    if (this._tagPre === tr.id) this._tagPre = null;
    if (!m || m.lost || this._tagC?.has(tr.id)) { if (m?.art.startsWith("blob:")) URL.revokeObjectURL(m.art); return; }
    this._tagPut(tr, m);
    if (S.queue[S.idx] === tr) this._showTrack();
  }

  _tagPut(tr, m) {
    const c = (this._tagC ||= new Map()), was = c.get(tr.id)?.art;
    // Même titre lu deux fois (d'avance et à son départ) : l'image remplacée est libérée si elle n'est pas affichée.
    if (was && was !== m.art && was.startsWith("blob:") && this.$(".cover img")?.dataset.src !== was) URL.revokeObjectURL(was);
    c.set(tr.id, m);
    while (c.size > TAG_CACHE) {
      const [k, old] = c.entries().next().value;
      c.delete(k);
      if (old.art.startsWith("blob:") && this.$(".cover img")?.dataset.src !== old.art) URL.revokeObjectURL(old.art);
    }
  }

  // null = lecture abandonnée (un autre titre a été demandé).
  async _tagsRead(tr, ab) {
    const m = { title: "", artist: "", album: "", art: "" };
    try {
      if (tr.id.startsWith("media-source://")) {
        this._resolve ||= (await mediaSource()).lazyResolver(() => this._hass);
        const url = await this._resolve(tr.id);
        // Les flux d'ailleurs refuseraient la lecture partielle (CORS) : seuls les fichiers de HA.
        if (new URL(url, location.href).origin === location.origin) {
          const t = await (await tagsMod()).readTags(url, ab.signal);
          if (t) {
            m.title = t.title || ""; m.artist = t.artist || ""; m.album = t.album || "";
            if (t.pic) m.art = URL.createObjectURL(new Blob([t.pic.data], { type: t.pic.mime }));
          }
        }
        if (!m.art && tr.cover && !ab.signal.aborted) m.art = await this._resolve(tr.cover);
      }
      if (!m.art && m.artist && !ab.signal.aborted) m.art = await this._discogsCover(m);
    } catch (e) {
      // Connexion coupée : ce qui a été lu reste affiché, le reste est redemandé à son retour (set hass).
      if (this._offline()) m.lost = true;
      else if (!ab.signal.aborted) console.debug(TAG + ": tags", e.message || e);
    }
    if (ab.signal.aborted) { if (m.art.startsWith("blob:")) URL.revokeObjectURL(m.art); return null; }
    return m;
  }

  // Dernier recours : service pyscript.neon_media_cover (Discogs, jeton côté serveur, cache disque).
  // Absent chez qui n'a pas le pyscript : on n'appelle rien.
  async _discogsCover(m) {
    if (!this._hass?.services?.pyscript?.neon_media_cover) return "";
    const key = m.artist + "|" + (m.album || m.title);
    const c = (this._dcC ||= new Map());
    if (!c.has(key)) {
      c.set(key, this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_cover",
        service_data: { artist: m.artist, album: m.album, title: m.title }, return_response: true })
        .then((r) => r?.response?.url || "", (e) => {
          // Connexion coupée : pas de réponse à garder, la demande sera refaite.
          if (this._offline()) { c.delete(key); throw e; }
          return "";
        }));
    }
    return c.get(key);
  }

  // Nouvelle pochette : l'ancienne reste par-dessus le temps que la nouvelle charge, puis s'efface (fondu enchaîné).
  _setCover(src) {
    const img = this.$(".cover img"), want = safeSrc(src) || this._cover;
    if (img.dataset.src === want) return;
    img.dataset.src = want;
    const box = img.parentNode;
    let ghost = null;
    if (img.complete && img.naturalWidth && !REDUCED) {
      box.querySelector(".ghost")?.remove();
      ghost = img.cloneNode();
      ghost.className = "ghost";
      ghost.removeAttribute("data-src");
      box.appendChild(ghost);
    }
    const fade = () => {
      img.onload = img.onerror = null;
      this._ar.style.setProperty("--cvu", 'url("' + img.src.replace(/"/g, "%22") + '")');
      if (!ghost) return;
      // Image déjà en cache : le chargement peut tomber avant le premier rendu du calque, l'effacement partirait de 0.
      requestAnimationFrame(() => requestAnimationFrame(() => ghost.classList.add("out")));
      setTimeout(() => ghost.remove(), 900);
    };
    img.onload = fade;
    img.onerror = () => { if (img.src !== this._cover) img.src = this._cover; else fade(); };
    img.src = want;
  }

  _abs(u) {
    if (typeof u !== "string") return "";
    return safeSrc(u.startsWith("/") && typeof this._hass?.hassUrl === "function" ? this._hass.hassUrl(u) : u);
  }

  /* ── transport (navigateur ou Spotify) ── */
  _playPause() {
    const S = this.S;
    if (!S.on) this._power();
    if (S.src === "spotify") { this._spPlayPause(); return; }
    // Carte rouverte pendant que le lecteur joue : elle n'a plus la main, play/pause pilote ce qui s'y trouve.
    // Une URL http en pause est presque toujours la file qu'elle y avait posée ; le reste (radio, file Sonos) est remplacé.
    const rs = this._rmE() && !this._rmOwn() && !this._rm?.pend ? this._rmSt() : null;
    if (rs?.state === "playing") { this._rmCall("media_pause"); return; }
    if (rs?.state === "paused" && /^https?:/.test(rs.attributes?.media_content_id || "")) { this._rmCall("media_play"); return; }
    // Source Radio sans file de stations : la dernière écoutée repart, sinon la page des favoris s'ouvre.
    if (S.src === "radio" && (!this._rdOwn() || !S.queue.length)) { this._rdResume(); return; }
    if (!S.queue.length || (S.queueOf !== S.src && !S.queueOf?.startsWith(S.src + ":"))) { this._loadLib(S.src, true); return; }
    if (this._rmE()) {
      if (this._rm?.pend) return; // lecteur en cours d'allumage
      if (!this._rmOwn()) this._playIdx(Math.max(0, S.idx));
      // Un direct ne se met pas en pause : il s'arrête, et la lecture renvoie la station.
      else if (this._rdLive()) { if (this._rmPlaying()) this._rmHalt(); else this._playIdx(S.idx); }
      else this._rmCall(this._rmPlaying() ? "media_pause" : "media_play");
      return;
    }
    if (!this._audio?.src) { this._playIdx(S.idx); return; }
    if (this._audio.paused) {
      this._actx?.resume();
      const a = this._audio;
      a.play().catch((e) => { if (e.name !== "AbortError") this._onError(a, e); });
    } else if (this._rdLive()) this._rdStop();
    else {
      this._xfStop(this._audio);
      this._audio.pause();
    }
  }

  // Arrêt pour de bon, pas une pause : un lecteur de la maison reçoit media_stop et HA cesse d'enchaîner ;
  // le navigateur revient au début du titre. Lecture repart ensuite du début du titre en cours.
  async _stop() {
    const S = this.S;
    this._slCancel();
    if (S.src === "spotify") { if (this._spState()?.state === "playing") this._call("media_pause"); return; }
    const e = this._rmE();
    if (e) {
      if (this._rm?.pend) return; // lecteur en cours d'allumage
      const R = this._rm, tok = (this._rmTok = (this._rmTok || 0) + 1), asked = !!R?.own;
      if (R) R.own = false;
      // Même sans avoir lancé la chaîne (page rechargée, autre appareil) : dans ses dernières secondes, un titre arrêté passerait pour fini et HA lancerait le suivant.
      if (this._hass.services?.pyscript?.neon_media_chain) await this._chainCall({ op: "stop", entity_id: e });
      this._showSource();
      const on = () => ["playing", "paused", "buffering"].includes(this._hass?.states?.[e]?.state);
      // Titre demandé mais pas encore chargé, même depuis longtemps (enceinte lente) : l'arrêt attend qu'il démarre, le lecteur l'ignorerait avant.
      if (asked) for (let i = 0; i < 40 && !on(); i++) { await sleep(250); if (tok !== this._rmTok) return; }
      if (tok === this._rmTok && this._rmE() === e && on()) this._rmCall(this._rmHas(MP_STOP) ? "media_stop" : "media_pause");
      return;
    }
    if (this._rdLive()) { this._rdStop(); return; }
    const a = this._audio;
    if (!a) return;
    this._xfStop(a);
    a.pause();
    try { a.currentTime = 0; } catch (err) { /* flux sans position */ }
    this._showSource();
  }

  _step(d, auto = false) {
    const S = this.S;
    if (S.src === "spotify") { this._call(d < 0 ? "media_previous_track" : "media_next_track"); this._spKick(); return; }
    // Source Radio sans station en file : la dernière écoutée repart ; une fin de titre d'une autre source ne lance rien.
    if (S.src === "radio" && (!this._rdOwn() || !S.queue.length)) { if (!auto) this._rdResume(); return; }
    if (!S.queue.length) return;
    // Stations : précédent/suivant passent à la voisine, sans aléatoire ni retour au début du titre.
    if (this._rdLive()) { this._playIdx(S.idx + d); return; }
    if (this._rmE() && this._rmOwn()) { this._rmStep(d, auto); return; }
    if (d < 0 && this._audio && this._audio.currentTime > 3) { this._audio.currentTime = 0; return; }
    const i = this._nextIdx(d, auto);
    if (i >= 0) this._playIdx(i);
  }

  _seek(f) {
    if (this.S.src === "radio" || (this.S.src !== "spotify" && this._rdLive())) return;
    if (this.S.src === "spotify") {
      const dur = this._spState()?.attributes?.media_duration;
      if (dur) this._call("media_seek", { seek_position: Math.round(f * dur) });
    } else if (this._rmE()) {
      const dur = this._rmPos()[1];
      if (!this._rmOwn() || !dur) return;
      if (this._rmHas(MP_SEEK)) this._rmCall("media_seek", { seek_position: Math.round(f * dur) });
      else this._toast(tx("Ce lecteur ne sait pas avancer dans le titre"));
    } else if (this._audio && Number.isFinite(this._audio.duration)) this._audio.currentTime = f * this._audio.duration;
  }

  _toggleShuffle() {
    const S = this.S;
    if (S.src === "spotify") this._call("shuffle_set", { shuffle: !this._spState()?.attributes?.shuffle });
    else { S.shuffle = !S.shuffle; this._playSave(); this._showSource(); this._chainSync(); }
  }

  // Coupé → tout → un seul titre → coupé (même ordre que Spotify).
  _toggleRepeat() {
    const S = this.S;
    if (S.src === "spotify") {
      const r = this._spState()?.attributes?.repeat ?? "off";
      this._call("repeat_set", { repeat: r === "off" ? "all" : r === "all" ? "one" : "off" });
      return;
    }
    S.repeat = !S.repeat ? true : S.repeat === true ? "one" : false;
    this._playSave();
    // Sortie externe pilotée par la carte : le lecteur boucle lui-même le titre courant (sa file ne contient plus que lui, voir _rmAhead).
    if (this._rmE() && this._rmOwn() && this._rmHas(MP_REPEAT)) this._rmCall("repeat_set", { repeat: S.repeat === "one" ? "one" : "off" });
    // En sortant de « un seul titre », la file du lecteur ne contient que le titre en cours : on la recomplète.
    if (this._rmE() && this._rmOwn() && this._rm?.win) this._rmFill(this._rmTok);
    this._chainSync();
    this._showSource();
  }

  /* ── lecteurs de la maison : la carte garde la file, le lecteur joue ── */
  // S.out : "" = ce navigateur, sinon un media_player. Spotify garde son appareil Connect.
  _rmE() {
    const e = this.S.out;
    return e && this.S.src !== "spotify" && this._hass?.states?.[e] ? e : "";
  }

  _rmSt() {
    const e = this._rmE();
    return e ? this._hass.states[e] : null;
  }

  _rmHas(bit) {
    return (num(this._rmSt()?.attributes?.supported_features, 0) & bit) === bit;
  }

  // La carte n'a la main que sur ce qu'elle a lancé : une radio partie d'ailleurs reste à son appli.
  _rmOwn() {
    return !!this._rm?.own && this._rm.e === this._rmE();
  }

  _rmPlaying() {
    return this._rmOwn() && this._rmSt()?.state === "playing";
  }

  // Un direct s'arrête au lieu de se mettre en pause : le lecteur garderait le flux et reprendrait en retard.
  _rmHalt() { this._rmCall(this._rdLive() && this._rmHas(MP_STOP) ? "media_stop" : "media_pause"); }

  _rmCall(service, data = {}, quiet) {
    const e = this._rmE();
    if (!e) return Promise.resolve(false);
    if (!quiet) this._rmAsk = Date.now() + RM_ASK_MS;
    return this._hass.callService("media_player", service, { entity_id: e, ...data }).then(() => true,
      (err) => { this._toast(this._outName() + " : " + (err.message || err)); return false; });
  }

  /* Lecteur sans file d'attente (Cast) : si pyscript.neon_media_chain existe, HA enchaîne les titres lui-même.
   * La carte ne lance alors plus le suivant : une page cachée depuis 5 min perd sa connexion et ne verrait pas la fin du titre.
   * Un seul pilote, sinon deux play_media partiraient à chaque fin de titre. */
  _chainOk() {
    return !!this._hass?.services?.pyscript?.neon_media_chain && !this._rmHas(MP_ENQUEUE | MP_NEXT);
  }

  _chainCall(data) {
    return this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_chain", service_data: data, return_response: true })
      .then((r) => r?.response || {}, (err) => { this._toast(this._outName() + " : " + (err.message || err)); return {}; });
  }

  _chainArgs() {
    const S = this.S, order = [S.idx];
    // Une station n'a pas de fin : la suite confiée à HA s'arrête avant la première.
    for (const j of this._rmAhead(S.idx, CHAIN_MAX - 1)) { if (S.queue[j].live) break; order.push(j); }
    return [order, { tracks: order.map((j) => S.queue[j].id), pos: 0, repeat: S.repeat === "one" ? "one" : S.repeat ? "all" : "off" }];
  }

  // Aléatoire, répétition ou ordre changés pendant la lecture : HA reçoit la nouvelle suite sans relancer le titre en cours.
  _chainSync() {
    const R = this._rm;
    if (!R?.chain || !this._rmOwn() || !this.S.queue[this.S.idx]) return;
    const [order, args] = this._chainArgs();
    this._chainCall({ op: "update", entity_id: R.e, session: R.chain.sid, ...args }).then((r) => {
      if (this._rm === R && r.ok) R.chain.order = order;
    });
  }

  _chainStop() {
    const R = this._rm;
    if (R?.chain && R.own) this._chainCall({ op: "stop", entity_id: R.e }); // main perdue : la chaîne en cours est celle d'un autre appareil
  }

  _rmPos() {
    const st = this._rmSt(), a = st?.attributes || {};
    let pos = num(a.media_position, 0);
    if (st?.state === "playing" && a.media_position_updated_at) pos += (Date.now() - Date.parse(a.media_position_updated_at)) / 1000;
    return [Math.min(pos, num(a.media_duration, 0) || pos), num(a.media_duration, 0)];
  }

  // Titres suivants dans l'ordre de la carte (aléatoire compris), sans doublon.
  _rmAhead(from, n) {
    const S = this.S, L = S.queue.length, out = [], seen = new Set([from]);
    if (S.repeat === "one") return out; // un seul titre en file : le lecteur le répète, ou la carte le relance à sa fin
    let j = from;
    while (out.length < n && seen.size < L) {
      if (S.shuffle) { do j = Math.floor(Math.random() * L); while (seen.has(j)); }
      else { j++; if (j >= L) { if (!S.repeat) break; j = 0; } if (seen.has(j)) break; }
      seen.add(j);
      out.push(j);
    }
    return out;
  }

  async _rmPlay() {
    const S = this.S, e = this._rmE(), tr = S.queue[S.idx];
    if (!e || !tr) return;
    const tok = (this._rmTok = (this._rmTok || 0) + 1);
    this._rm = { e, own: true, cid: "", win: null, last: null, pend: true };
    this._rmAsk = Date.now() + RM_ASK_MS;
    if (this._rmSt().state === "off" && this._rmHas(MP_ON)) {
      // Un récepteur Cast en veille met parfois plus de 10 s à lancer son appli : HA lève alors un délai dépassé
      // alors que l'appareil finit par s'allumer. Seul l'état fait foi, attendu jusqu'à 25 s.
      // Par le WebSocket et non hass.callService : celui-ci affiche le délai dépassé en bandeau d'erreur, alors qu'il est attendu ici.
      await this._hass.callWS({ type: "call_service", domain: "media_player", service: "turn_on", target: { entity_id: e } }).catch(() => {});
      for (let i = 0; i < 100 && this._rmSt()?.state === "off"; i++) await sleep(250);
      if (tok !== this._rmTok) return;
      if (this._rmSt()?.state === "off") { this._rm.own = this._rm.pend = false; this._toast(this._outName() + tx(" ne s'allume pas")); return; }
    }
    this._rm.pend = false;
    // Station : un seul flux, sans file ; un id Radio Browser laisse HA donner au lecteur l'URL qu'il sait jouer.
    if (tr.live) { if (this._hass?.services?.pyscript?.neon_media_chain) await this._chainCall({ op: "stop", entity_id: e }); if (tok !== this._rmTok) return; if (!(await this._rmCall("play_media", { media_content_id: this._rdRemoteId(tr), media_content_type: "music" }))) this._rm.own = false; return; }
    if (this._chainOk()) {
      const [order, args] = this._chainArgs();
      this._rmAsk = Date.now() + RM_ASK_MS;
      const r = await this._chainCall({ op: "start", entity_id: e, ...args });
      if (tok !== this._rmTok) return;
      if (!r.ok) { this._rm.own = false; return; }
      this._rm.chain = { sid: r.session, order };
      this._rmAsk = Date.now() + RM_ASK_MS;
      return;
    }
    const play = (t, enqueue) => this._rmCall("play_media", { media_content_id: t.id, media_content_type: "music", ...(enqueue ? { enqueue } : {}) });
    if (!this._rmHas(MP_ENQUEUE | MP_NEXT)) { if (!(await play(tr))) this._rm.own = false; return; }
    // File du lecteur : son aléatoire coupé, l'ordre est celui de la carte ; sa répétition aussi, sauf « un seul titre » qu'il boucle lui-même.
    const a = this._rmSt().attributes || {};
    if (a.shuffle) await this._rmCall("shuffle_set", { shuffle: false });
    const want = S.repeat === "one" && this._rmHas(MP_REPEAT) ? "one" : "off";
    if ((a.repeat || "off") !== want) await this._rmCall("repeat_set", { repeat: want });
    if (tok !== this._rmTok) return;
    if (!(await play(tr, "replace"))) { this._rm.own = false; return; }
    this._rm.win = [S.idx];
    await this._rmFill(tok);
  }

  // Complète la file du lecteur jusqu'à RM_WIN titres d'avance, un appel par titre (enqueue add).
  async _rmFill(tok) {
    const R = this._rm, S = this.S;
    if (!R?.win || this._rmFilling) return;
    this._rmFilling = true;
    try {
      const pos = num(this._rmSt()?.attributes?.queue_position, 1), want = pos - 1 + RM_WIN;
      for (const j of this._rmAhead(R.win[R.win.length - 1], Math.max(0, want - R.win.length))) {
        if (tok !== this._rmTok || this._rm !== R || !S.queue[j]) return;
        if (!(await this._rmCall("play_media", { media_content_id: S.queue[j].id, media_content_type: "music", enqueue: "add" }))) return;
        R.win.push(j);
      }
    } finally {
      this._rmFilling = false;
    }
  }

  _rmStep(d, auto) {
    const S = this.S, R = this._rm, a = this._rmSt()?.attributes || {};
    if (d < 0 && this._rmPos()[0] > 3 && this._rmHas(MP_SEEK)) { this._rmCall("media_seek", { seek_position: 0 }); return; }
    if (R.win) {
      const p = num(a.queue_position, 0);
      if (d > 0 && p && p < R.win.length) { this._rmCall("media_next_track"); return; }
      if (d < 0 && p > 1) { this._rmCall("media_previous_track"); return; }
    }
    const i = this._nextIdx(d, auto);
    if (i >= 0) this._playIdx(i);
  }

  // Carte retirée de la page (autre vue, panneau d'une page cachée) : HA ne lui passe plus hass.
  // Elle suit alors elle-même la sortie qu'elle pilote, sinon la fin du titre passerait inaperçue.
  _rmWatch() {
    const e = this._rmE(), conn = this._hass?.connection;
    if (this._rmSub || !e || !this._rmOwn() || !conn) return;
    const sub = { e };
    // Connexion suspendue : la promesse attend son retour, l'abonnement est rétabli à chaque reconnexion.
    sub.p = conn.subscribeMessage((m) => this._rmFeed(sub, m), { type: "subscribe_entities", entity_ids: [e] });
    sub.p.catch(() => { if (this._rmSub === sub) this._rmSub = null; });
    this._rmSub = sub;
  }

  _rmUnwatch() {
    const sub = this._rmSub;
    if (!sub) return;
    this._rmSub = null;
    sub.p.then((u) => u()).catch(() => {});
  }

  // Messages compressés de subscribe_entities : a = état complet, c = changements (+ ajouts, - attributs retirés), r = supprimée.
  _rmFeed(sub, m) {
    if (this._rmSub !== sub) return;
    if (this.isConnected) { this._rmUnwatch(); return; }
    const e = sub.e, h = this._hass, a = m.a?.[e], c = m.c?.[e];
    let st = h.states[e];
    if (m.r?.includes(e)) { this._rmUnwatch(); return; }
    if (a) st = { entity_id: e, state: a.s, attributes: a.a || {} };
    else if (c && st) {
      st = { ...st, attributes: { ...st.attributes } };
      if (c["+"]) { if ("s" in c["+"]) st.state = c["+"].s; Object.assign(st.attributes, c["+"].a || {}); }
      for (const k of c["-"]?.a || []) delete st.attributes[k];
    } else return;
    this._hass = { ...h, states: { ...h.states, [e]: st } };
    this._syncRemote();
    if (!this._rmOwn()) this._rmUnwatch();
  }

  // Suit le lecteur : titre en cours (file du lecteur), fin de titre (titre par titre), perte de la main.
  _syncRemote() {
    const e = this._rmE();
    if (!e) return;
    const S = this.S, st = this._hass.states[e], a = st.attributes || {}, R = this._rm;
    // Avec HA qui enchaîne, son capteur annonce le titre suivant ou la fin de la liste sans que le lecteur bouge encore.
    const key = [e, st.state, a.media_content_id, a.queue_position, a.queue_size, a.volume_level, a.media_position_updated_at,
      R?.chain ? this._hass.states[CHAIN_SENSOR]?.last_updated : ""].join("|");
    if (key === this._rmKey) return;
    this._rmKey = key;
    if (Number.isFinite(a.volume_level) && Date.now() > (this._volLock || 0)) this._setVol(a.volume_level * 100, false);
    if (R?.own && R.e === e) {
      const busy = Date.now() < (this._rmAsk || 0) || this._rmFilling;
      const prev = R.last;
      if (st.state === "playing") R.last = { pos: num(a.media_position, 0), at: Date.parse(a.media_position_updated_at || "") || Date.now(), dur: num(a.media_duration, 0) };
      if (R.win) {
        const p = num(a.queue_position, 0);
        // Une file remplacée ailleurs (appli Sonos, Spotify) n'a plus la taille de la nôtre.
        if (!busy && a.queue_size !== undefined && a.queue_size !== R.win.length) R.own = false;
        else if (p && R.win[p - 1] !== undefined && R.win[p - 1] !== S.idx) { S.idx = R.win[p - 1]; this._showTrack(); }
        if (R.own && !busy && st.state === "playing" && p && R.win.length - p < RM_WIN / 3) this._rmFill(this._rmTok);
      } else if (R.chain) {
        // HA enchaîne : la carte affiche le titre qu'il annonce ; chaîne finie ou reprise par un autre appareil = main perdue.
        const ch = this._hass.states[CHAIN_SENSOR]?.attributes?.chains?.[e];
        if (ch && ch.session === R.chain.sid) {
          // Par l'id que HA joue : après un update, le capteur peut arriver avant la réponse qui remplace R.chain.order.
          if (S.queue[S.idx]?.id !== ch.track) {
            let j = R.chain.order[ch.pos];
            if (S.queue[j]?.id !== ch.track) j = S.queue.findIndex((t) => t.id === ch.track);
            if (j >= 0 && S.queue[j]) { S.idx = j; this._showTrack(); }
          }
        } else if (!busy || ch?.session > R.chain.sid) R.own = false; // sessions croissantes : une plus récente vient d'un autre appareil, sans attendre la fin du délai
      } else if (!busy) {
        if (st.state === "playing" && !R.cid) R.cid = a.media_content_id || "-";
        else if (R.cid && a.media_content_id && a.media_content_id !== R.cid) R.own = false;
        // Fin du titre : jugée sur la dernière position connue en lecture, l'état d'arrêt la remet souvent à 0.
        // Éteint ou injoignable = geste de quelqu'un : on n'enchaîne pas.
        // Un direct n'a pas de fin : son arrêt vient d'un geste, la station suivante ne part pas seule.
        if (R.own && prev && !S.queue[S.idx]?.live && st.state !== "playing" && !["off", "unavailable", "unknown"].includes(st.state)) {
          const at = prev.pos + (Date.now() - prev.at) / 1000;
          if (st.state === "idle" || (prev.dur && at >= prev.dur - 4)) { R.last = null; this._step(1, true); }
        }
      }
      // Hors lecture, la position ne court plus : la garder ferait compter une pause comme une fin de titre.
      if (st.state !== "playing") R.last = null;
    }
    this._showSource();
  }

  /* ── page Sorties ── */
  _outs() {
    const st = this._hass?.states || {};
    return this._cfg.outputs.length ? this._cfg.outputs : OUT_DFLT.filter((e) => st[e]);
  }

  _sinkId() {
    try { return localStorage.getItem(TAG + ".sink") || ""; } catch (e) { return ""; }
  }

  async _applySink() {
    const id = this._sinkId();
    try {
      if (SINK && this._actx) await this._actx.setSinkId(id);
      if (this._auDirect?.setSinkId) await this._auDirect.setSinkId(id);
    } catch (e) {
      this._toast(tx("Sortie audio indisponible : ") + (e.message || e));
    }
  }

  _outName() {
    const S = this.S;
    if (S.src === "spotify") return this._spState()?.attributes?.source || "Spotify Connect";
    const e = this._rmE();
    if (e) return this._hass.states[e].attributes?.friendly_name || e;
    const d = this._sinkId() && this._devs?.find((x) => x.deviceId === this._sinkId());
    return d?.label || tx("Navigateur");
  }

  _outOpen() {
    this.$(".sphead .kicker").textContent = tx("Sorties");
    this.$(".spt").textContent = tx("Où sort le son");
    this.$('[data-a="spup"]').hidden = this.$('[data-a="spall"]').hidden = true;
    this.$(".spsort").innerHTML = this.$(".plnav").innerHTML = "";
    this.$(".plq").hidden = true;
    this.$(".spg").classList.remove("virt");
    this._outKey = null;
    this._outRender();
    if (SINK) this._outDevs(false);
  }

  // Sans accès au micro, Chrome masque les noms des sorties : on ne le demande qu'au geste.
  async _outDevs(ask) {
    const md = navigator.mediaDevices;
    if (!md?.enumerateDevices) return;
    if (ask) {
      try { (await md.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); }
      catch (e) { this._toast(tx("Accès refusé : noms des sorties indisponibles")); }
    }
    try { this._devs = (await md.enumerateDevices()).filter((d) => d.kind === "audiooutput" && d.deviceId !== "communications"); }
    catch (e) { this._devs = []; }
    this._outKey = null;
    if (this.S.page === "out") this._outRender();
  }

  _outRender() {
    if (this.S.page !== "out") return;
    const S = this.S, st = this._hass?.states || {}, sp = this._spState(), outs = this._outs();
    const key = JSON.stringify([S.src, S.out, this._sinkId(), this._devs?.map((d) => d.deviceId + d.label), outs.map((e) => st[e]?.state + st[e]?.attributes?.friendly_name),
      sp?.attributes?.source, sp?.attributes?.source_list]);
    if (key === this._outKey) return;
    this._outKey = key;
    const row = (a, o, ic, name, sub, cur, off) => '<button class="spi' + (cur ? " cur" : "") + '" data-a="' + a + '" data-o="' + esc(o) + '"' + (off ? " disabled" : "") +
      '><span class="art">' + svg(ic) + '</span><span class="nm">' + esc(name) + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span></button>";
    const ST = { playing: "en lecture", paused: "en pause", idle: "en attente", off: "éteint", on: "allumé", unavailable: "injoignable", buffering: "chargement" };
    const mp3 = S.src !== "spotify", loc = !S.out;
    let h = '<p class="sph">' + tx("Ce navigateur") + '</p>';
    const devs = (this._devs || []).filter((d) => d.deviceId && d.deviceId !== "default"), sink = this._sinkId();
    h += row("outbr", "", "out", tx("Sortie par défaut"), SINK ? tx("celle du système") : tx("AirPlay ou réglages de l'appareil pour changer"), loc && !sink, false);
    devs.forEach((d, i) => { h += row("outbr", d.deviceId, "out", d.label || tx("Sortie audio ") + (i + 1), "", loc && sink === d.deviceId, false); });
    if (SINK && (!this._devs || devs.some((d) => !d.label) || !devs.length)) h += row("outlist", "", "out", tx("Lister les sorties"), tx("demande l'accès au micro une fois, pour leurs noms"), false, false);
    h += '<p class="sph">' + tx("Lecteurs de la maison · MP3") + '</p>';
    if (!outs.length) h += '<p class="spmsg">' + tx("Aucun lecteur : option outputs de la carte") + '</p>';
    for (const e of outs) {
      const s = st[e], q = s && (num(s.attributes?.supported_features, 0) & MP_ENQUEUE);
      h += row("outrm", e, "volup", s?.attributes?.friendly_name || e, s ? (tx(Object.hasOwn(ST, s.state) ? ST[s.state] : null) || s.state) + (q ? tx(" · enchaîne seul") : tx(" · enchaîné par la carte")) : tx("introuvable"),
        S.out === e, !s || s.state === "unavailable");
    }
    h += '<p class="sph">Spotify Connect</p>';
    const L = sp?.attributes?.source_list || [];
    if (!this._cfg.entity) h += '<p class="spmsg">' + tx("Lecteur Spotify non réglé") + '</p>';
    else if (!L.length) h += '<p class="spmsg">' + tx("Aucun appareil Spotify Connect") + '</p>';
    for (const n of L) h += row("outsp", n, "spotify", n, "", sp.attributes.source === n, false);
    const g = this.$(".spg"), y = g.scrollTop;
    g.classList.add("rows");
    g.classList.toggle("dim", !mp3);
    g.innerHTML = h;
    g.scrollTop = y;
  }

  async _outAct(a, o) {
    const S = this.S;
    if (a === "outlist") { this._outDevs(true); return; }
    if (a === "outsp") {
      if (!this._cfg.entity) { this._toast(tx("Lecteur Spotify non réglé")); return; }
      this._toast(tx("Spotify sur ") + o);
      await this._call("select_source", { source: o });
      return;
    }
    const from = this._rmE(), was = S.src !== "spotify" && (from ? this._rmPlaying() : this._playing());
    if (a === "outbr") {
      if (from && this._rmPlaying()) this._rmHalt();
      try { if (o) localStorage.setItem(TAG + ".sink", o); else localStorage.removeItem(TAG + ".sink"); } catch (e) { /* stockage bloqué */ }
      S.out = "";
      this._chainStop();
      this._rm = null;
      for (const x of [this._auWA, this._auWA2, this._auDirect]) if (x) x.volume = S.vol / 100;
      this._applySink();
    } else if (a === "outrm") {
      if (from === o) return;
      if (from && this._rmPlaying()) this._rmHalt();
      if (this._rdLive()) this._rdStop(); else this._audio?.pause();
      S.out = o;
      this._chainStop();
      this._rm = null;
      this._rmKey = null;
      // On lit le volume de l'ampli, on ne lui impose pas celui de la carte.
      const v = this._hass?.states?.[o]?.attributes?.volume_level;
      if (Number.isFinite(v)) this._setVol(v * 100, false);
    }
    this._playSave();
    this._outKey = null;
    this._showSource();
    this._outRender();
    if (S.src === "spotify") this._toast(tx("Sortie des MP3 : ") + (S.out ? this._hass.states[S.out]?.attributes?.friendly_name || S.out : tx("ce navigateur")) + tx(" (Spotify garde son appareil)"));
    else if (was && S.queue[S.idx]) this._playIdx(S.idx);
  }

  /* ── page Réglages : surcharges propres à cet appareil ── */
  _setLoad() {
    let o;
    try { o = JSON.parse(localStorage.getItem(TAG + ".set") || "{}"); } catch (e) { o = this._setMem; }
    const r = {};
    if (!o || typeof o !== "object") return r;
    for (const k of SET_KEYS) {
      if (k === "theme" ? THEMES.includes(o[k]) : k === "font" ? FONT_IDS.includes(o[k]) : k === "news_url" ? typeof o[k] === "string" : Number.isFinite(o[k])) r[k] = o[k];
    }
    return r;
  }

  _setCount(ov) {
    const n = Object.keys(ov).length;
    return n ? n + (n > 1 ? tx(" réglages faits ici, prioritaires") : tx(" réglage fait ici, prioritaire")) + tx(" sur ceux de l'éditeur") : tx("aucun réglage propre à cet appareil");
  }

  _setPut(k, v) {
    const o = this._setLoad();
    if (k === null) for (const x of Object.keys(o)) delete o[x];
    else if (typeof k === "object") Object.assign(o, k);
    else if (v === undefined) delete o[k];
    else o[k] = v;
    this._setMem = o;
    try {
      if (Object.keys(o).length) localStorage.setItem(TAG + ".set", JSON.stringify(o));
      else localStorage.removeItem(TAG + ".set");
    } catch (e) { /* stockage bloqué : réglage gardé jusqu'au rechargement */ }
    this.setConfig(this._cfgRaw);
    this._showSource();
  }

  _setOpen() {
    this.$(".sphead .kicker").textContent = tx("Réglages");
    this.$(".spt").textContent = tx("Cet appareil");
    this.$('[data-a="spup"]').hidden = this.$('[data-a="spall"]').hidden = true;
    this.$(".spsort").innerHTML = this.$(".plnav").innerHTML = "";
    this.$(".plq").hidden = true;
    const g = this.$(".spg");
    g.classList.remove("virt", "dim");
    g.classList.add("rows");
    g.scrollTop = 0;
    this._setRender();
  }

  _setRender() {
    if (this.S.page !== "set") return;
    const c = this._cfg, ov = this._setLoad(), S = this.S, n = Object.keys(ov).length;
    const mod = (k) => (k in ov ? " mod" : "");
    const rst = (k, keep) => (keep || k in ov ? '<button class="chip rst"' + (k in ov ? "" : " hidden") + ' data-a="setrst" data-o="' + k + '" title="' + tx("Revenir à la valeur de la carte") + '" aria-label="' + tx("Revenir à la valeur de la carte") + '">↺</button>' : "");
    const sl = (k) => {
      const [l0, fmt] = SET_UI[k], lab = tx(l0), [lo, hi, step] = RANGES[k];
      return '<div class="setr' + mod(k) + (k === "hue" || k === "hue2" ? " " + k : "") + '"><span class="nm">' + lab + "<small>" + fmt(c[k]) + "</small></span>" +
        '<input type="range" data-k="' + k + '" min="' + lo + '" max="' + hi + '" step="' + step + '" value="' + c[k] + '" aria-label="' + lab + '">' + rst(k) + "</div>";
    };
    const btn = (a, ic, name, sub, off) => '<button class="spi" data-a="' + a + '"' + (off ? " disabled" : "") + '><span class="art">' + ic +
      '</span><span class="nm">' + esc(name) + "<small>" + esc(sub) + "</small></span></button>";
    let h = '<p class="sph">' + tx("Façade") + '</p><div class="setr' + mod("theme") + '"><span class="nm">' + tx("Thème") + '<small>' + cap(c.theme) + '</small></span><span class="setc">' +
      THEMES.map((t) => '<button class="chip' + (c.theme === t ? " on" : "") + '" data-a="setth" data-o="' + t + '">' + cap(t) + "</button>").join("") + "</span>" + rst("theme") + "</div>";
    const sw = (a, b) => { const [A, A2] = accCols(a, b, c.vivid); return '<i class="sw" style="background:linear-gradient(90deg,' + rgbs(A) + "," + rgbs(A2) + ')"></i>'; };
    const ht = c.palette_ha ? [c.hue, c.hue2] : this._haHues(), pon = (p) => !c.palette_ha && p[1] === c.hue && p[2] === c.hue2;
    h += '<p class="sph">' + tx("Couleurs") + '</p><div class="setr"><span class="nm">' + tx("Palette") + '<small>' + (c.palette_ha ? tx("Thème HA") : tx(PALETTES.find(pon)?.[0] || "Personnalisée")) +
      '</small></span><span class="setc"><button class="chip pal' + (c.palette_ha ? " on" : "") + '" data-a="setpalha"' + (ht ? "" : " disabled") +
      ' title="' + tx("Teintes de la couleur principale et de la couleur d'accent du thème Home Assistant") + '">' + (ht ? sw(ht[0], ht[1]) : "") + tx("Thème HA") + "</button>" +
      PALETTES.map((p, i) => '<button class="chip pal' + (pon(p) ? " on" : "") + '" data-a="setpal" data-o="' + i + '">' +
      sw(p[1], p[2]) + tx(p[0]) + "</button>").join("") + "</span></div>" + ["hue", "hue2", "vivid"].map(sl).join("");
    FONTS.forEach(fontLoad);
    h += '<p class="sph">' + tx("Écran") + '</p><div class="setr' + mod("font") + '"><span class="nm">' + tx("Police") + '<small>' + tx(FONTS.find((f) => f[0] === c.font)[1]) +
      '</small></span><span class="setc">' + FONTS.map((f) => '<button class="chip' + (c.font === f[0] ? " on" : "") + '" data-a="setfont" data-o="' + f[0] +
      '" style="font-family:' + esc(fontStack(f)) + '">' + tx(f[1]) + "</button>").join("") + "</span>" + rst("font") + "</div>" + ["glow", "glass", "blur", "aurora", "fond", "text", "tiles_hide", "sleep_after"].map(sl).join("");
    h += '<p class="sph">' + tx("Veille") + '</p><div class="setr' + mod("news_url") + '"><span class="nm">' + tx("Titres (flux RSS)") + "<small>" + esc(this._newsInfo()) +
      '</small></span><input class="nwu" type="text" inputmode="url" data-k="news_url" maxlength="500" spellcheck="false" autocomplete="off" autocapitalize="off" value="' + esc(c.news_url) +
      '" placeholder="' + tx("adresses des flux (espace entre deux), vide = l'heure seule") + '" aria-label="' + tx("Titres (flux RSS)") + '"><button class="chip" data-a="setnews">OK</button>' + rst("news_url", true) + "</div>";
    h += '<p class="sph">' + tx("Son") + '</p>' + sl("crossfade");
    const gOk = !!this._hass?.services?.pyscript?.neon_media_gain, slOk = this._slOk(), slT = this._slTxt(), F = slT && this._slFor;
    h += '<div class="setr' + mod("level") + '"><span class="nm">' + tx("Volume égal") + "<small>" + tx(!gOk ? "service pyscript.neon_media_gain absent" : c.level ? "entre les morceaux, son de cet appareil seulement" : "coupé · son de cet appareil seulement") +
      '</small></span><span class="setc">' + [[0, "coupé"], [1, "actif"]].map(([v, l]) => '<button class="chip' + (+c.level === v ? " on" : "") + '" data-a="setlv" data-o="' + v + '"' + (gOk ? "" : " disabled") + ">" + tx(l) + "</button>").join("") + "</span>" + rst("level") + "</div>";
    h += '<div class="setr slr"><span class="nm">' + tx("Minuterie") + "<small>" + (slOk ? esc(slT) || tx("coupée") : tx("service pyscript.neon_media_sleep absent")) + '</small></span><span class="setc">' +
      [0, ...SLEEP_MIN].map((m) => '<button class="chip' + ((m ? F?.min === m : !slT) ? " on" : "") + '" data-a="setsl" data-o="' + m + '"' + (slOk ? "" : " disabled") + ">" + (m ? m + " min" : tx("non")) + "</button>").join("") + "</span></div>";
    const lib = S.libs.mp3;
    h += '<p class="sph">' + tx("Bibliothèque") + '</p>' + btn("setlib", svg(TILES.find((t) => t.id === "mp3").ic), tx("Relire le dossier MP3"),
      S.loading === "mp3" ? tx("Lecture en cours…") : lib ? lib.tracks.length.toLocaleString(LOC()) + tx(" titres") + (lib.indexed ? tx(" · index du ") + lib.indexed : "") : tx("régénère l'index côté HA puis le relit"), !!S.loading);
    h += '<p class="sph">' + tx("Cet appareil") + '</p>' + btn("setall", svg("back"), tx("Revenir aux réglages de la carte"),
      this._setCount(ov), !n);
    h += '<p class="setv">' + TAG + " " + VERSION + "</p>";
    const g = this.$(".spg"), y = g.scrollTop, a = this._root.activeElement, f = a?.dataset?.k, typed = a?.matches?.(".nwu") ? a.value : null;
    g.innerHTML = h;
    g.scrollTop = y;
    if (typed !== null) g.querySelector(".nwu").value = typed; // saisie en cours
    if (f) g.querySelector('input[data-k="' + f + '"]')?.focus();
  }

  // Teintes de --primary-color et --accent-color du theme actif ; null si le theme n'en donne pas de coloree.
  // Une sonde resout la couleur (hex, rgb, var() en chaine) comme le navigateur la rend.
  _haHues() {
    const p = this._haP();
    const hueOf = (v) => {
      p.style.color = "var(" + v + ", transparent)";
      const m = getComputedStyle(p).color.match(/[\d.]+/g);
      if (!m || (m.length > 3 && +m[3] === 0)) return null;
      const [r, g, b] = m.slice(0, 3).map((x) => x / 255), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
      if (d < 0.08) return null;
      const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return Math.round((h * 60 + 360) % 360);
    };
    const a = hueOf("--primary-color");
    if (a === null) return null;
    const b = hueOf("--accent-color");
    return [a, b === null || b === a ? (a + 55) % 360 : b];
  }

  _haP() {
    if (!this._haProbe) { this._haProbe = document.createElement("i"); this._haProbe.style.display = "none"; this._root.appendChild(this._haProbe); }
    return this._haProbe;
  }

  // --primary-text-color du theme en "r g b" ; null si elle serait illisible sur la facade sombre (theme clair).
  _haInk() {
    const p = this._haP();
    p.style.color = "var(--primary-text-color, transparent)";
    const m = getComputedStyle(p).color.match(/[\d.]+/g);
    if (!m || (m.length > 3 && +m[3] === 0)) return null;
    const [r, g, b] = m.slice(0, 3).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.6 ? null : r + " " + g + " " + b;
  }

  _setAct(a, o) {
    if (a === "setnews") { this._newsSet(this.$(".spg .nwu").value); return; }
    if (a === "setgo") { this._page("set"); this.$(".slr")?.scrollIntoView({ block: "center" }); return; }
    if (a === "setsl") { this._slSet(+o || 0); return; }
    if (a === "setlv") this._setPut("level", +o ? 1 : 0);
    else if (a === "setth" && THEMES.includes(o)) this._setPut("theme", o);
    else if (a === "setfont" && FONT_IDS.includes(o)) this._setPut("font", o);
    else if (a === "setpal" && PALETTES[+o]) this._setPut({ hue: PALETTES[+o][1], hue2: PALETTES[+o][2], palette_ha: 0 });
    else if (a === "setpalha") this._setPut({ palette_ha: 1 });
    else if (a === "setrst" && SET_KEYS.includes(o)) this._setPut(o, undefined);
    else if (a === "setall") { this._setPut(null); this._toast(tx("Réglages de la carte rétablis")); }
    else if (a === "setlib") this._refreshLib().then(() => this._setRender());
    if (a === "setlv" || a === "setrst" || a === "setall") {
      if (this._audio) this._lvSet(this._audio, this.S.queue[this.S.idx], 0.5);
      this._lvAhead();
    }
    this._setRender();
  }

  /* ── Spotify via le media_player ── */
  _spState() {
    return this._cfg?.entity ? this._hass?.states?.[this._cfg.entity] : null;
  }

  _call(service, data = {}) {
    if (!this._hass || !this._cfg.entity) return Promise.resolve();
    return this._hass.callService("media_player", service, { entity_id: this._cfg.entity, ...data })
      .catch((e) => this._toast("Spotify : " + (e.message || e)));
  }

  async _spPlayPause() {
    const st = this._spState();
    if (!st) { this._toast(tx("Lecteur Spotify introuvable")); return; }
    if (st.state === "playing") { this._call("media_pause"); return; }
    if (await this._spWake(SP_PLAY)) this._call("media_play");
  }

  // Réveil au geste seulement : transfert vers l'appareil réglé, sinon le premier connu de Spotify Connect.
  // Le transfert ne lance pas la lecture ; il rend à l'entité ses fonctions (parcours, play_media…).
  async _spWake(bit) {
    const has = () => (num(this._spState()?.attributes?.supported_features, 0) & bit) === bit;
    if (has()) return true;
    const st = this._spState();
    if (!st) { this._toast(tx("Lecteur Spotify introuvable")); return false; }
    const dev = this._cfg.source || st.attributes?.source_list?.[0];
    if (!dev) { this._toast(tx("Aucun appareil Spotify Connect")); return false; }
    this._toast(tx("Réveil de Spotify sur ") + dev + "…");
    await this._call("select_source", { source: dev });
    for (let i = 0; i < 40 && !has(); i++) await sleep(250);
    if (!has()) this._toast(tx("Spotify ne répond pas sur ") + dev);
    return has();
  }

  /* ── page Spotify : arbre browse_media de l'intégration, niveaux déjà vus gardés en pile ── */
  _spOpen() {
    this.$(".sphead .kicker").textContent = "Spotify";
    this.$('[data-a="spup"]').textContent = tx("‹ Précédent");
    this.$(".spsort").innerHTML = this.$(".plnav").innerHTML = "";
    this.$(".plq").hidden = true;
    this.$(".spg").classList.remove("virt");
    this._spNav ||= [];
    this._spRender();
    if (!this._spNode) this._spBrowse(null);
  }

  async _spBrowse(item) {
    const tok = (this._spTok = (this._spTok || 0) + 1), g = this.$(".spg");
    g.innerHTML = '<p class="spmsg">' + tx("Chargement…") + '</p>';
    let r = null;
    try {
      if (await this._spWake(SP_BROWSE))
        r = await this._hass.callWS({ type: "media_player/browse_media", entity_id: this._cfg.entity,
          ...(item ? { media_content_type: item.media_content_type, media_content_id: item.media_content_id } : {}) });
    } catch (e) {
      this._toast("Spotify : " + (e.message || e));
    }
    if (tok !== this._spTok || this.S.page !== "spotify") return;
    if (r) {
      if (item) this._spNav.push(this._spNode);
      this._spNode = r;
    }
    this._spRender();
  }

  _spUp() {
    if (!this._spNav?.length) return;
    this._spTok = (this._spTok || 0) + 1; // un chargement en cours ne doit plus remplacer ce niveau
    this._spNode = this._spNav.pop();
    this._spRender();
  }

  _spPick(i) {
    const c = this._spNode?.children?.[i];
    if (!c) return;
    if (c.can_expand) this._spBrowse(c);
    else if (c.can_play) this._spPlay(c);
  }

  async _spPlay(c) {
    if (!c?.can_play || !(await this._spWake(SP_PLAY_MEDIA))) return;
    await this._call("play_media", { media_content_id: c.media_content_id, media_content_type: c.media_content_type });
    this._toast(tx("Lecture : ") + c.title);
    this._page("home");
  }

  // Capteur dont l'état est un lien spotify: (album_entity).
  _spDisc() {
    const s = this._hass?.states ?? {};
    const id = this._cfg.album_entity || "";
    const st = id ? s[id] : null;
    return st && /^spotify:(album|playlist|artist|track):/.test(st.state) ? st : null;
  }

  _spPlayDisc() {
    const st = this._spDisc();
    if (st) this._spPlay({ can_play: true, media_content_id: st.state, media_content_type: st.state.split(":")[1], title: st.attributes.album || st.state });
  }

  _spRender() {
    const n = this._spNode, root = !this._spNav?.length, g = this.$(".spg");
    const rows = !root && n?.children_media_class === "track";
    this.$(".spt").textContent = root ? tx("Bibliothèque") : n.title;
    this.$('[data-a="spup"]').hidden = root;
    this.$('[data-a="spall"]').hidden = root || !n?.can_play;
    const img = (u) => '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="' + esc(this._abs(u)) + '">';
    let h = "";
    if (n && root) {
      const d = this._spDisc(), a = d?.attributes ?? {};
      if (d) h += '<button class="spi disc" data-a="disc"><span class="art">' + (a.cover ? img(a.cover) : svg("spotify")) + '</span><span class="nm"><small class="k">' + tx("Disque du jour") + '</small>' +
        esc(a.album || a.record || d.state) + "<small>" + esc(a.artist || "") + "</small></span></button>";
    }
    h += (n?.children ?? []).slice(0, SP_MAX).map((c, i) => {
      const art = c.thumbnail ? img(c.thumbnail) : rows ? "" : svg(root ? "lists" : "spotify");
      return '<button class="spi" data-sp="' + i + '">' + (rows ? '<span class="no">' + (i + 1) + "</span>" : "") +
        (art ? '<span class="art">' + art + "</span>" : "") + '<span class="nm">' + esc(root ? (isFr() && Object.hasOwn(SP_LABEL, c.media_content_type) && SP_LABEL[c.media_content_type]) || c.title : c.title) + "</span></button>";
    }).join("");
    g.classList.toggle("rows", rows);
    g.innerHTML = h || '<p class="spmsg">' + (n ? tx("Rien ici") : tx("Spotify indisponible")) + "</p>";
    g.scrollTop = 0;
  }

  /* ── page Radio : favoris (pyscript.neon_media_playlists, sinon ce navigateur), recherche et parcours par api.radio-browser.info ── */
  // Parcours par l'API publique, triée par écoutes et sans flux morts : les dossiers de l'intégration HA sont triés
  // par nom (2 800 stations FR, 594 langues dont du bruit) ; l'intégration ne sert qu'à l'id envoyé à Sonos.
  _rdHA() { return !!this._hass?.config?.components?.includes("radio_browser"); }
  _rdOwn() { return (this.S.queueOf || "").split(":")[0] === "radio"; }
  _rdLive() { const S = this.S; return !!S.queue[S.idx]?.live; }

  _rdKeep(tr) {
    this._rdL = { id: tr.id, url: tr.url || "", title: tr.title, sub: tr.sub || "", thumb: tr.thumb || "", hls: !!tr.hls, live: true };
    try { localStorage.setItem(TAG + ".radio", JSON.stringify(this._rdL)); } catch (e) { /* stockage bloqué */ }
  }
  _rdLast() {
    if (this._rdL === undefined) {
      this._rdL = null;
      try { const v = JSON.parse(localStorage.getItem(TAG + ".radio") || "null"); if (v && (v.url || v.id) && v.title) this._rdL = { ...v, hls: v.hls ?? rdHls(v.url), live: true }; } catch (e) { /* stockage bloqué */ }
    }
    return this._rdL || this._rdFavs()[0] || null;
  }
  _rdLocal() {
    try { const v = JSON.parse(localStorage.getItem(TAG + ".radios") || "null"); return Array.isArray(v) ? v.filter((x) => x?.title && (x.url || x.id)).map((x) => ({ ...x, hls: x.hls ?? rdHls(x.url), live: true })) : null; }
    catch (e) { return null; }
  }
  _rdFavs() {
    if (this._rdF) return this._rdF.items;
    if (this._rdLoc === undefined) this._rdLoc = this._rdLocal(); // null = rien dans ce navigateur
    return this._rdLoc ?? DEFAULT_RADIOS;
  }

  // Favoris lus côté HA (null = jamais enregistrés : ceux de ce navigateur, sinon ceux d'origine).
  _rdFSet(v) {
    this._rdF = v && Array.isArray(v.items) ? { rev: v.rev ?? null, items: v.items.map(rdRow).filter(Boolean) }
      : { rev: null, items: this._rdLocal() ?? DEFAULT_RADIOS.map((x) => ({ ...x })) };
    if (this.S.page === "radio") this._rdRender(true);
    this._showSource();
  }
  async _rdFavLoad() {
    if (!this._plSvc()) return;
    const tok = (this._rdFTok = (this._rdFTok || 0) + 1);
    // Écriture en cours d'abord : le serveur ne garantit pas l'ordre, la lecture rendrait la version d'avant le geste.
    await this._rdSave;
    if (tok !== this._rdFTok) return;
    let r;
    try { r = await this._plCall({ op: "radios_get" }); } catch (e) { console.warn(TAG + ": favoris radio", e); return; }
    if (tok !== this._rdFTok || !("radios" in r)) return;
    this._rdFSet(r.radios);
  }
  // Écritures enchaînées : chacune part avec la rev rendue par la précédente ; un conflit recharge la version en place.
  _rdFavSave() {
    this._rdFTok = (this._rdFTok || 0) + 1; // un chargement en vol n'écrase plus ce geste
    if (!this._plSvc()) {
      try { localStorage.setItem(TAG + ".radios", JSON.stringify(this._rdFavs().map(({ id, url, title, sub, thumb, hls }) => ({ id, url, title, sub, thumb, hls: !!hls })))); }
      catch (e) { this._toast(tx("Favoris non enregistrés : ") + (e.message || e)); }
      return;
    }
    this._rdSave = (this._rdSave || Promise.resolve()).then(async () => {
      const F = this._rdF;
      if (!F) return;
      try {
        const r = await this._plCall({ op: "radios_put", radios: { rev: F.rev, items: F.items.map((x) => [x.id, x.url || "", x.title, x.sub || "", x.thumb || ""]) } });
        if (r.ok) { if (this._rdF === F) F.rev = r.radios?.rev ?? F.rev; return; }
        if ("radios" in r) { this._rdFSet(r.radios); this._toast(tx("Favoris modifiés ailleurs : rechargés, refaites le geste")); }
        else this._toast(tx("Favoris non enregistrés : ") + (r.error || "?"));
      } catch (e) { this._toast(tx("Favoris non enregistrés : ") + (e.message || e)); }
    });
  }

  async _rdGet(path, p) {
    const r = await fetch(RB_API + path + "?" + new URLSearchParams(p),
      { referrerPolicy: "no-referrer", ...(AbortSignal.timeout ? { signal: AbortSignal.timeout(10000) } : {}) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error(tx("format inattendu"));
    return j;
  }
  _rdFromApi(s) {
    const url = String(s?.url_resolved || s?.url || "").trim();
    if (!/^https?:\/\//i.test(url) || !s.stationuuid) return null;
    const fav = String(s.favicon || "").trim(), codec = s.codec && s.codec !== "UNKNOWN" ? s.codec : "";
    return { id: this._rdHA() ? RB + "/" + s.stationuuid : url, uuid: s.stationuuid, url, title: String(s.name || "").trim() || url,
      sub: [s.countrycode, codec, s.bitrate ? s.bitrate + " kb/s" : ""].filter(Boolean).join(" · "),
      thumb: /^https?:\/\//i.test(fav) ? fav : "", hls: s.hls === 1 || rdHls(url), live: true };
  }
  // Noms de langue et de pays traduits par le navigateur ; l'API ne donne qu'un nom anglais.
  _rdName(type, code, dflt) {
    try {
      const D = ((this._rdDN ||= {})[type + LOC()] ||= new Intl.DisplayNames([LOC()], { type }));
      const n = code && D.of(code);
      if (n && n.toLowerCase() !== String(code).toLowerCase()) return cap(n);
    } catch (e) { /* code inconnu ou Intl.DisplayNames absent */ }
    return cap(String(dflt || code || ""));
  }
  _rdRoot() {
    const cc = String(this._hass?.config?.country || "").toUpperCase();
    return [
      ...(/^[A-Z]{2}$/.test(cc) ? [{ folder: true, k: "cc:" + cc, title: tx("Près de chez vous"), sub: this._rdName("region", cc), thumb: RD_FLAG(cc) }] : []),
      { folder: true, k: "top", title: tx("Populaires") },
      { folder: true, k: "tags", title: tx("Genres") },
      { folder: true, k: "langs", title: tx("Langues") },
      { folder: true, k: "ctry", title: tx("Pays") },
    ];
  }
  // Listes de l'API gardées pour la séance : remonter ou revenir dans un dossier ne refait aucun appel.
  async _rdLoad(k) {
    const C = (this._rdC ||= new Map());
    if (C.has(k)) return C.get(k);
    const st = async (p) => (await this._rdGet("stations/search", { ...p, hidebroken: "true", order: "clickcount", reverse: "true", limit: SP_MAX }))
      .map((s) => this._rdFromApi(s)).filter(Boolean);
    const n = (c) => Number(c?.stationcount) || 0, cnt = (c) => n(c).toLocaleString(LOC()) + " stations";
    const byT = (a, b) => COLL.compare(a.title, b.title);
    let items;
    if (k === "top") items = await st({});
    else if (k.startsWith("cc:")) items = await st({ countrycode: k.slice(3) });
    else if (k.startsWith("tag:")) items = await st({ tag: k.slice(4), tagExact: "true" });
    else if (k.startsWith("lang:")) items = await st({ language: k.slice(5), languageExact: "true" });
    else if (k === "ctry") items = (await this._rdGet("countries", { hidebroken: "true" }))
      .filter((c) => /^[a-z]{2}$/i.test(c?.iso_3166_1 || "") && n(c) > 0)
      .map((c) => { const cc = c.iso_3166_1.toUpperCase(); return { folder: true, k: "cc:" + cc, title: this._rdName("region", cc, c.name), sub: cnt(c), thumb: RD_FLAG(cc) }; }).sort(byT);
    else {
      const lang = k === "langs";
      items = (await this._rdGet(lang ? "languages" : "tags", { order: "stationcount", reverse: "true", hidebroken: "true", limit: 100 }))
        .filter((c) => c?.name && n(c) > 0)
        .map((c) => ({ folder: true, k: (lang ? "lang:" : "tag:") + c.name, title: lang ? this._rdName("language", c.iso_639, c.name) : cap(c.name), sub: cnt(c) })).sort(byT);
    }
    C.set(k, items);
    return items;
  }

  _rdOpen() {
    this.$(".sphead .kicker").textContent = tx("Radio");
    this.$('[data-a="spup"]').textContent = tx("‹ Précédent");
    this.$('[data-a="spall"]').hidden = true;
    this.$(".plnav").innerHTML = "";
    const q = this.$(".plq");
    q.hidden = false;
    q.value = this._rdQ || "";
    this.$(".spg").classList.remove("virt");
    this._rdMode ||= "fav";
    this._rdNav ||= [];
    this._rdRender();
    this._rdFavLoad();
    if (this._rdQ && this._rdHits?.q !== this._rdQ) this._rdSearch(this._rdQ);
  }
  // top : true = défilement gardé, nombre = position à rétablir, sinon en haut.
  _rdRender(top) {
    const S = this.S, g = this.$(".spg"), q = this._rdQ || "", H = this._rdHits, browse = !q && this._rdMode === "browse";
    const node = browse ? this._rdNode : null;
    const mode = (m, t) => '<button class="chip' + (this._rdMode === m ? " on" : "") + '" data-a="rdmode-' + m + '">' + t + "</button>";
    this.$(".spsort").innerHTML = q ? "" : mode("fav", tx("Favoris")) + mode("browse", tx("Parcourir"));
    this.$(".spt").textContent = q ? tx("« ") + q + tx(" »") : browse ? node?.title || tx("Parcourir") : tx("Favoris");
    this.$('[data-a="spup"]').hidden = !browse || !this._rdNav?.length;
    // Pendant la frappe, les résultats précédents restent affichés jusqu'aux nouveaux.
    const items = q ? (H && (H.q === q || H.items.length) ? H.items : null) : browse ? (this._rdBusy ? null : node ? node.items : this._rdRoot()) : this._rdFavs();
    const F = this._rdFavs(), ids = new Set(F.map((f) => f.id)), urls = new Set(F.map((f) => f.url).filter(Boolean));
    const fav = (s) => ids.has(s.id) || (!!s.uuid && ids.has(RB + "/" + s.uuid)) || (!!s.url && urls.has(s.url));
    const cur = S.src === "radio" && this._rdOwn() ? S.queue[S.idx] : null;
    const L = (this._rdItems = (items || []).slice(0, SP_MAX));
    const img = (u) => '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="' + esc(safeSrc(u)) + '">';
    let h = L.map((s, i) => {
      const on = !s.folder && fav(s), t = esc(tx(on ? "Retirer des favoris" : "Ajouter aux favoris"));
      return '<div class="spi' + (s.folder ? "" : (rdSame(cur, s) ? " cur" : "") + (this._rdPlayable(s) ? "" : " off")) + '" data-rd="' + i + '">' +
        '<span class="art">' + (s.thumb ? img(s.thumb) : svg(s.folder ? "lists" : "radio")) + '</span><span class="nm">' + esc(s.title) +
        (s.sub ? "<small>" + esc(s.sub) + "</small>" : "") + "</span>" +
        (s.folder ? "" : '<button class="rb' + (on ? " on" : "") + '" data-a="rdfav" data-i="' + i + '" title="' + t + '" aria-label="' + t + '">' + svg("star") + "</button>") + "</div>";
    }).join("");
    if (!items) h = '<p class="spmsg">' + tx("Chargement…") + "</p>";
    else if (!L.length) h = '<p class="spmsg">' + (q ? tx("Aucune station pour « ") + esc(q) + tx(" »") : browse ? tx("Rien ici") : tx("Aucun favori : touchez l'étoile d'une station.")) + "</p>";
    const prev = g.scrollTop;
    g.classList.add("rows");
    g.innerHTML = h;
    g.scrollTop = top === true ? prev : top || 0;
  }
  _rdSearch(v) {
    v = String(v || "").trim();
    this._rdQ = v;
    clearTimeout(this._rdST);
    const tok = (this._rdSTok = (this._rdSTok || 0) + 1);
    if (!v) { this._rdHits = null; this._rdRender(); return; }
    this._rdRender(true);
    this._rdST = setTimeout(async () => {
      let items = [];
      try {
        items = (await this._rdGet("stations/search", { name: v, hidebroken: "true", order: "clickcount", reverse: "true", limit: 100 }))
          .map((s) => this._rdFromApi(s)).filter(Boolean);
      } catch (e) { if (tok === this._rdSTok) this._toast(tx("Recherche impossible : radio-browser.info ne répond pas")); }
      if (tok !== this._rdSTok) return;
      this._rdHits = { q: v, items };
      if (this.S.page === "radio") this._rdRender();
    }, 400);
  }
  // HLS : seuls certains navigateurs le lisent sans bibliothèque ; un lecteur de la maison (Sonos) le lit lui-même.
  _rdPlayable(s) { return !s.hls || !!this._rmE() || (this._hlsOk ??= !!new Audio().canPlayType("application/vnd.apple.mpegurl")); }
  async _rdBrowse(it) {
    const tok = (this._rdBTok = (this._rdBTok || 0) + 1), top = this.$(".spg").scrollTop;
    this._rdBusy = true;
    this._rdRender();
    let items = null;
    try { items = await this._rdLoad(it.k); }
    catch (e) { if (tok === this._rdBTok) this._toast(tx("Parcours impossible : radio-browser.info ne répond pas")); }
    if (tok !== this._rdBTok) return;
    this._rdBusy = false;
    if (items) { this._rdNav.push({ n: this._rdNode, top }); this._rdNode = { title: it.title, items }; }
    if (this.S.page === "radio") this._rdRender(items ? 0 : top);
  }
  _rdUp() {
    if (!this._rdNav?.length) return;
    this._rdBTok = (this._rdBTok || 0) + 1; // un chargement en cours ne doit plus remplacer ce niveau
    this._rdBusy = false;
    const { n, top } = this._rdNav.pop();
    this._rdNode = n;
    this._rdRender(top);
  }
  _rdPick(i) {
    const S = this.S, it = this._rdItems?.[i];
    if (!it) return;
    if (it.folder) { this._rdBrowse(it); return; }
    if (!this._rdPlayable(it)) { this._toast(tx("Flux HLS : non lu par ce navigateur")); return; }
    if (S.src === "radio" && this._rdOwn() && rdSame(S.queue[S.idx], it) && this._playing()) { this._page("home"); return; }
    if (!S.on) this._power();
    if (S.src !== "radio") {
      // Pas de pause du lecteur distant : play_media suit aussitôt et la pause pourrait arriver après.
      if (S.src !== "spotify") { if (this._rdLive()) this._rdStop(); else this._audio?.pause(); }
      S.src = "radio";
      this._playSave();
    }
    // La liste affichée devient la file : précédent/suivant passent à la station voisine.
    const L = this._rdItems.filter((x) => !x.folder && this._rdPlayable(x));
    S.queue = L.map((x) => ({ ...x }));
    S.queueOf = "radio";
    S.idx = L.indexOf(it);
    this._showSource();
    this._page("home");
    this._playIdx(S.idx);
  }
  _rdFavIdx(st) {
    const u = st.uuid ? RB + "/" + st.uuid : "";
    return this._rdFavs().findIndex((f) => f.id === st.id || (!!u && f.id === u) || (!!st.url && f.url === st.url));
  }
  _rdAct(a, act) {
    if (a.startsWith("rdmode-")) {
      this._rdMode = a.slice(7);
      clearTimeout(this._rdST);
      this._rdSTok = (this._rdSTok || 0) + 1;
      this._rdBTok = (this._rdBTok || 0) + 1;
      this._rdBusy = false;
      this._rdQ = ""; this._rdHits = null; this.$(".plq").value = "";
      this._rdRender();
      return;
    }
    if (a !== "rdfav") return;
    const st = this._rdItems?.[+act.dataset.i];
    if (!st || st.folder) return;
    const L = this._rdFavs().slice(), k = this._rdFavIdx(st);
    if (k >= 0) L.splice(k, 1);
    else if (L.length >= RD_MAX) { this._toast(RD_MAX + tx(" favoris au plus")); return; }
    else L.push({ id: st.id, url: st.url || "", title: st.title, sub: st.sub || "", thumb: st.thumb || "", hls: !!st.hls, live: true });
    // _rdF reste la liste affichée même si le service a disparu depuis son chargement (_rdFavs le lit en premier).
    if (this._plSvc() || this._rdF) (this._rdF ||= { rev: null, items: [] }).items = L;
    else this._rdLoc = L;
    this._rdFavSave();
    this._rdRender(true);
    this._showSource();
  }
  _rdStop() {
    clearTimeout(this._rdRT); clearTimeout(this._rdWD);
    const a = this._audio; if (!a) return;
    this._xfStop(a); a.pause();
    // Un direct en pause garderait la connexion ouverte et reprendrait en retard : on la ferme, la lecture rouvre le flux.
    a.removeAttribute("src"); a.load(); this._showSource();
  }
  _rdRetry() {
    const S = this.S, tr = S.queue[S.idx];
    clearTimeout(this._rdRT); clearTimeout(this._rdWD);
    // Un flux qui a tenu 30 s repart avec un compteur neuf : seules les coupures rapprochées épuisent les essais.
    if (this._rdAt && Date.now() - this._rdAt > 30000) this._rdTry = 0;
    this._rdAt = 0;
    if ((this._rdTry || 0) >= RD_TRIES) { this._rdTry = 0; this._rdStop(); this._toast(tx(this._rdEver ? "Flux interrompu : " : "Station injoignable : ") + (tr?.title || "")); return; }
    const n = (this._rdTry = (this._rdTry || 0) + 1);
    // Pas de test _playing() : après une erreur réseau l'élément n'est pas mis en pause.
    this._rdRT = setTimeout(() => { if (S.on && S.queue[S.idx] === tr && S.src !== "spotify" && !this._rmE()) this._playIdx(S.idx); }, 1000 * n * n);
  }
  // Source Radio sans file : la dernière station repart, les favoris derrière elle pour précédent/suivant.
  // Rien n'est attendu avant la lecture : Safari refuse play() hors du geste.
  _rdResume() {
    const S = this.S, last = this._rdLast();
    if (!last) { this._page("radio"); return; }
    const q = this._rdFavs().filter((x) => this._rdPlayable(x)).map((x) => ({ ...x }));
    let i = q.findIndex((x) => rdSame(x, last));
    if (i < 0) { q.unshift({ ...last }); i = 0; }
    S.queue = q; S.queueOf = "radio"; S.idx = i;
    this._showSource();
    this._playIdx(i);
  }
  _rdRemoteId(tr) { return tr.id?.startsWith(RB + "/") && this._rdHA() ? tr.id : tr.url || tr.id; }

  /* ── page Playlists : listes enregistrées côté HA (pyscript.neon_media_playlists) et file en cours ── */
  // Une liste = {id, name, rev, tracks:[[media_id, titre, artiste, album]]}. rev : le service refuse
  // une écriture faite sur une version périmée et renvoie celle en place.
  _plSvc() {
    return !!this._hass?.services?.pyscript?.neon_media_playlists;
  }

  async _plCall(data) {
    const r = await this._hass.callWS({ type: "call_service", domain: "pyscript", service: "neon_media_playlists", service_data: data, return_response: true });
    return r?.response ?? {};
  }

  async _plOpen() {
    this.$(".sphead .kicker").textContent = "Playlists";
    this._plName = null;
    this._pl ||= { lists: null, err: "" };
    this._plRender();
    this._plImgs();
    if (!this._plSvc()) {
      this._pl = { lists: null, err: tx("Service pyscript.neon_media_playlists absent : seule la file en cours est disponible") };
      this._plRender();
      return;
    }
    if (this._plTimers?.size || this._plBusy) return; // écritures en attente : la copie locale fait foi
    const tok = (this._plTok = (this._plTok || 0) + 1);
    try {
      const r = await this._plCall({ op: "get" });
      if (tok !== this._plTok) return;
      this._pl = { lists: Array.isArray(r.lists) ? r.lists : [], err: "" };
    } catch (e) {
      if (tok !== this._plTok) return;
      this._pl = { lists: this._pl.lists, err: tx("Listes illisibles : ") + (e.message || e) };
    }
    this._plTile();
    if (this.S.page === "lists" && !this._plName) this._plRender(true);
  }

  // Dossier -> image de dossier : un titre de liste garde la pochette de repli de son album.
  async _plImgs() {
    if (this._plImg) return this._plImg;
    const j = await this._index(), m = new Map();
    if (!j) return m;
    const root = j.root.replace(/\/+$/, ""), img = j.img && typeof j.img === "object" ? j.img : {};
    j.dirs.forEach((d, i) => { if (img[i]) m.set(root + (d ? "/" + d : ""), img[i]); });
    return (this._plImg = m);
  }

  _plTile() {
    const el = this._root.querySelector('.tile[data-id="lists"] small');
    if (el) el.textContent = this._tileSub("lists");
  }

  _plList(id = this._plView?.id) {
    return this._pl?.lists?.find((l) => l.id === id) || null;
  }

  _plCur() {
    const S = this.S;
    return S.src !== "spotify" ? S.queue[S.idx] || null : null;
  }

  _plBase(id) {
    return id.slice(id.lastIndexOf("/") + 1).replace(AUDIO_RE, "");
  }

  _plDir(id) {
    const p = id.split("/");
    return p.length > 2 ? p[p.length - 2] : "";
  }

  _plFromQ(tr) {
    const m = this._tagC?.get(tr.id);
    return [tr.id, m?.title || tr.title.replace(AUDIO_RE, ""), m?.artist || "", m?.album || ""];
  }

  _plToQ(t, img) {
    // Station rangée dans une liste : elle reste un direct (pas de barre, reconnexion), son URL vient de HA.
    if (t[0].startsWith(RB + "/")) return { id: t[0], url: "", title: t[1] || this._plBase(t[0]), sub: "", thumb: "", live: true };
    const dir = t[0].slice(0, t[0].lastIndexOf("/")), im = img?.get(dir);
    return { id: t[0], title: t[1] || this._plBase(t[0]), thumb: "", cover: im ? dir + "/" + im : "" };
  }

  // [titre, complément] d'une ligne : élément de la file (q) ou titre de liste.
  _plLabel(r, q) {
    if (q) {
      const m = this._tagC?.get(r.id);
      return [m?.title || r.title.replace(AUDIO_RE, ""), m?.artist || this._plDir(r.id)];
    }
    return [r[1] || this._plBase(r[0]), r[2] ? r[2] + (r[3] ? " · " + r[3] : "") : this._plDir(r[0])];
  }

  _plRowsData() {
    return this._plView?.kind === "queue" ? this.S.queue : this._plList()?.tracks ?? [];
  }

  _plRender(keep) {
    const v = this._plView, g = this.$(".spg"), P = this._pl || { lists: null, err: "" }, S = this.S;
    const up = this.$('[data-a="spup"]'), all = this.$('[data-a="spall"]'), sort = this.$(".spsort"), nav = this.$(".plnav");
    const chip = (a, t, x = "") => '<button class="chip' + x + '" data-a="' + a + '">' + t + "</button>";
    const st = keep ? g.scrollTop : 0;
    sort.innerHTML = nav.innerHTML = "";
    g.classList.remove("rows", "virt");
    const plq = this.$(".plq");
    plq.hidden = !v || !!this._plName;
    if (plq.value !== (this._plFq || "")) plq.value = this._plFq || "";
    this._plFc = null;
    up.textContent = tx("‹ Annuler");
    all.textContent = tx("Tout lire");
    if (this._plName) {
      this.$(".spt").textContent = this._plName.title;
      up.hidden = false;
      all.hidden = true;
      g.innerHTML = '<div class="plname"><input type="text" maxlength="80" spellcheck="false" autocomplete="off" value="' + esc(this._plName.value) + '">' +
        chip("plok", tx("Valider"), " on") + "</div>";
      const inp = g.querySelector("input");
      // Le conteneur écoute le clavier pour le réveil de l'écran : la saisie ne doit pas lui parvenir.
      for (const ev of ["keydown", "keyup", "keypress"]) inp.addEventListener(ev, (e) => {
        e.stopPropagation();
        if (ev !== "keydown") return;
        if (e.key === "Enter") { e.preventDefault(); this._plNameOk(); }
        else if (e.key === "Escape") { e.preventDefault(); this._plUp(); }
      });
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
      return;
    }
    if (!v) {
      const pend = this._plPend;
      this.$(".spt").textContent = pend ? tx("Ajouter « ") + pend.label + tx(" » à…") : "Playlists";
      up.hidden = !pend;
      all.hidden = true;
      const lists = (P.lists ?? []).slice().sort((a, b) => COLL.compare(a.name, b.name));
      const items = (this._plItems = []);
      const tile = (it, icon, name, sub) => {
        items.push(it);
        return '<button class="spi" data-sp="' + (items.length - 1) + '"><span class="art">' + svg(icon) + '</span><span class="nm">' + esc(name) +
          (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span></button>";
      };
      let h = "";
      if (!pend) h += tile({ k: "queue" }, "mp3", tx("File en cours"), S.queue.length ? S.queue.length.toLocaleString(LOC()) + tx(" titres") : tx("vide"));
      if (!pend && this._cfg.media_folder) h += tile({ k: "dig" }, "shuffle", tx("Ressors-moi un truc"), tx("album au hasard"));
      for (const l of lists) h += tile({ k: "list", id: l.id }, "lists", l.name, l.tracks.length + tx(" titre") + (l.tracks.length > 1 ? "s" : ""));
      if (P.lists) h += tile({ k: "new" }, "plus", tx("Nouvelle liste"), "");
      if (P.err || !P.lists) h += '<p class="spmsg">' + esc(P.err || tx("Chargement des listes…")) + "</p>";
      g.innerHTML = h;
      g.scrollTop = st;
      if (!pend && P.lists && this._plCur()) nav.innerHTML = chip("plcur", tx("+ Titre en cours"));
      if (pend?.dir) nav.innerHTML = chip("pldir", pend.whole ? tx("Ce titre seulement") : tx("Tout le dossier « ") + esc(pend.dir.name) + tx(" » (") + pend.dir.n + ")", pend.whole ? " on" : "");
      return;
    }
    const q = v.kind === "queue", L = q ? null : this._plList();
    if (!q && !L) { this._plView = null; this._plRender(); return; }
    const n = this._plRowsData().length;
    this.$(".spt").textContent = q ? tx("File en cours") : L.name;
    up.hidden = false;
    up.textContent = tx("‹ Listes");
    all.hidden = q || !n;
    if (n > 1) sort.innerHTML = '<span class="lbl">' + tx("Trier") + '</span>' + chip("plsort-name", tx("Nom")) +
      (q ? "" : chip("plsort-artist", tx("Artiste")) + chip("plsort-album", "Album")) + chip("plsort-dir", tx("Dossier")) +
      chip("plsort-mix", tx("Mélanger")) + chip("plsort-rev", tx("Inverser")) + (q && /:q$/.test(S.queueOf || "") ? chip("plsort-orig", tx("Origine")) : "");
    const fn = this._plFq ? this._plIdx().length : -1;
    nav.innerHTML = q ? (!P.lists || !n ? "" : fn >= 0 ? (fn ? chip("pladdall", tx("Ajouter ces ") + fn.toLocaleString(LOC()) + tx(" titres à une liste")) : "")
      : chip("plsave", tx("Enregistrer comme liste"))) : chip("plren", tx("Renommer")) + chip("pldel", tx("Supprimer"));
    g.classList.add("rows", "virt");
    g.innerHTML = n ? '<div class="vl"></div>' : '<p class="spmsg">' + (q ? tx("File vide : lancez une source") : tx("Liste vide : ajoutez des titres depuis la file (+)")) + "</p>";
    this._plWin = null;
    this._plRows(true);
    g.scrollTop = keep ? st : q && S.idx >= 0 && !this._plFq ? Math.max(0, S.idx * this._rh - g.clientHeight / 2) : 0;
    this._plRows(true);
  }

  // Liste virtualisée : seules les lignes visibles existent dans le DOM (la file peut compter 30 000 titres).
  _plRows(force) {
    const g = this.$(".spg"), vl = g.querySelector(".vl");
    if (!vl || !this._plView) return;
    const rows = this._plRowsData(), F = this._plIdx(), n = F ? F.length : rows.length, q = this._plView.kind === "queue";
    const rh = (this._rh = Math.max(26, Math.round(this._ar.clientWidth * 0.034)));
    g.style.setProperty("--rh", rh + "px");
    vl.style.height = n * rh + "px";
    const a = Math.max(0, Math.floor(g.scrollTop / rh) - 8), b = Math.min(n, Math.ceil((g.scrollTop + g.clientHeight) / rh) + 8);
    const key = a + ":" + b + ":" + n;
    if (!force && key === this._plWin) return;
    this._plWin = key;
    const cur = q && this.S.src !== "spotify" ? this.S.idx : -1, D = this._plDrag, drag = !F && n <= PL_DRAG_MAX;
    let h = "";
    if (F && !n) h = '<p class="spmsg">' + tx("Aucun titre pour « ") + esc(this._plFq) + tx(" »") + "</p>";
    for (let k = a; k < b; k++) {
      const i = F ? F[k] : k, [t, sub] = this._plLabel(rows[i], q);
      h += '<div class="spi' + (i === cur ? " cur" : "") + (D && D.from === i ? " drag" : "") + '" data-sp="' + i + '" style="top:' + k * rh + 'px">' +
        (drag ? '<span class="hdl" data-a="plnop" data-i="' + i + '">' + svg("grip") + "</span>" : "") +
        '<span class="no">' + (i + 1) + '</span><span class="nm">' + esc(t) + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span>" +
        '<button class="rb" data-a="' + (q ? "pladd" : "plrm") + '" data-i="' + i + '" title="' + (q ? tx("Ajouter à une liste") : tx("Retirer de la liste")) + '">' +
        svg(q ? "plus" : "x") + "</button></div>";
    }
    if (D && D.to >= 0) h += '<div class="drop" style="top:' + D.to * rh + 'px"></div>';
    vl.innerHTML = h;
  }

  _plPick(i) {
    const v = this._plView;
    if (v?.kind === "queue") { this._plQPlay(i); return; }
    if (v) { this._plPlayView(i); return; }
    const it = this._plItems?.[i];
    if (!it) return;
    const pend = this._plPend;
    if (it.k === "dig") { this._agGo(); return; }
    if (it.k === "new") this._plAsk(tx("Nouvelle liste"), "", (nm) => this._plCreate(nm, pend ? pend.tracks : []));
    else if (pend) this._plAddTo(it.id, pend.tracks);
    else { this._plView = it.k === "queue" ? { kind: "queue" } : { kind: "list", id: it.id }; this._plFq = ""; this._plRender(); }
  }

  // Remonte d'un cran : saisie, puis choix de la liste de destination, puis vue ouverte.
  _plUp() {
    if (this._plName) this._plName = null;
    else if (this._plPend) { this._plView = this._plPend.ret; this._plPend = null; }
    else { this._plView = null; this._plFq = ""; }
    this._plRender();
  }

  _plAsk(title, value, done) {
    this._plName = { title, value, done };
    this._plRender();
  }

  _plNameOk() {
    const nm = (this.$(".plname input")?.value || "").trim().slice(0, 80);
    if (!nm) { this._toast(tx("Nom vide")); return; }
    const done = this._plName.done;
    this._plName = null;
    done(nm);
  }

  _plAct(a, el) {
    const i = +el.dataset.i, S = this.S;
    if (a === "plnop") return;
    if (a === "plok") this._plNameOk();
    else if (a === "plcur") { const t = this._plCur(); if (t) this._plPendStart([t]); }
    else if (a === "pladd") { if (S.queue[i]) this._plPendStart([S.queue[i]], true); }
    else if (a === "pladdall") {
      const F = this._plIdx() || [];
      if (F.length > PL_MAX) { this._toast(tx("Trop de titres : ") + PL_MAX + tx(" au plus par liste, affinez la recherche")); return; }
      this._plPendStart(F.map((k) => S.queue[k]));
    } else if (a === "pldir") this._plDirToggle();
    else if (a === "plrm") this._plEdit((L) => L.tracks.splice(i, 1));
    else if (a === "plsave") {
      if (S.queue.length > PL_MAX) { this._toast(tx("File trop longue : ") + PL_MAX + tx(" titres au plus par liste")); return; }
      const trs = S.queue.map((t) => this._plFromQ(t));
      this._plAsk(tx("Enregistrer la file"), "", (nm) => this._plCreate(nm, trs));
    } else if (a === "plren") { const L = this._plList(); if (L) this._plAsk(tx("Renommer la liste"), L.name, (nm) => this._plEdit((x) => { x.name = nm; })); }
    else if (a === "pldel") this._plDelete(el);
    else if (a.startsWith("plsort-")) this._plSort(a.slice(7));
  }

  // one : un seul titre de la file, qu'on peut étendre à tout son dossier.
  _plDirToggle() {
    const p = this._plPend;
    if (!p?.dir) return;
    p.whole = !p.whole;
    const trs = p.whole ? p.dir.all : p.dir.one;
    if (trs.length > PL_MAX) { p.whole = false; this._toast(tx("Dossier trop grand : ") + PL_MAX + tx(" titres au plus")); return; }
    p.tracks = trs.map((x) => this._plFromQ(x));
    p.label = p.whole ? tx("dossier ") + p.dir.name : this._plLabel(trs[0], true)[0];
    this._plRender();
  }

  // Recherche dans la vue : tous les mots doivent figurer dans le chemin, le titre ou les tags connus.
  _plFilter(v) {
    this._plFq = v.trim();
    this._plFc = null;
    if (this.S.page !== "lists" || !this._plView) return;
    clearTimeout(this._plFt);
    // Sur 30 000 titres, un filtre par frappe reste sous 50 ms ; on regroupe quand même les frappes rapides.
    this._plFt = setTimeout(() => this._plRender(), this._plRowsData().length > 5000 ? 120 : 0);
  }

  // Positions des lignes qui passent le filtre (null = pas de filtre), recalculées quand la vue change.
  _plIdx() {
    const fq = this._plFq;
    if (!fq || !this._plView) return null;
    const rows = this._plRowsData(), c = this._plFc;
    if (c && c.rows === rows && c.fq === fq && c.n === rows.length) return c.F;
    const words = fold(fq).split(/\s+/).filter(Boolean), q = this._plView.kind === "queue", K = (this._plK ||= new Map()), F = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], id = q ? r.id : r[0];
      let key = K.get(id);
      if (key === undefined) {
        let p = id.replace(/^media-source:\/\/[^/]+\/[^/]+\//, "");
        try { p = decodeURIComponent(p); } catch {}
        key = fold(p.replace(/[_./-]+/g, " "));
        if (K.size > 60000) K.clear();
        K.set(id, key);
      }
      const m = q ? this._tagC?.get(id) : null, extra = q ? (m ? fold((m.title || "") + " " + (m.artist || "") + " " + (m.album || "")) : "")
        : fold((r[1] || "") + " " + (r[2] || "") + " " + (r[3] || ""));
      if (words.every((w) => key.includes(w) || extra.includes(w))) F.push(i);
    }
    this._plFc = { rows, fq, n: rows.length, F };
    return F;
  }

  _plPendStart(trs, one) {
    if (!this._pl?.lists) { this._toast(this._pl?.err || tx("Listes indisponibles")); return; }
    const label = trs.length > 1 ? trs.length.toLocaleString(LOC()) + tx(" titres") : this._plLabel(trs[0], true)[0];
    let dir = null;
    if (one) {
      const d = trs[0].id.slice(0, trs[0].id.lastIndexOf("/") + 1), all = this.S.queue.filter((t) => t.id.startsWith(d) && !t.id.includes("/", d.length));
      if (all.length > 1) dir = { name: this._plDir(trs[0].id) || tx("racine"), n: all.length, all, one: trs };
    }
    this._plPend = { tracks: trs.map((x) => this._plFromQ(x)), label, dir, whole: false, ret: this._plView };
    this._plView = null;
    this._plRender();
  }

  _plCreate(name, tracks) {
    const P = this._pl, pend = this._plPend;
    if (!P?.lists) { this._plRender(); return; }
    if (P.lists.length >= PL_LISTS) { this._toast(PL_LISTS + tx(" listes au plus")); this._plRender(); return; }
    const L = { id: "pl" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, rev: 0, tracks: tracks.slice(0, PL_MAX) };
    P.lists.push(L);
    if (pend) { this._plView = pend.ret; this._plPend = null; this._toast(tx("Ajouté à « ") + name + tx(" »")); }
    else this._plView = { kind: "list", id: L.id };
    this._plPut(L.id, 0);
    this._plTile();
    this._plRender();
  }

  _plAddTo(id, tracks) {
    const L = this._plList(id);
    this._plView = this._plPend?.ret ?? null;
    this._plPend = null;
    if (L && L.tracks.length + tracks.length > PL_MAX) this._toast(tx("Liste pleine : ") + PL_MAX + tx(" titres au plus"));
    else if (L) {
      L.tracks.push(...tracks);
      this._plPut(L.id);
      this._toast(tx("Ajouté à « ") + L.name + tx(" »"));
    }
    this._plRender(true);
  }

  _plEdit(fn) {
    const L = this._plList();
    if (!L) return;
    fn(L);
    this._plPut(L.id);
    this._plRender(true);
  }

  // Écritures groupées (glisser, tris successifs) puis envoyées l'une après l'autre : chaque envoi
  // reprend la rev rendue par le précédent.
  _plPut(id, delay = PL_SAVE_MS) {
    this._plTimers ||= new Map();
    clearTimeout(this._plTimers.get(id));
    this._plTimers.set(id, setTimeout(() => {
      this._plTimers.delete(id);
      this._plQueue(() => this._plSend(id));
    }, delay));
  }

  _plQueue(fn) {
    this._plBusy = (this._plBusy || 0) + 1;
    this._plQ = (this._plQ || Promise.resolve()).then(fn).catch((e) => this._toast("Playlists : " + (e.message || e))).finally(() => this._plBusy--);
  }

  async _plSend(id) {
    const L = this._plList(id);
    if (!L) return;
    const r = await this._plCall({ op: "put", list: { id: L.id, name: L.name, rev: L.rev, tracks: L.tracks } });
    if (r.ok && r.list) L.rev = r.list.rev;
    else if (r.list) {
      clearTimeout(this._plTimers.get(id));
      this._plTimers.delete(id);
      const P = this._pl, k = P.lists.indexOf(L);
      if (k >= 0) P.lists[k] = r.list;
      this._toast(tx("« ") + r.list.name + tx(" » modifiée sur un autre appareil : rechargée"));
      if (this.S.page === "lists" && !this._plName) this._plRender(true);
    } else this._toast(tx("Enregistrement refusé : ") + (r.error || tx("erreur")));
  }

  _plDelete(el) {
    const L = this._plList();
    if (!L) return;
    if (!el.classList.contains("warn")) {
      el.classList.add("warn");
      el.textContent = tx("Confirmer la suppression");
      clearTimeout(this._plDelT);
      this._plDelT = setTimeout(() => { el.classList.remove("warn"); el.textContent = tx("Supprimer"); }, 3000);
      return;
    }
    clearTimeout(this._plDelT);
    clearTimeout(this._plTimers?.get(L.id));
    this._plTimers?.delete(L.id);
    this._pl.lists = this._pl.lists.filter((x) => x !== L);
    this._plView = null;
    this._plQueue(async () => {
      const r = await this._plCall({ op: "delete", id: L.id });
      if (!r.ok) this._toast(tx("Suppression refusée : ") + (r.error || tx("erreur")));
    });
    this._toast(tx("Liste « ") + L.name + tx(" » supprimée"));
    this._plTile();
    this._plRender();
  }

  _plSort(k) {
    const q = this._plView?.kind === "queue", S = this.S;
    if (q && k === "orig") {
      const base = (S.queueOf || S.src).split(":")[0], lib = S.libs[base];
      if (lib) this._plQSet(lib.tracks, true);
      return;
    }
    let arr = (q ? S.queue : this._plList()?.tracks ?? []).slice();
    const id = (r) => (q ? r.id : r[0]), dir = (r) => id(r).slice(0, id(r).lastIndexOf("/"));
    // Clés calculées une fois par titre : 30 000 titres, ~450 000 comparaisons.
    const by = (...fs) => arr.map((r) => [r, fs.map((f) => f(r))])
      .sort((x, y) => { for (let i = 0; i < fs.length; i++) { const c = COLL.compare(x[1][i], y[1][i]); if (c) return c; } return 0; })
      .map((x) => x[0]);
    if (k === "name") arr = by((r) => this._plLabel(r, q)[0], id);
    else if (k === "dir") arr = by(id);
    else if (k === "artist") arr = by((r) => r[2] || dir(r), (r) => r[3] || dir(r), id);
    else if (k === "album") arr = by((r) => r[3] || dir(r), id);
    else if (k === "mix") for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    else if (k === "rev") arr.reverse();
    else return;
    if (q) this._plQSet(arr);
    else this._plEdit((L) => { L.tracks = arr; });
  }

  // Nouvel ordre de la file : le titre en cours garde sa place dans la lecture, et la file
  // ne suit plus la bibliothèque (une relecture de l'index ne la remplace plus).
  _plQSet(arr, orig) {
    const S = this.S, cur = S.queue[S.idx], base = (S.queueOf || S.src).split(":")[0];
    S.queue = arr;
    if (cur) S.idx = Math.max(0, arr.indexOf(cur));
    if (orig) S.queueOf = base;
    else if (S.queueOf === base) S.queueOf = base + ":q";
    if (S.shuffle) { S.shuffle = false; this._playSave(); this._toast(tx("Lecture aléatoire coupée : la file suit l'ordre choisi")); }
    this._showSource();
    this._chainSync();
    this._plRender(true);
  }

  _plMove(from, to) {
    if (this._plView?.kind === "queue") {
      const a = this.S.queue.slice();
      a.splice(to, 0, a.splice(from, 1)[0]);
      this._plQSet(a);
    } else this._plEdit((L) => { L.tracks.splice(to, 0, L.tracks.splice(from, 1)[0]); });
  }

  _plQPlay(i) {
    const S = this.S, src = (S.queueOf || "mp3").split(":")[0];
    if (!S.on) this._power();
    if (S.src !== src) { S.src = src; this._playSave(); this._showSource(); }
    this._playIdx(i);
  }

  // i < 0 : « Tout lire », au hasard si la lecture aléatoire est active.
  async _plPlayView(i) {
    const L = this._plList(), S = this.S;
    if (!L?.tracks.length) return;
    const img = await this._plImgs();
    if (!S.on) this._power();
    if (S.src !== "mp3") { if (S.src !== "spotify") { if (this._rdLive()) this._rdStop(); else this._audio?.pause(); } S.src = "mp3"; this._playSave(); }
    S.queue = L.tracks.map((t) => this._plToQ(t, img));
    S.queueOf = "mp3:pl:" + L.id;
    if (i < 0) i = S.shuffle ? Math.floor(Math.random() * S.queue.length) : 0;
    this._showSource();
    this._toast("Playlist : " + L.name);
    this._page("home");
    this._playIdx(i);
  }

  // Glisser par la poignée ; le pointeur est suivi sur window car les lignes sont recréées au défilement.
  _plDragStart(e) {
    const h = e.target.closest?.(".hdl");
    if (!h || this.S.page !== "lists" || !this._plView || e.button > 0 || this._plFq) return;
    const g = this.$(".spg"), n = this._plRowsData().length;
    if (n > PL_DRAG_MAX) return;
    e.preventDefault();
    const D = (this._plDrag = { from: +h.dataset.i, to: -1, y: e.clientY, id: e.pointerId, raf: 0 });
    const upd = () => {
      const r = g.getBoundingClientRect();
      const to = clamp(Math.round((D.y - r.top + g.scrollTop) / this._rh), 0, n);
      if (to !== D.to) { D.to = to; this._plRows(true); }
    };
    const tick = () => {
      if (this._plDrag !== D) return;
      const r = g.getBoundingClientRect(), edge = this._rh * 1.2;
      const dir = D.y < r.top + edge ? -1 : D.y > r.bottom - edge ? 1 : 0;
      if (dir) { g.scrollTop += dir * Math.max(4, this._rh / 3); upd(); }
      D.raf = requestAnimationFrame(tick);
    };
    const move = (ev) => { if (ev.pointerId === D.id) { D.y = ev.clientY; upd(); } };
    const end = (ev) => {
      if (ev.pointerId !== D.id) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      cancelAnimationFrame(D.raf);
      this._plDrag = null;
      if (ev.type === "pointerup" && D.to >= 0 && D.to !== D.from && D.to !== D.from + 1) this._plMove(D.from, D.to > D.from ? D.to - 1 : D.to);
      else this._plRows(true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    upd();
    D.raf = requestAnimationFrame(tick);
  }

  _syncSpotify(force) {
    if (this.S.src !== "spotify") return;
    const st = this._spState(), a = st?.attributes || {};
    const key = [st?.state, a.media_title, a.media_artist, a.entity_picture, a.volume_level, a.shuffle, a.repeat, a.source].join("|");
    if (!force && key === this._spKey) return;
    this._spKey = key;
    if (a.media_title !== this._spT) { this._spT = a.media_title; this.$(".np").classList.remove("wait"); }
    this._setTitle(a.media_title || (st ? (st.state === "idle" || st.state === "off" ? tx("Spotify en veille") : "—") : tx("Lecteur introuvable")));
    this.$(".artist").textContent = [a.media_artist, a.media_album_name].filter(Boolean).join(" — ");
    this._setCover(a.entity_picture ? this._abs(a.entity_picture) : "");
    this.$(".pp").innerHTML = svg(st?.state === "playing" ? "pause" : "play");
    if (Number.isFinite(a.volume_level) && Date.now() > (this._volLock || 0)) this._setVol(a.volume_level * 100, false);
    this._showSource();
  }

  // L'intégration relit Spotify 1 s après l'ordre, souvent trop tôt (l'API rend encore l'ancien titre),
  // puis seulement au cycle de 30 s : relances update_entity tant que le titre n'a pas changé.
  _spKick() {
    const title = () => this._spState()?.attributes?.media_title, was = title();
    clearTimeout(this._spKickT);
    this.$(".np").classList.add("wait");
    const steps = [1800, 3500, 6000, 10000];
    const go = (i) => {
      if (title() !== was || i >= steps.length) { this.$(".np").classList.remove("wait"); return; }
      this._spKickT = setTimeout(() => {
        if (title() === was && this._hass) this._hass.callService("homeassistant", "update_entity", { entity_id: this._cfg.entity }).catch(() => {});
        go(i + 1);
      }, steps[i] - (steps[i - 1] || 0));
    };
    go(0);
  }

  _spPos() {
    const a = this._spState()?.attributes || {};
    let pos = num(a.media_position, 0);
    if (this._spState()?.state === "playing" && a.media_position_updated_at) pos += (Date.now() - Date.parse(a.media_position_updated_at)) / 1000;
    return [Math.min(pos, num(a.media_duration, 0) || pos), num(a.media_duration, 0)];
  }

  /* ── spectre : AnalyserNode si le son passe par Web Audio, sinon simulé ── */
  _spectrum(t) {
    const S = this.S, lv = this._lv, pk = this._pk, px = this._px;
    const eqp = S.page === "eq", bands = eqp ? this._bandsEq : this._bands;
    const live = S.on && S.src !== "spotify" && this._an && this._wa(this._audio) && this._playing();
    this._live = live;
    if (live) this._an.getByteFrequencyData(this._fft);
    // Sur la page égaliseur, un spectre simulé ferait croire que l'égaliseur agit : rien plutôt.
    const sim = S.on && !live && !eqp && this._playing();
    const beat = Math.pow(Math.max(0, Math.cos((t * Math.PI * 118) / 60)), 8);
    for (let i = 0; i < NB; i++) {
      const f = i / (NB - 1);
      let target = 0;
      if (live) {
        const [k0, k1] = bands[i];
        let m = 0;
        for (let k = k0; k < k1 && k < this._fft.length; k++) m = Math.max(m, this._fft[k]);
        target = Math.pow(m / 255, 1.4);
      } else if (sim) {
        const env = 0.78 - 0.45 * f;
        const wob = 0.5 + 0.5 * Math.sin(t * (1.3 + i * 0.37) + i * 1.7) * Math.sin(t * 0.7 + i * 0.21);
        target = Math.min(1, env * (0.35 + 0.55 * wob) + beat * (1 - f) * 0.45 + Math.random() * 0.08);
      }
      lv[i] += (target - lv[i]) * (target > lv[i] ? 0.45 : 0.12);
      pk[i] = Math.max(pk[i] - 0.008, lv[i]);
      px[i * 4] = lv[i] * 255;
      px[i * 4 + 1] = pk[i] * 255;
      px[i * 4 + 3] = 255;
    }
  }

  /* ── WebGL ── */
  _initGL() {
    let cv = this.$(".screen canvas");
    if (this._glLost) { // un contexte perdu ne revient pas sur le même canvas
      const fresh = document.createElement("canvas");
      cv.replaceWith(fresh);
      cv = fresh;
      this._glLost = false;
    }
    this._cv = cv;
    try {
      const gl = cv.getContext("webgl", { antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
      if (!gl) throw new Error("WebGL indisponible");
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader : " + gl.getShaderInfoLog(s));
        return s;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("Link : " + gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "p");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const U = {};
      for (const k of ["R", "T", "AUR", "GLW", "ON", "SPI", "BASE", "NSEG", "A", "A2", "SP", "B"]) U[k] = gl.getUniformLocation(prog, k);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(U.B, 0);
      cv.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        console.warn(TAG + ": contexte WebGL perdu, fond CSS de secours");
        this._gl = null;
        this._glLost = true;
        this._scr.classList.add("nogl");
      }, { once: true });
      this._gl = gl;
      this._U = U;
      this._tex = tex;
      this._scr.classList.remove("nogl");
      this._fit();
    } catch (err) {
      console.warn(TAG + ":", err.message);
      this._gl = null;
      this._glFailed = true; // shader refusé ou pas de WebGL : inutile de réessayer
      this._scr.classList.add("nogl");
    }
  }

  _releaseGL() {
    if (!this._gl) return;
    this._gl.getExtension("WEBGL_lose_context")?.loseContext();
    this._gl = null;
    this._glLost = true;
  }

  _releaseAudio() {
    this._connUnwait();
    this._audio?.pause();
    this._msOwn(true);
    this._xfStop(null);
    for (const a of [this._auWA, this._auWA2, this._auDirect]) if (a) { a.removeAttribute("src"); a.load(); }
    this._actx?.close();
    this._actx = this._an = this._audio = this._auWA = this._auWA2 = this._auDirect = this._pre = this._filt = this._xg = this._rg = this._mg = null;
    this._slClear();
    clearTimeout(this._hsT);
  }

  _fit() {
    if (!this._cv) return;
    const d = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(this._scr.clientWidth * d), h = Math.round(this._scr.clientHeight * d);
    if (w && h && (this._cv.width !== w || this._cv.height !== h)) { this._cv.width = w; this._cv.height = h; }
  }

  _loop() {
    cancelAnimationFrame(this._raf);
    clearTimeout(this._tick);
    // _frame peut relancer la boucle (réveil) : l'ancienne s'arrête sans reprogrammer, sinon deux boucles tourneraient.
    const gen = (this._lg = (this._lg || 0) + 1);
    const frame = (now) => {
      if (!this.isConnected || gen !== this._lg) return;
      this._frame(now || performance.now());
      if (gen !== this._lg) return;
      // Sans animation : quatre images par seconde suffisent à l'horloge et à la progression ; en veille, une seule.
      if (REDUCED || this._sleep) this._tick = setTimeout(() => frame(performance.now()), this._sleep ? 1000 : 250);
      else this._raf = requestAnimationFrame(frame);
    };
    frame();
  }

  _frame(now) {
    const S = this.S, c = this._cfg, t = now / 1000;
    let pos = 0, dur = 0;
    // Un direct a une durée infinie dans le navigateur : ni barre ni compte à rebours, le temps d'écoute seul.
    // Source Radio sans station choisie : la file en place est encore celle d'une autre source, sa position ne compte pas.
    const idle = S.src === "radio" && !this._rdOwn();
    const live = idle || (S.src !== "spotify" && this._rdLive());
    if (S.src === "spotify") [pos, dur] = this._spPos();
    else if (idle) [pos, dur] = [0, 0];
    else if (this._rmE()) [pos, dur] = this._rmOwn() && !live ? this._rmPos() : [0, 0];
    else if (this._audio) { pos = this._audio.currentTime || 0; dur = live ? 0 : this._audio.duration || 0; }
    if (!Number.isFinite(dur)) dur = 0;
    if (live !== this._liveOf) { this._liveOf = live; this.$(".prog").classList.toggle("live", live); }
    this.$(".bar i").style.width = (dur ? (100 * pos) / dur : 0) + "%";
    this.$(".t0").textContent = live && (this._rmE() || idle) ? "" : fmt(pos);
    this.$(".t1").textContent = live ? tx("EN DIRECT") : dur ? "-" + fmt(dur - pos) : "--:--";
    const d = new Date(), clock = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    if (clock !== this._clock) { this.$(".clock").textContent = this.$(".nite").textContent = clock; this._clock = clock; }
    this._slPaint();
    const pl = this._playing(), pp = pl ? "pause" : "play";
    // lecture demandée mais pas de données (disque en veille) : sans ce message la card semble bloquée
    const w = pl && !live && S.src !== "spotify" && !this._rmE() && this._audio && !this._audio.error && this._audio.readyState < 3;
    this._wAt = w ? this._wAt || now : 0;
    const cold = w && now - this._wAt > 3000;
    if (cold !== !!this._cold) { this._cold = cold; if (S.src !== "spotify") this._showTrack(); }
    if (pp !== this._pp) { this.$(".pp").innerHTML = svg(pp); this._pp = pp; }
    // Veille : une lecture, même lancée ailleurs (Spotify, sortie suivie), compte comme une activité et rallume l'écran, sauf _newsHold.
    if (pl) this._lastAct = now;
    if (this._sleep) { if (pl && !this._newsHold()) this._setSleep(false); else this._newsTick(); return; }
    if (c.sleep_after && now - (this._lastAct ??= now) > c.sleep_after * 60000) { this._setSleep(true); return; }

    const gl = this._gl;
    // Visu ouverte dans l'écran : elle le recouvre, l'aurore n'a pas besoin de tourner dessous.
    if (!gl || !this._visible || document.hidden || this._visu?.inl) return;
    this._spectrum(t);
    const dt = Math.min(0.1, Math.max(0, t - (this._lt ?? t)));
    this._lt = t;
    // Énergie des graves (8 premières bandes) : l'aurore accélère et s'avive quand ça tape.
    // Seulement sur un son réellement analysé : le spectre simulé (Spotify, Sonos, Onkyo) battrait un faux tempo.
    let en = 0;
    if (this._live) { for (let i = 0; i < 8; i++) en += this._lv[i]; en /= 8; }
    const e0 = this._en ?? 0;
    this._en = e0 + (en - e0) * (en > e0 ? 0.25 : 0.04);
    this._aT = (this._aT ?? t) + dt * (1 + 1.2 * this._en);
    // Marche/arrêt : ON glisse sur 0,6 s ; le shader replie l'image en ligne puis en point (tube cathodique).
    const onT = S.on ? 1 : 0;
    if (REDUCED || this._onV == null) this._onV = onT;
    // Arrivée exacte sur la cible : sans le cas d'égalité, 1 retombait sous 1 une image sur deux (voile blanc qui scintille).
    else if (onT !== this._onV) this._onV = onT > this._onV ? Math.min(1, this._onV + dt / 0.6) : Math.max(0, this._onV - dt / 0.6);
    // Son joué par un lecteur de la maison (Onkyo, Sonos) : aucun signal à analyser, le spectre simulé s'efface en 0,4 s.
    const spT = this._rmE() ? 0 : 1;
    if (REDUCED || this._spiV == null) this._spiV = spT;
    else if (spT !== this._spiV) this._spiV = spT > this._spiV ? Math.min(1, this._spiV + dt / 0.4) : Math.max(0, this._spiV - dt / 0.4);
    const eqp = S.page === "eq";
    const sr = this._scr.getBoundingClientRect(), pr = (eqp ? this._espec : this._spec).getBoundingClientRect();
    if (!sr.width) return;
    const k = this._cv.width / sr.width, U = this._U;
    gl.viewport(0, 0, this._cv.width, this._cv.height);
    gl.uniform2f(U.R, this._cv.width, this._cv.height);
    gl.uniform1f(U.T, REDUCED ? 12 : this._aT);
    gl.uniform1f(U.AUR, c.aurora * (1 + 0.6 * this._en));
    gl.uniform1f(U.GLW, c.glow);
    gl.uniform1f(U.ON, this._onV);
    // Page égaliseur : 20 segments, sans reflet sous la base, intensité réglable (banc 2026-11-17).
    gl.uniform1f(U.SPI, (eqp ? c.eq_spec : 1) * this._spiV);
    gl.uniform1f(U.BASE, eqp ? 0 : 0.3);
    gl.uniform1f(U.NSEG, eqp ? 20 : 14);
    const [A, A2] = this._pal ? accCols(...this._pal) : accCols(c.hue, c.hue2, c.vivid);
    gl.uniform3fv(U.A, A);
    gl.uniform3fv(U.A2, A2);
    gl.uniform4f(U.SP, (pr.left - sr.left) * k, (sr.bottom - pr.bottom) * k, pr.width * k, pr.height * k);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NB, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this._px);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/* ── éditeur ── */
const LABELS = {
  level: "Volume égal entre les morceaux (son du navigateur, service pyscript.neon_media_gain)",
  news_url: "Flux RSS (URL, espace entre deux, vide = l'heure seule)", news_photo: "Photo (%)", news_veil: "Voile sous le titre (%)", news_blur: "Flou de la photo",
  news_size: "Taille du titre", news_text: "Luminosité du texte (%)", news_every: "Durée d'un titre (s)", news_fade: "Durée du fondu (s)",
  entity: "Lecteur Spotify (media_player)",
  source: "Appareil à réveiller si Spotify dort (sinon le premier de la liste)",
  album_entity: "Disque du jour (capteur dont l'état est un lien spotify:, optionnel)",
  outputs: "Lecteurs proposés dans Sorties (vide = aucun)",
  media_folder: "Dossier MP3 (media-source)",
  dlna_folder: "Dossier DLNA (media-source)",
  theme: "Thème",
  font: "Police de l'écran",
  palette_ha: "Couleurs du thème Home Assistant (remplacent les teintes)",
  eq_curve_glow: "Halo de la courbe", eq_fill: "Remplissage sous la courbe", eq_spec: "Spectre derrière la courbe",
  eq_thumb: "Taille des curseurs", eq_q: "Largeur des bandes (Q)", crossfade: "Fondu entre titres (s, 0 = coupé)", tiles_hide: "Replier les tuiles après (s sans geste, 0 = jamais)",
  sleep_after: "Éteindre l'écran après (min sans lecture ni geste, 0 = jamais)",
  eq_folder: "Dossier des préréglages .feq (URL, avec index.json)",
  visu_open: "Toucher la pochette ouvre la visu",
  visu_cover: "Taille de la pochette (fraction de l'écran)", visu_gain: "Sensibilité du spectre", visu_bloom: "Bloom",
  visu_trail: "Traînées", visu_scale: "Résolution (fraction de l'écran, plus bas = moins de chauffe)",
  hue: "Teinte", hue2: "Seconde teinte (mélangée à la première)", vivid: "Éclat des couleurs (0 = pastel d'origine, 1 = couleur pure)", glow: "Halo", glass: "Opacité du verre", blur: "Flou du verre (px)", aurora: "Aurore", fond: "Fond pochette (0 = coupé)", text: "Taille du texte",
};

class NeonMediaCardEditor extends HTMLElement {
  constructor() {
    super();
    this._config = {};
    this._hass = null;
    this._root = this.attachShadow({ mode: "open" });
  }

  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(h) {
    setLang(h);
    this._hass = h;
    if (this._form) this._form.hass = h;
    else this._render();
  }

  _schema() {
    const sl = (k) => ({ name: k, selector: { number: { min: RANGES[k][0], max: RANGES[k][1], step: RANGES[k][2], mode: "slider" } } });
    return [
      { name: "entity", selector: { entity: { domain: "media_player" } } },
      { name: "source", selector: { text: {} } },
      { name: "outputs", selector: { entity: { domain: "media_player", multiple: true } } },
      { name: "theme", selector: { select: { options: THEMES.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) } } },
      { type: "expandable", name: "lib", flatten: true, title: tx("Bibliothèque"), schema: [
        { name: "album_entity", selector: { entity: { domain: "sensor" } } },
        { name: "media_folder", selector: { text: {} } },
        { name: "dlna_folder", selector: { text: {} } }] },
      { type: "expandable", name: "look", flatten: true, title: tx("Aspect"), schema: [
        { name: "font", selector: { select: { mode: "dropdown", options: FONTS.map((f) => ({ value: f[0], label: tx(f[1]) })) } } },
        { name: "palette_ha", selector: { boolean: {} } },
        ...Object.keys(LOOK).map(sl), sl("tiles_hide"), sl("sleep_after")] },
      { type: "expandable", name: "nwx", flatten: true, title: tx("Titres en veille (flux RSS)"),
        schema: [{ name: "news_url", selector: { text: {} } }, ...Object.keys(NEWS_LOOK).map(sl)] },
      { type: "expandable", name: "eqx", flatten: true, title: tx("Égaliseur et fondu"),
        schema: [...Object.keys(EQ_LOOK).map(sl), sl("crossfade"), { name: "level", selector: { boolean: {} } }, { name: "eq_folder", selector: { text: {} } }] },
      { type: "expandable", name: "vzx", flatten: true, title: tx("Visu plein écran"), schema: [
        { name: "visu_open", selector: { select: { mode: "dropdown", options: [{ value: "screen", label: tx("Dans l'écran de la carte (⛶ pour le plein écran)") }, { value: "full", label: tx("En plein écran") }] } } },
        ...VISU_ED.map((k) => sl("visu_" + k))] },
    ];
  }

  _render() {
    if (!this._hass) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => tx(LABELS[s.name] ?? s.name);
      this._form.addEventListener("value-changed", (e) => {
        // ha-form renvoie aussi les défauts affichés : seules les valeurs choisies vont dans la config
        const next = { ...e.detail.value };
        for (const k of Object.keys(next)) if (next[k] === "" || next[k] === undefined || (Array.isArray(next[k]) && !next[k].length)
          || (!Object.hasOwn(this._config, k) && next[k] === this._defaults[k])) delete next[k];
        this._config = next;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: next }, bubbles: true, composed: true }));
      });
      this._root.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = this._schema();
    this._defaults = { theme: "graphite", font: "system", level: false, ...LOOK, hue2: (num(this._config.hue, LOOK.hue) + 55) % 360, ...EQ_LOOK, crossfade: XFADE, tiles_hide: TILES_HIDE, sleep_after: SLEEP_AFTER, ...NEWS_LOOK,
      visu_open: "screen", ...Object.fromEntries(VISU_ED.map((k) => ["visu_" + k, VISU[k]])) };
    this._form.data = { ...this._defaults, ...this._config };
  }
}

if (!customElements.get(TAG)) customElements.define(TAG, NeonMediaCard);
if (!customElements.get(TAG + "-editor")) customElements.define(TAG + "-editor", NeonMediaCardEditor);
// Un constructeur ne se déclare qu'une fois : l'ancien type passe par une sous-classe, absente du sélecteur.
if (!customElements.get(OLD_TAG)) customElements.define(OLD_TAG, class extends NeonMediaCard {});
(window.customCards = window.customCards || []).push({
  type: TAG,
  name: "Neon Media",
  description: tx("Façade d'autoradio double DIN : dossier de médias, DLNA, Spotify et webradio, spectre WebGL, égaliseur 10 bandes, fondu enchaîné."),
  preview: false,
});
console.info("%c NEON-MEDIA-CARD %c " + VERSION + " ", "background:#0b1a2e;color:#5ab0ff;font-weight:700", "color:#5ab0ff");
