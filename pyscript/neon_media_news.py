"""
Titres d'un flux RSS pour la veille de custom:neon-media-card.

La carte appelle pyscript.neon_media_news(url) avec return_response : un navigateur ne peut pas
lire un flux d'un autre site (CORS), HA le lit pour lui. Les photos, elles, sont chargées par le navigateur.
Seules les adresses listées par l'administrateur sont lues, redirections comprises : sans cette liste,
n'importe quel utilisateur connecté ferait ouvrir au serveur une adresse du réseau local.
  pyscript:
    apps:
      neon_media:
        news_feeds:
          - https://blabbermouth.net/feed
Lecture gardée TTL secondes par adresse ; un échec est retenu RETRY secondes, et la dernière bonne
liste ressert pendant STALE secondes si le site ne répond plus.
"""

UA = "HomeAssistant-neon-media-card/1.0"
TIMEOUT = 10
TTL = 900
RETRY = 120
STALE = 6 * 3600
MAX_BYTES = 3_000_000
MAX_ITEMS = 10
MAX_URLS = 8
_feeds = {}


@pyscript_executor
def _read(url, allowed):
    import html
    import re
    import urllib.parse
    import urllib.request
    import xml.etree.ElementTree as ET
    from datetime import datetime, timezone
    from email.utils import parsedate_to_datetime

    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5"})

    class Listed(urllib.request.HTTPRedirectHandler):
        # Appelé avant d'ouvrir la nouvelle adresse : une cible non listée n'est jamais contactée.
        def redirect_request(self, rq, fp, code, msg, headers, newurl):
            if newurl not in allowed:
                raise PermissionError(newurl)
            return super().redirect_request(rq, fp, code, msg, headers, newurl)

    with urllib.request.build_opener(Listed).open(req, timeout=TIMEOUT) as r:
        raw = r.read(MAX_BYTES + 1)
        base = r.geturl()
    if len(raw) > MAX_BYTES:
        raise ValueError("flux trop gros")
    # Entités XML déclarées par le document : inutiles dans un flux, et une expansion en chaîne remplirait la mémoire.
    if b"<!DOCTYPE" in raw or b"<!ENTITY" in raw:
        raise ValueError("ce n'est pas un flux RSS")
    try:
        root = ET.fromstring(raw.strip())
    except ET.ParseError:
        raise ValueError("ce n'est pas un flux RSS")

    def tag(e):
        return e.tag.rsplit("}", 1)[-1].lower() if isinstance(e.tag, str) else ""

    def text(e, *names):
        for n in names:
            for c in e:
                if tag(c) == n and (c.text or "").strip():
                    return c.text.strip()
        return ""

    def plain(s):
        return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(s))).split())

    def web(u):
        u = urllib.parse.urljoin(base, html.unescape(u or "").strip())
        return u if u.startswith(("http://", "https://")) else ""

    def when(s):
        try:
            d = parsedate_to_datetime(s)
        except Exception:
            try:
                d = datetime.fromisoformat(s.replace("Z", "+00:00"))
            except Exception:
                return 0
        return int((d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp())

    def link(e):
        for c in e:
            if tag(c) == "link":
                u = c.get("href") if c.get("rel", "alternate") == "alternate" else ""  # Atom
                if u or (c.text or "").strip():
                    return web(u or c.text)
        return ""

    def photo(e):
        for c in e.iter():
            t = tag(c)
            if t in ("content", "thumbnail", "enclosure") and c.get("url"):
                kind = (c.get("type") or c.get("medium") or "").lower()
                if t == "thumbnail" or kind.startswith("image"):
                    return web(c.get("url"))
        for c in e:
            if tag(c) in ("description", "encoded", "content", "summary"):
                m = re.search(r"<img[^>]+src=[\"']([^\"']+)", c.text or "", re.I)
                if m:
                    return web(m.group(1))
        return ""

    chan = next((c for c in root if tag(c) == "channel"), root)
    items = []
    for e in root.iter():
        if tag(e) not in ("item", "entry"):
            continue
        title = plain(text(e, "title"))[:240]
        if not title:
            continue
        thumb = photo(e)
        # Blabbermouth ne met qu'une vignette de 420 px dans son flux ; la même photo existe en 638 px.
        big = thumb
        if ("." + (urllib.parse.urlparse(thumb).hostname or "")).endswith(".blabbermouth.net"):
            big = re.sub(r"_420x\d+(\.\w+)$", r"_638\1", thumb)
        items.append({"title": title, "image": big, "thumb": thumb, "link": link(e),
                      "date": when(text(e, "pubdate", "published", "updated", "date"))})
    # tri stable : sans dates, l'ordre du flux est gardé
    items.sort(key=lambda x: -x["date"])
    if not items:
        raise ValueError("flux sans article")
    # « SITE.NET RSS Feed » -> « Site » : le nom s'affiche sous chaque titre
    src = re.sub(r"[\s|:-]*(\b(rss|atom)\b)?\s*\bfeed$", "", plain(text(chan, "title")), flags=re.I).strip()
    src = re.sub(r"\.(com|net|org|fr|co\.uk)$", "", src, flags=re.I)
    if src.isupper() and len(src) > 5:
        src = src.capitalize()
    return {"source": src[:60], "items": items[:MAX_ITEMS]}


def _allowed():
    raw = ((pyscript.config.get("apps") or {}).get("neon_media") or {}).get("news_feeds") or []
    urls = [str(u).strip() for u in (raw if isinstance(raw, list) else [raw])]
    return [u for u in urls if u.startswith(("http://", "https://"))]


@service(supports_response="only")
def neon_media_news(url=""):
    """yaml
name: Neon Media, titres d'un flux RSS
description: Lit un flux RSS ou Atom listé dans news_feeds (configuration pyscript) et renvoie ses 10 articles les plus récents (titre, photo, lien, date), avec cache.
fields:
  url: {description: Adresse du flux, example: "https://blabbermouth.net/feed", required: true, selector: {text: {}}}
"""
    import time

    url = str(url or "").strip()
    if not url.startswith(("http://", "https://")) or len(url) > 500:
        return {"items": [], "error": "adresse invalide"}
    allowed = _allowed()
    if url not in allowed:
        return {"items": [], "error": "flux absent de news_feeds (configuration pyscript)"}
    now = time.time()
    c = _feeds.get(url)
    if c and now < c["next"]:
        return c["res"]
    try:
        res = _read(url, allowed)
        good = now
        nxt = now + TTL
    except Exception as e:
        # L'adresse visée par une redirection refusée ne va qu'au journal : elle peut révéler un hôte interne.
        moved = isinstance(e, PermissionError)
        log.warning(f"neon_media_news {url!r} : " + (f"redirection vers {e}, absente de news_feeds" if moved else str(e)))
        err = "redirection vers une adresse absente de news_feeds" if moved else str(e)[:200]
        good = c["good"] if c else 0
        res = c["res"] if c and c["res"]["items"] and now - good < STALE else {"items": [], "error": err}
        nxt = now + RETRY
    if url not in _feeds and len(_feeds) >= MAX_URLS:
        _feeds.pop(next(iter(_feeds)))
    _feeds[url] = {"res": res, "good": good, "next": nxt}
    return res
