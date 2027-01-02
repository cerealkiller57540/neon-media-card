"""
Volume égal entre les morceaux pour custom:neon-media-card (son du navigateur).

pyscript.neon_media_gain(ids=[media-source://media_source/local/..., ...]) avec return_response
  -> {"gains": {id: [lufs, crête]}, "left": n}
Les titres déjà mesurés reviennent aussitôt ; UN SEUL titre manquant est mesuré par appel (le premier
de la liste), la carte rappelle tant que left > 0. Un seul ffmpeg tourne à la fois, tous lecteurs confondus.
[null, null] = fichier illisible ou muet : il n'est pas remesuré avant RETRY_MISS.

lufs = sonie intégrée EBU R128, crête en dBFS. La carte en déduit le gain ; les fichiers ne sont jamais modifiés.
Cache disque GAINS, clé = chemin sous /media, avec la taille : un fichier remplacé est remesuré.
"""

GAINS = "/config/neon_media_gains.json"
ROOT = "/media"
PREFIX = "media-source://media_source/local/"
EXTS = (".mp3", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".wav", ".webm")
MAX_IDS = 50
MAX_S = 1200       # un mix d'une heure est jugé sur ses 20 premières minutes
TIMEOUT = 90
RETRY_MISS = 7 * 86400
_busy = {"on": False}


@pyscript_executor
def _gains(ids, measure):
    import json
    import os
    import re
    import subprocess
    import threading
    import time

    def load():
        try:
            with open(GAINS, encoding="utf-8") as f:
                c = json.load(f)
            return c if isinstance(c, dict) else {}
        except Exception:
            return {}

    root = os.path.realpath(ROOT)
    cache = load()
    out, todo = {}, []
    for i in ids:
        rel = i[len(PREFIX):]
        if not rel.lower().endswith(EXTS):
            continue
        h = cache.get(rel)
        if h:
            try:
                if os.path.getsize(os.path.join(root, rel)) != h[2]:
                    h = None
            except OSError:
                pass  # partage injoignable : la mesure connue reste valable
        if h and (h[0] is not None or time.time() - h[3] < RETRY_MISS):
            out[i] = h[:2]
        else:
            todo.append((i, rel))
    if not measure or not todo:
        return {"gains": out, "left": len(todo)}

    i, rel = todo[0]
    path = os.path.realpath(os.path.join(root, rel))
    lufs = peak = None
    # realpath : ni « .. » ni lien ne fait sortir de /media.
    if not path.startswith(root + os.sep) or not os.path.isfile(path):
        out[i] = [None, None]  # pas mis en cache : le fichier peut revenir
        return {"gains": out, "left": len(todo) - 1}
    size = os.path.getsize(path)
    try:
        r = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-threads", "1", "-t", str(MAX_S), "-i", "file:" + path,
                            "-map", "0:a:0", "-af", "ebur128=peak=sample:framelog=quiet", "-f", "null", "-"],
                           capture_output=True, text=True, errors="replace", timeout=TIMEOUT)
        s = r.stderr[r.stderr.rfind("Summary:"):] if "Summary:" in r.stderr else ""
        a = re.search(r"I:\s*(-?[\d.]+) LUFS", s)
        b = re.search(r"Peak:\s*(-?[\d.]+) dBFS", s)
        if a and b and float(a.group(1)) > -60:
            lufs, peak = float(a.group(1)), float(b.group(1))
    except subprocess.TimeoutExpired:
        pass
    cache = load()
    cache[rel] = [lufs, peak, size, int(time.time())]
    tmp = f"{GAINS}.{threading.get_ident()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, GAINS)
    out[i] = [lufs, peak]
    return {"gains": out, "left": len(todo) - 1}


@service(supports_response="only")
def neon_media_gain(ids=None):
    """yaml
name: Neon Media, volume égal
description: Rend la sonie (LUFS) et la crête (dBFS) de titres du dossier de médias ; mesure au plus un titre manquant par appel.
fields:
  ids:
    description: ids media-source://media_source/local/… dans l'ordre d'écoute (50 au plus)
    required: true
    selector: {object: {}}
"""
    if not isinstance(ids, list):
        return {"gains": {}, "left": 0, "error": "ids"}
    want = []
    for i in ids[:MAX_IDS]:
        if isinstance(i, str) and i.startswith(PREFIX) and "\0" not in i and i not in want:
            want.append(i)
    try:
        r = _gains(want, False)
        if not r["left"]:
            return r
        for _ in range(400):
            if not _busy["on"]:
                break
            task.sleep(0.3)
        else:
            return r
        _busy["on"] = True
        try:
            return _gains(want, True)
        finally:
            _busy["on"] = False
    except Exception as e:
        log.warning(f"neon_media_gain : {e}")
        return {"gains": {}, "left": 0, "error": str(e)[:200]}
