"""«Dictado de la compra»: el asistente de conversación del móvil de la cocina.

Lo primero que se dice pasa por el agente de HA, así las luces y los temporizadores siguen yendo. Si era para la
lista («apunta leche…») o HA no lo entiende («leche, tomate frito…»), empieza el dictado: lo siguiente entra en la
lista sin verbo (la tarjeta no deja de escuchar y manda cada trozo) hasta «ya está», «nada más», «listo»…
o hasta que se toca el botón otra vez (la tarjeta le manda entonces «ya está»).

Con un intérprete en las opciones (scripts/compra_codex.py, en chatty), cada trozo pasa antes por Codex, que decide qué
es compra y qué es charla, corrige lo que Whisper oye mal y entiende «¿queda papel?» «no». Si falla, vale lo de arriba.
"""
from __future__ import annotations

import asyncio
import logging
import time
from collections import deque

from aiohttp import ClientTimeout

from homeassistant.components import conversation
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import intent
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import ulid

from .inventario import decidir, fin_dictado, no_es_espanol
from .stt import SILENCIO
from .voz import _y, apuntar

_LOGGER = logging.getLogger(__name__)

# Segundos sin hablar tras los que se olvida el dictado; la tarjeta deja de reabrir el micro a la vez.
# ponytail: fijo y una sola sesión (solo lo usa el móvil de la cocina); por satélite si algún día hay dos.
SESION = 60


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    add([Dictado(entry)])


class Dictado(conversation.ConversationEntity):
    _attr_has_entity_name = True
    _attr_name = "Dictado de la compra"
    _attr_icon = "mdi:cart-plus"

    def __init__(self, entry: ConfigEntry) -> None:
        self._attr_unique_id = f"{entry.entry_id}_dictado"
        self._ultimo = -SESION  # última vez que se le habló dictando (time.monotonic)
        self._turno = asyncio.Lock()  # los trozos llegan en paralelo: de uno en uno y en orden, que el contexto importa
        self._oido: deque[str] = deque(maxlen=8)  # lo último que se oyó en este dictado; no se guarda en disco

    @property
    def supported_languages(self) -> list[str]:
        return ["es"]

    async def async_process(self, ui: conversation.ConversationInput) -> conversation.ConversationResult:
        from . import _despensa  # aquí y no arriba: __init__ importa las plataformas

        cid = ui.conversation_id or ulid.ulid_now()
        callado = not ui.text.strip(" .," + SILENCIO)
        if not callado and (d := _despensa(self.hass)).interprete and d.lista:
            async with self._turno:
                if r := await self._con_codex(d, ui, cid):
                    return r
        ahora = time.monotonic()

        if callado or no_es_espanol(ui.text):
            # Nada que oír (stt.py) o ruido que Whisper ha convertido en otro idioma: sin voz, así HA no dice nada,
            # y el dictado sigue si estaba en marcha.
            # No alarga la sesión: cuenta desde lo último que se dijo de verdad.
            return conversation.ConversationResult(
                intent.IntentResponse(language=ui.language), cid,
                continue_conversation=ahora - self._ultimo < SESION)

        if ahora - self._ultimo >= SESION and not fin_dictado(ui.text)[1]:
            r = await conversation.async_converse(
                self.hass, ui.text, cid, ui.context, ui.language,
                agent_id=conversation.HOME_ASSISTANT_AGENT, device_id=ui.device_id, satellite_id=ui.satellite_id)
            resp = r.response
            if resp.intent and resp.intent.intent_type == "DespensaApuntar":
                self._ultimo = ahora
                resp.async_set_speech("")  # en silencio: ver más abajo
                return conversation.ConversationResult(resp, cid, continue_conversation=True)
            if not (resp.response_type == intent.IntentResponseType.ERROR
                    and resp.error_code == intent.IntentResponseErrorCode.NO_INTENT_MATCH):
                return conversation.ConversationResult(resp, cid)
            # HA no lo entiende: una lista dicha sin verbo.

        d = _despensa(self.hass)
        resp = intent.IntentResponse(language=ui.language)
        if not d.lista:
            resp.async_set_speech("No hay lista de la compra configurada en Despensa.")
            return conversation.ConversationResult(resp, cid)
        resto, fin = fin_dictado(ui.text)
        cosas, nuevas = await apuntar(d, resto, ui.context) if resto else ([], [])
        dicho = (_y(nuevas).capitalize() + ". ") if nuevas else ("Ya estaba. " if cosas else "")
        if fin:
            self._ultimo = -SESION
            resp.async_set_speech(dicho + "Listo.")
        else:
            self._ultimo = ahora
            # Lo nuevo se apunta en silencio: la lista en pantalla ya lo enseña, y sin voz el micro se reabre en cuanto
            # Whisper acaba (~1 s) en vez de tras decir «X. ¿Algo más?» (~3 s más). Solo habla si hay algo que contar.
            resp.async_set_speech("" if nuevas else (dicho or "No te he entendido. ") + "¿Algo más?")
        return conversation.ConversationResult(resp, cid, continue_conversation=not fin)

    async def _con_codex(self, d, ui: conversation.ConversationInput, cid: str) -> conversation.ConversationResult | None:
        """Un trozo, entendido por Codex. None si no contesta: se sigue sin él."""
        primero = time.monotonic() - self._ultimo >= SESION
        if primero:
            self._oido.clear()
        resp = intent.IntentResponse(language=ui.language)
        if ui.text.strip(" .").casefold() == "ya está":  # también lo manda la tarjeta al cerrar el micro
            self._ultimo = -SESION
            resp.async_set_speech("Listo.")
            return conversation.ConversationResult(resp, cid)
        pendientes = await d._pendientes()
        try:
            async with async_get_clientsession(self.hass).post(
                    d.interprete, timeout=ClientTimeout(total=12),
                    headers={"Authorization": f"Bearer {d.entry.options.get('interprete_clave', '')}"},
                    json={"lista": [i["summary"] for i in pendientes], "antes": list(self._oido), "trozo": ui.text}) as r:
                r.raise_for_status()
                res = await r.json()
            nuevas, ya, quitar = decidir(res, pendientes)
        except Exception as err:  # red, Codex sin cuota, JSON roto…: el dictado no puede depender de esto
            _LOGGER.warning("El intérprete del dictado no contesta, se apunta tal cual: %s: %s", type(err).__name__, err)
            return None
        if res.get("casa") and primero:  # solo al empezar, como sin Codex: a medias puede ser charla
            r = await conversation.async_converse(
                self.hass, ui.text, cid, ui.context, ui.language,
                agent_id=conversation.HOME_ASSISTANT_AGENT, device_id=ui.device_id, satellite_id=ui.satellite_id)
            if r.response.response_type != intent.IntentResponseType.ERROR:
                return conversation.ConversationResult(r.response, cid)
        for servicio, cosas in (("remove_item", [i["uid"] for i in quitar]), ("add_item", nuevas)):
            for c in cosas:
                await self.hass.services.async_call(
                    "todo", servicio, {"entity_id": d.lista, "item": c}, blocking=True, context=ui.context)
        self._oido.append(ui.text)
        fin = res.get("fin") is True
        self._ultimo = -SESION if fin else time.monotonic()
        # Lo nuevo ya se ve entrar en la lista; aquí solo lo que no se vería.
        resp.async_set_speech(" ".join(filter(None, [
            quitar and f"Quitado: {_y([i['summary'] for i in quitar])}.",
            ya and f"Ya estaba: {_y(ya)}.",
            fin and "Listo."])))
        return conversation.ConversationResult(resp, cid, continue_conversation=not fin)
