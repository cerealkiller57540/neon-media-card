// Fichiers servis par HA (« Mes médias », stockage réseau d'usage Média) :
// parcours par media_source/browse_media, URL signées par media_source/resolve_media
// (signature valable 24 h, d'où une résolution par dossier chargé).
// Le son passe par le navigateur (Web Audio : égaliseur, visus), donc l'URL doit
// être de la même origine que HA. Une URL externe (serveur DLNA du NAS, etc.)
// n'envoie en général pas d'en-tête CORS : Web Audio n'en tirerait que du silence,
// et une page https refuse en plus une URL http.

const MAX_TRACKS = 1000;

// HA classe les listes de lecture (.m3u, .pls) en audio : ce ne sont pas des pistes.
const PLAYLIST_RE = /\.(m3u8?|pls|xspf|wpl|cue)$/i;
const PLAYLIST_MIME = /mpegurl|scpls|x-ms-wpl|xspf/i;
const isAudio = (c) =>
  c.can_play &&
  (c.media_class === "music" || String(c.media_content_type || "").startsWith("audio/")) &&
  !PLAYLIST_RE.test(c.title || "") &&
  !PLAYLIST_MIME.test(c.media_content_type || "");

// Dossiers système des partages Windows et Synology, et dossiers cachés.
const JUNK_DIR = /^(\$RECYCLE\.BIN|System Volume Information|@eaDir|#recycle|#snapshot|\..*)$/i;
const isFolder = (c) => c.can_expand && !JUNK_DIR.test(c.title || "");

const signedUrl = async (hass, id) => {
  const r = await hass.callWS({ type: "media_source/resolve_media", media_content_id: id });
  return new URL(typeof hass.hassUrl === "function" ? hass.hassUrl(r.url) : r.url, location.href).href;
};

export async function browseFolder(hass, id) {
  const r = await hass.callWS({ type: "media_source/browse_media", media_content_id: id });
  const kids = r.children || [];
  const audio = kids.filter(isAudio);
  return {
    id: r.media_content_id || id,
    title: r.title || "",
    folders: kids.filter(isFolder),
    items: audio.slice(0, MAX_TRACKS),
    truncated: audio.length > MAX_TRACKS,
  };
}

// URL media-source:// -> URL signée, au moment de lire la piste (signature valable 24 h).
export function lazyResolver(getHass) {
  const cache = new Map();
  return async (url) => {
    if (!url.startsWith("media-source://")) return url;
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < 20 * 3600e3) return hit.url;
    const signed = await signedUrl(getHass(), url);
    cache.set(url, { url: signed, at: Date.now() });
    return signed;
  };
}
