"""
Index de la bibliothèque musicale pour custom:neon-media-card.

Le navigateur ne peut parcourir /media qu'un dossier à la fois (media_source/browse_media),
ce qui plafonne la carte à 80 dossiers / 1000 titres. Ce script parcourt le disque côté
serveur et écrit un seul fichier, /config/neon_media_index.json, que la carte reçoit d'un coup par
pyscript.neon_media_library (return_response). Il reste hors de /config/www, servi sans connexion.
Il régénère aussi la liste des préréglages d'égaliseur (eq/index.json) : HTTP ne liste pas un dossier.

Format (v1) : {"v":1, "root": id media-source de ROOT_DIR, "generated": ISO, "count": n,
  "dirs": [chemins relatifs à ROOT_DIR, "" = racine], "t": [[i_dir, nom_fichier], …],
  "lists": [[i_dir, nom.m3u], …], "img": {"i_dir": nom de l'image du dossier}}
"img" est facultatif (ajouté après coup, toujours v1) : pochette de repli quand le MP3 n'en a pas ;
absent pour un dossier fourre-tout.
Identifiant d'un titre = root + "/" + dirs[i] + "/" + nom (sans segment vide) : c'est
l'identifiant que media_source/browse_media donnerait, la carte le signe à la lecture.
Pas de tags ID3 ici : lire 20 000 fichiers sur un partage réseau chaque nuit coûterait cher.
"""

import json
import os
import re
import threading
import time

ROOT_DIR = "/media"
ROOT_ID = "media-source://media_source/local"
OUT = "/config/neon_media_index.json"
# Jusqu'à la 0.25, l'index était écrit ici, lisible sans connexion : supprimé au démarrage et à chaque passage.
OLD_PUBLIC = ("/config/www/neon-media-card/index.json", "/config/www/neon-media-card/index.json.gz")
EQ_DIR = "/config/www/neon-media-card/eq"

AUDIO_EXT = {".mp3", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".wav", ".webm"}
LIST_EXT = {".m3u", ".m3u8"}
# Image de dossier, par ordre de préférence (Windows Media Player écrit AlbumArt_{GUID}_Large/Small.jpg).
COVER_RE = [re.compile(p, re.I) for p in (r"^cover\.(jpe?g|png|webp)$", r"^folder\.(jpe?g|png|webp)$",
            r"^front\.(jpe?g|png|webp)$", r"^albumart_.*_large\.jpe?g$", r"^albumartsmall\.jpe?g$", r"^albumart.*\.jpe?g$")]
# Dossier fourre-tout (genre, artiste) : son image est celle d'un seul des albums, elle serait fausse pour les autres titres.
# Reconnu à ses sous-dossiers de musique, hors disques d'un même album, ou au nombre d'albums que Windows Media Player
# y a vus (un GUID par album ; de vrais albums en ont jusqu'à 5).
DISC_DIR = re.compile(r"^(bonus[\s_.-]*)?(cd|dvd|dis[ck]|disque)[\s_.-]*\w{0,2}$", re.I)
WMP_GUID = re.compile(r"^albumart_(\{[^}]+\})_", re.I)
MIXED_GUIDS = 6
# Un NAS en veille refuse la première lecture le temps que ses disques démarrent (≈22 s) : on la refait.
RETRIES, RETRY_WAIT = 4, 10
# En dessous de cette part de l'ancien index, un passage qui a eu des erreurs est jugé incomplet et n'est pas écrit.
KEEP_RATIO = 0.9
# Mêmes exclusions que media-source.js : dossiers système Windows/Synology et dossiers cachés.
JUNK_DIR = re.compile(r"^(\$RECYCLE\.BIN|System Volume Information|@eaDir|#recycle|#snapshot|\..*)$", re.I)


@pyscript_executor
def _drop_public():
    left = []
    for p in OLD_PUBLIC:
        try:
            os.remove(p)
        except FileNotFoundError:
            pass
        except OSError as e:
            left.append(f"{p} : {e}")
    return left


@pyscript_executor
def _read_index():
    with open(OUT, encoding="utf-8") as f:
        return json.load(f)


