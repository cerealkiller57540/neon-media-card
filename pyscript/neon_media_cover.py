"""
Pochette de secours pour custom:neon-media-card, cherchée sur Discogs.

La carte appelle pyscript.neon_media_cover(artist, album, title) avec return_response
quand un titre n'a ni image intégrée (APIC/PICTURE) ni image de dossier.
Le jeton Discogs personnel vient de la configuration pyscript ; il reste côté serveur, la carte ne le voit jamais :
  pyscript:
    apps:
      neon_media:
        discogs_token: !secret discogs_token

Cache disque (COVERS) : une pochette trouvée y reste ; pour en corriger une, retirer sa clé
« artiste|album » du fichier. Un échec est retenu RETRY_MISS secondes, pour ne pas
reposer la même question à chaque titre de l'album (Discogs : 60 requêtes/min).
"""

COVERS = "/config/neon_media_covers.json"
UA = "HomeAssistant-neon-media-card/1.0"
TIMEOUT = 10
RETRY_MISS = 30 * 86400
MIN_GAP = 1.1  # secondes entre deux requêtes Discogs
_gap = {"last": 0}


@pyscript_executor
def _lookup(artist, album, title, token, gap):
    import json
    import os
    import re
    import threading
    import time
    import urllib.parse
    import urllib.request

    key = (artist.strip().lower() + "|" + (album or title or "").strip().lower())[:300]
    try:
        with open(COVERS, encoding="utf-8") as f:
            cache = json.load(f)
    except Exception:
        cache = {}
    hit = cache.get(key)
    if hit and (hit.get("url") or time.time() - hit.get("t", 0) < RETRY_MISS):
        return {"url": hit.get("url", ""), "cached": True}

    # Sans jeton configuré : pas de pochette, sans rien journaliser à chaque titre.
    if not token:
        return {"url": ""}

    def norm(x):
        return "".join([ch for ch in x.lower() if ch.isalnum()])

    # Discogs renvoie des homonymes et des compilations : le titre du résultat
    # (« Artiste - Album ») doit contenir l'album cherché, ou l'artiste à défaut d'album.
    must = norm(album or artist)

    # Les tags ajoutent des mentions d'édition ou de disque (« (Australian) », « [Deluxe Edition] »,
    # « - Disc 2 ») absentes des titres Discogs : elles font échouer la recherche exacte.
    plain = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", album or "")
    plain = re.sub(r"[\s\-,:]+(cd|dis[ck])\s*\d+\b.*$", " ", plain, flags=re.I)
    plain = re.sub(r"\s+", " ", plain).strip(" -,:")

    def search(params, must):
        wait = MIN_GAP - (time.time() - gap["last"])
        if wait > 0:
            time.sleep(wait)
        gap["last"] = time.time()
        params["per_page"] = "5"
        req = urllib.request.Request(
            "https://api.discogs.com/database/search?" + urllib.parse.urlencode(params),
            headers={"Authorization": "Discogs token=" + token, "User-Agent": UA})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            res = json.load(r).get("results", [])
        found = ""
        for x in res:
            u = x.get("cover_image") or ""
            name = x.get("title", "")
            if u and "spacer.gif" not in u and must in norm(name):
                # Titre identique préféré : un nom court (« Live ») est contenu dans beaucoup d'autres.
                if norm(name.split(" - ", 1)[-1]) == must:
                    return u
                found = found or u
        return found

    # master = pochette de référence ; format Album d'abord, sinon un 45 tours du même nom peut
    # sortir en tête (photo de l'étiquette) ; release en repli (pressages sans master)
    if album:
        names = [album]
        if norm(plain) and norm(plain) != must:
            names.append(plain)
        kinds = ({"type": "master", "format": "Album"}, {"type": "master"}, {"type": "release"})
        tries = [({**kind, "artist": artist, "release_title": n}, norm(n))
                 for n in names for kind in kinds]
    else:
        tries = [({"type": "release", "artist": artist, "track": title}, must)]
    url = ""
    for p, m in tries:
        url = search(p, m)
        if url:
            break

    # relu juste avant l'écriture, nom temporaire propre au thread : plusieurs lecteurs cherchent en même temps
    try:
        with open(COVERS, encoding="utf-8") as f:
            cache = json.load(f)
    except Exception:
        pass
    cache[key] = {"url": url, "t": int(time.time())}
    tmp = f"{COVERS}.{threading.get_ident()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False)
    os.replace(tmp, COVERS)
    return {"url": url, "cached": False}


@service(supports_response="only")
def neon_media_cover(artist="", album="", title=""):
    """yaml
name: Neon Media, pochette Discogs
description: Cherche la pochette d'un album sur Discogs (jeton de la configuration pyscript), avec cache.
fields:
  artist: {description: Artiste, example: IAMX, required: true, selector: {text: {}}}
  album: {description: Album (sinon on cherche par titre), example: Alive In New Light, selector: {text: {}}}
  title: {description: Titre du morceau, selector: {text: {}}}
"""
    if not artist or not (album or title):
        return {"url": ""}
    try:
        app = (pyscript.config.get("apps") or {}).get("neon_media") or {}
        return _lookup(artist, album, title, str(app.get("discogs_token") or "").strip(), _gap)
    except Exception as e:
        log.warning(f"neon_media_cover {artist!r} / {album or title!r} : {e}")
        return {"url": "", "error": str(e)[:200]}
