# despensa-ha

Integración HACS (repo custom). Sustituyó a Grocy, que se retiró entero el 2026-09-22 (el script de migración está en el historial de git, commit de la v0.1.0). Dominio `despensa`. Plan completo y registro de avance en la wiki: https://outline.jarclab.com/doc/despensa-en-home-assistant-plan-ur2hknNWXD — actualizar el registro en cada paso.

## Dónde está cada cosa

- `inventario.py`: toda la lógica, **sin HA**. `python3 inventario.py` ejecuta su comprobación. Cualquier regla nueva va aquí con su `assert`.
- `__init__.py`: guardado (`Store`), servicios, suscripción WebSocket `despensa/subscribe` (manda el estado entero en cada cambio), avisos y panel.
- `sensor.py`, `config_flow.py` (opciones: móviles, hora del resumen, ventana, lista de la compra, aviso de «se acabó»).
- `conversation.py`: el asistente «Dictado de la compra» del móvil de la cocina (su propio pipeline de Assist). Lo primero pasa por el agente de HA; si era para la lista o no lo entiende, sigue escuchando (`continue_conversation`) y todo entra en la lista hasta «ya está» (`fin_dictado` en `inventario.py`).
- `scripts/compra_codex.py` y `.sh`: el intérprete del dictado, servicio de usuario `despensa-codex` en chatty (`/opt/despensa`, puerto 8650, clave en `codex.env`). Usa el Python y la sesión de Codex de Hermes; URL y clave van en las opciones de Despensa. Al tocar `INSTRUCCIONES`: añadir el caso a `CASOS` y pasar `compra_codex.sh --probar` en chatty. Si falla, `conversation.py` apunta como antes, sin él. Codex no acepta audio: solo le llega el texto.
- `stt.py`: «Whisper (dictado)», el STT de ese pipeline: envuelve `stt.faster_whisper` y convierte el vacío en «…» para que un silencio no corte con «No text recognized»; el agente lo calla.
- `voz.py`: intenciones de Assist y el fichero de frases que se escribe en `custom_sentences/es/` (HA no deja a una integración registrar frases de otra forma). Las frases usan un comodín `{producto}`: no añadir frases genéricas tipo «hay {producto}», que se comerían las de HA («hay luces encendidas»). Probar con `conversation/process` por WebSocket, incluida una frase normal de HA.
- `frontend/`: `despensa-panel.js`, `despensa-card.js` y lo que comparten en `comun.js`.
- `frontend/despensa-compra-card.js`: la lista de la compra a pantalla completa para el móvil de la cocina (dashboard `cocina-movil`, en la app de HA por https). Va suelta, sin `comun.js`: copia el diseño del panel de la Entrada (temas por temporada, Figtree), no el de Despensa. El botón de hablar usa el micro de la página (getUserMedia: solo https): corta por pausas y manda cada trozo a `assist_pipeline/run` (STT→intención, sin voz) sin dejar de escuchar. Se prueba sin publicar con Chrome sin ventana y un wav como micro (`--use-file-for-fake-audio-capture`), sirviendo la tarjeta local con `page.route`.
- `scripts/despensa.py`: el lector de tickets que corre en `chatty`. `--test` sin red, `--seco PDF` sin mandar nada.

## Frontend

Módulos JS sueltos en `custom_components/despensa/frontend/`, **sin compilación**. Se sirven en `/despensa_static` y el panel se registra con `panel_custom`. La URL lleva `?v=<version del manifest>`: sin subir la versión, la app de iOS sigue con la caché vieja.

El escáner usa el ponyfill `barcode-detector` (Safari no tiene `BarcodeDetector`). El `.wasm` va en `vendor/` y tiene que ser **exactamente** el de la versión de `zxing-wasm` que espera el ponyfill (comprueba su SHA-256), si no, no carga. Probado leyendo un EAN-13 en Chrome sin ventana.

## Publicar una versión

HACS instala **por tag**:

```bash
# subir "version" en custom_components/despensa/manifest.json
git commit -am "... (vX.Y.Z)" && git tag vX.Y.Z && git push && git push --tags
```

En HA: HACS → Despensa → Redescargar → reiniciar HA.

## Probar

Antes de publicar, en un HA local: `python3.14 -m venv havenv && havenv/bin/pip install homeassistant==<versión de casa>`, carpeta de config con `custom_components/despensa` enlazada y `hass -c .`. Tras el primer arranque escucha en el **8123** aunque la config diga otro puerto. Las capturas y los clics se prueban con Playwright usando el Chrome del Mac (`channel="chrome"`), metiendo `hassTokens` en `localStorage` con `add_init_script`.

Los errores de un servicio llegan como 500 por la API REST (es cosa de HA); por WebSocket llega el mensaje.

El HA real es `https://homeassistant.jarclab.com` (token: `security find-generic-password -s ha-token -w`). Desde aquí solo hay API REST/WebSocket, no sistema de ficheros: instalar por HACS lo hace Juan.