@pyscript_executor
def _build_index():
    # Fonction native (thread) : open() et os.* y sont permis, et ce helper doit y vivre,
    # une fonction pyscript ordinaire n'étant pas appelable depuis ce thread.
    def _atomic(path, data, mode="w"):
        tmp = f"{path}.{threading.get_ident()}.tmp"  # deux passages peuvent se croiser (nuit, appui long)
        with open(tmp, mode, **({} if "b" in mode else {"encoding": "utf-8"})) as f:
            f.write(data)
        os.replace(tmp, path)

    def _scan(path, tries):
        for n in range(tries):
            try:
                with os.scandir(path) as it:
                    return list(it)
            except OSError as e:
                last = e
                if n + 1 < tries:
                    time.sleep(RETRY_WAIT)
        raise last

    t0 = time.time()
    dirs, tracks, lists, imgs, errors = [], [], [], {}, 0
    stack = [""]
    while stack:
        rel = stack.pop()
        try:
            # Racine et partages seulement : réessayer chaque dossier illisible ferait durer le passage des heures.
            entries = _scan(os.path.join(ROOT_DIR, rel) if rel else ROOT_DIR, RETRIES if "/" not in rel else 1)
        except OSError:
            errors += 1
            continue
        files, subs, pics = [], [], []
        for e in entries:
            try:
                if e.is_dir(follow_symlinks=False):
                    if not JUNK_DIR.match(e.name):
                        subs.append(e.name)
                elif e.is_file(follow_symlinks=False):
                    ext = os.path.splitext(e.name)[1].lower()
                    if ext in AUDIO_EXT or ext in LIST_EXT:
                        files.append((ext in LIST_EXT, e.name))
                    elif ext in (".jpg", ".jpeg", ".png", ".webp"):
                        pics.append(e.name)
            except OSError:
                errors += 1
        if files:
            di = len(dirs)
            dirs.append(rel)
            for is_list, name in sorted(files, key=lambda f: f[1].lower()):
                (lists if is_list else tracks).append([di, name])
            guids = {m.group(1).lower() for m in [WMP_GUID.match(p) for p in pics] if m}
            for rx in COVER_RE if len(guids) < MIXED_GUIDS else ():
                hit = sorted([p for p in pics if rx.match(p)], key=str.lower)
                if hit:
                    imgs[str(di)] = hit[0]
                    break
        # Pile : sous-dossiers empilés à l'envers pour sortir en ordre alphabétique (album par album).
        for name in sorted(subs, key=str.lower, reverse=True):
            stack.append(rel + "/" + name if rel else name)
    mixed = set()
    for d in dirs:
        while "/" in d:
            d, name = d.rsplit("/", 1)
            if not DISC_DIR.match(name):
                mixed.add(d)
    imgs = {k: v for k, v in imgs.items() if dirs[int(k)] not in mixed}
    doc = {
        "v": 1,
        "root": ROOT_ID,
        "generated": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "count": len(tracks),
        "dirs": dirs,
        "t": tracks,
        "lists": lists,
        "img": imgs,
    }
    raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    try:
        with open(OUT, encoding="utf-8") as f:
            old = len(json.load(f)["t"])
    except (OSError, ValueError, KeyError, TypeError):
        old = 0
    # Partage injoignable (erreurs) ou pas monté (dossier vide, sans erreur) : l'index précédent reste en place.
    kept = old > 0 and (not tracks or (errors > 0 and len(tracks) < old * KEEP_RATIO))
    if not kept:
        _atomic(OUT, raw)

    feq = 0
    if os.path.isdir(EQ_DIR):
        names = sorted([n for n in os.listdir(EQ_DIR) if n.lower().endswith(".feq")], key=str.lower)
        feq = len(names)
        _atomic(os.path.join(EQ_DIR, "index.json"), json.dumps(names, ensure_ascii=False, indent=0))
    return {"tracks": len(tracks), "dirs": len(dirs), "lists": len(lists), "covers": len(imgs), "feq": feq,
            "errors": errors, "kept": old if kept else 0, "bytes": len(raw), "seconds": round(time.time() - t0, 1)}


async def _clean():
    for e in await _drop_public():
        log.error(f"neon_media_index : ancien index public non supprimé, à effacer à la main : {e}")


async def _run(origin):
    await _clean()
    try:
        r = await _build_index()
    except Exception as e:
        log.error(f"neon_media_index ({origin}) : {e}")
        state.set("sensor.neon_media_index", "erreur", {"friendly_name": "Neon Media : index", "error": str(e)[:200]})
        return
    if r["kept"]:
        log.warning(f"neon_media_index ({origin}) : dossier de musique illisible ou incomplet ({r['tracks']} titres, {r['errors']} erreurs), index précédent gardé ({r['kept']} titres)")
    else:
        log.info(f"neon_media_index ({origin}) : {r}")
    attrs = {"friendly_name": "Neon Media : index", "unit_of_measurement": "titres", "icon": "mdi:music-box-multiple",
             "origin": origin, "updated": time.strftime("%Y-%m-%d %H:%M:%S")}
    attrs.update(r)
    state.set("sensor.neon_media_index", r["kept"] or r["tracks"], attrs)


@time_trigger("cron(30 4 * * *)")
async def neon_media_index_nightly():
    await _run("nuit")


@time_trigger("startup")
def neon_media_index_startup():
    _clean()
    # Laisser le partage réseau se monter avant de parcourir /media.
    task.sleep(120)
    _run("démarrage")


@service
async def neon_media_index():
    """Régénère l'index de la bibliothèque et la liste des préréglages .feq de neon-media-card."""
    await _run("service")


@service(supports_response="only")
def neon_media_library():
    """yaml
name: Neon Media, bibliothèque
description: Renvoie l'index de la bibliothèque musicale, régénéré par neon_media_index.
"""
    try:
        return _read_index()
    except FileNotFoundError:
        return {"error": "index absent"}  # premier passage pas encore terminé
    except Exception as e:
        log.warning(f"neon_media_library : {e}")
        return {"error": "index illisible"}
