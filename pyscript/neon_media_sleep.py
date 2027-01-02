"""
Minuterie d'arrêt pour custom:neon-media-card, sur un lecteur de la maison ou Spotify.

Tenue par HA et non par la carte : une page cachée perd sa connexion au bout de 5 min, l'arrêt ne partirait pas.

pyscript.neon_media_sleep(op="set", entity_id, minutes) : minutes=0 annule -> {"ok": True, "at": epoch | None}
pyscript.neon_media_sleep(op="get")                                       -> {"timers": {entity: epoch}}
sensor.neon_media_sleep, attribut timers = {entity: epoch de l'échéance} : toute carte ouverte y lit le compte à rebours.

À l'échéance, le titre en cours finit s'il lui reste moins de FINISH_MAX_S ; une station ou un long mix s'arrête
tout de suite. Le lecteur est arrêté juste AVANT la fin, chaîne lâchée d'abord, sinon HA lancerait le titre suivant.
Un lecteur qui ne joue pas à l'échéance n'est pas touché. Éteint plus de OFF_S (une coupure Wi-Fi passe par off) :
minuterie annulée, elle ne doit pas couper une écoute relancée plus tard.
"""

import time
from datetime import datetime

SENSOR = "sensor.neon_media_sleep"
MAX_MIN = 720
FINISH_MAX_S = 480
OFF_S = 90
MP_STOP = 4096
LIVE = ("playing", "buffering")

_timers = {}


def _publish():
    state.set(SENSOR, value=len(_timers), new_attributes={"timers": dict(_timers), "friendly_name": "Neon Media sleep", "icon": "mdi:sleep"})


def _left(e):
    # Secondes restantes du titre ; None si le lecteur ne les donne pas (station, flux).
    try:
        a = state.getattr(e)
        pos, dur, upd = a.get("media_position"), a.get("media_duration"), a.get("media_position_updated_at")
        if pos is None or not dur or not upd:
            return None
        at = upd.timestamp() if hasattr(upd, "timestamp") else datetime.fromisoformat(str(upd)).timestamp()
        return at + float(dur) - float(pos) - time.time()
    except Exception:
        return None


def _halt(e):
    if service.has_service("pyscript", "neon_media_chain"):
        service.call("pyscript", "neon_media_chain", op="stop", entity_id=e, blocking=True)
    can = int(state.getattr(e).get("supported_features") or 0)
    service.call("media_player", "media_stop" if can & MP_STOP else "media_pause", entity_id=e)


def _mine(e, at):
    return _timers.get(e) == at


def _run(e, at):
    off = None
    while _mine(e, at) and time.time() < at:
        task.sleep(max(0.5, min(10, at - time.time())))
        if state.get(e) == "off":
            off = off or time.time()
            if time.time() - off > OFF_S:
                log.info("neon_media_sleep %s : annulée, lecteur éteint", e)
                break
        else:
            off = None
    else:
        end = time.time() + FINISH_MAX_S
        while _mine(e, at) and state.get(e) in LIVE:
            left = _left(e)
            # Position pas encore rafraîchie au changement de titre : un reste négatif vaut « maintenant ».
            if left is None or left < 2.5 or time.time() + left > end + 5:
                log.info("neon_media_sleep %s : arrêt", e)
                _halt(e)
                break
            task.sleep(max(0.3, min(5, left - 2)))
    if _mine(e, at):
        _timers.pop(e)
        _publish()


@service(supports_response="optional")
def neon_media_sleep(op="get", entity_id=None, minutes=0):
    """yaml
name: Minuterie Neon Media
description: Arrête un lecteur au bout de n minutes, à la fin du titre en cours.
fields:
  op:
    description: set ou get
    example: get
  entity_id:
    description: le media_player à arrêter (set)
  minutes:
    description: délai, 0 = annuler (set)
"""
    if op == "get":
        return {"timers": dict(_timers)}
    e = entity_id if isinstance(entity_id, str) else ""
    if op != "set" or not e.startswith("media_player.") or state.get(e) is None:
        return {"ok": False, "error": "entity_id" if op == "set" else "op"}
    try:
        m = float(minutes or 0)
    except (TypeError, ValueError):
        return {"ok": False, "error": "minutes"}
    if not 0 <= m <= MAX_MIN:
        return {"ok": False, "error": "minutes"}
    if not m:
        _timers.pop(e, None)
        _publish()
        return {"ok": True, "at": None}
    at = round(time.time() + m * 60, 1)
    _timers[e] = at
    _publish()
    task.create(_run, e, at)
    return {"ok": True, "at": at}


# Rechargement du fichier : les échéances encore à venir sont reprises depuis le capteur.
try:
    for _e, _at in dict(state.getattr(SENSOR).get("timers") or {}).items():
        if float(_at) > time.time():
            _timers[_e] = float(_at)
            task.create(_run, _e, float(_at))
except Exception:
    pass
_publish()
