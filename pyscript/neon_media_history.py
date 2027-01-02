"""
Albums écoutés, pour « Ressors-moi un truc » de custom:neon-media-card.

pyscript.neon_media_history(op="add", folder="Musique/…")  -> {"ok": True}
pyscript.neon_media_history(op="get")                      -> {"played": {dossier: epoch}, "since": epoch}
Clé = chemin du dossier sous media_source/local : il survit à une régénération de l'index.
Partagé par tous les appareils, donc dans HA et non dans le navigateur. Une lecture enchaînée par HA (carte fermée
ou non) est notée ici, au bout de LISTEN_S ; les autres le sont par la carte.
"""

import time

FILE = "/config/neon_media_history.json"
LOCAL = "media-source://media_source/local/"
LISTEN_S = 30
MAX_DIRS = 5000
_h = {"since": 0, "played": None}


@pyscript_executor
def _read():
    import json
    try:
        with open(FILE, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d.get("played"), dict) else None
    except FileNotFoundError:
        return {"since": 0, "played": {}}
    except Exception:
        return None


@pyscript_executor
def _write(d):
    import json
    import os
    import threading
    tmp = f"{FILE}.{threading.get_ident()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, FILE)


def _load():
    if _h["played"] is None:
        d = _read()
        if d is None:
            raise ValueError("historique illisible : " + FILE)  # jamais écrasé par un historique vide
        _h["since"] = d.get("since") or int(time.time())
        _h["played"] = d["played"]


def _add(folder):
    _load()
    now = int(time.time())
    if now - _h["played"].get(folder, 0) < 600:
        return
    _h["played"][folder] = now
    if len(_h["played"]) > MAX_DIRS:
        old = min(_h["played"], key=_h["played"].get)
        _h["played"].pop(old)
    _write({"since": _h["since"], "played": dict(_h["played"])})


@service(supports_response="optional")
def neon_media_history(op="get", folder=None):
    """yaml
name: Historique Neon Media
description: Note ou rend la dernière écoute de chaque dossier d'album.
fields:
  op:
    description: add ou get
    example: get
  folder:
    description: dossier sous media_source/local (add)
"""
    try:
        if op == "add":
            if not isinstance(folder, str) or not folder.strip("/") or len(folder) > 1000:
                return {"ok": False, "error": "folder"}
            _add(folder.strip("/"))
            return {"ok": True}
        _load()
        return {"played": dict(_h["played"]), "since": _h["since"]}
    except Exception as e:
        log.warning("neon_media_history : %s", e)
        return {"ok": False, "error": str(e)[:200]}


def _tracks():
    try:
        return {e: c.get("track", "") for e, c in (state.getattr("sensor.neon_media_chain").get("chains") or {}).items()}
    except Exception:
        return {}


@state_trigger("sensor.neon_media_chain.chains")
def neon_media_history_chain(**kwargs):
    was = _tracks()
    task.sleep(LISTEN_S)
    now = _tracks()
    for e, t in was.items():
        if now.get(e) == t and t.startswith(LOCAL) and state.get(e) == "playing":
            d = t[len(LOCAL):].rpartition("/")[0]
            if d:
                _add(d)
