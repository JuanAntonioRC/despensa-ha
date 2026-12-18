"""«Whisper (dictado)»: el STT de faster_whisper, pero un silencio no corta el dictado.

Si Whisper no saca texto (ruido, o te callas pensando), HA cierra la ronda con «No text recognized» y el móvil lo
enseña cada pocos segundos. Aquí ese vacío sale como SILENCIO: el agente del dictado no contesta nada (HA se salta
la voz) y la tarjeta vuelve a abrir el micro. Solo lo usa la canalización «Cocina (dictado)».
"""
from __future__ import annotations

from collections.abc import AsyncIterable

from homeassistant.components import stt
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

INTERIOR = "stt.faster_whisper"
SILENCIO = "…"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    add([WhisperDictado(entry)])


class WhisperDictado(stt.SpeechToTextEntity):
    _attr_has_entity_name = True
    _attr_name = "Whisper (dictado)"
    _attr_icon = "mdi:microphone-message"

    def __init__(self, entry: ConfigEntry) -> None:
        self._attr_unique_id = f"{entry.entry_id}_stt_dictado"

    def _whisper(self) -> stt.SpeechToTextEntity:
        if (e := stt.async_get_speech_to_text_entity(self.hass, INTERIOR)) is None:
            raise HomeAssistantError(f"No está {INTERIOR}")
        return e

    # Lo que acepta, igual que el de dentro (Wyoming: wav pcm 16 bit 16 kHz mono).
    supported_languages = property(lambda self: ["es"])
    supported_formats = property(lambda self: [stt.AudioFormats.WAV])
    supported_codecs = property(lambda self: [stt.AudioCodecs.PCM])
    supported_bit_rates = property(lambda self: [stt.AudioBitRates.BITRATE_16])
    supported_sample_rates = property(lambda self: [stt.AudioSampleRates.SAMPLERATE_16000])
    supported_channels = property(lambda self: [stt.AudioChannels.CHANNEL_MONO])

    @property
    def audio_processing(self) -> stt.SpeechAudioProcessing:
        return self._whisper().audio_processing

    def async_get_audio_processing(self, metadata: stt.SpeechMetadata) -> stt.SpeechAudioProcessing:
        return self._whisper().async_get_audio_processing(metadata)

    async def async_process_audio_stream(
        self, metadata: stt.SpeechMetadata, stream: AsyncIterable[bytes]
    ) -> stt.SpeechResult:
        r = await self._whisper().internal_async_process_audio_stream(metadata, stream)
        if r.result == stt.SpeechResultState.SUCCESS and not (r.text or "").strip():
            return stt.SpeechResult(SILENCIO, stt.SpeechResultState.SUCCESS)
        return r
