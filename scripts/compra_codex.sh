#!/bin/sh
# Arranca compra_codex.py con el Python y las dependencias de Hermes, sin tocar Hermes.
# El Python se saca del propio lanzador de Hermes: cambia de ruta cuando Hermes se actualiza.
export HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
AQUI=$(cd "$(dirname "$0")" && pwd)
PY=$(grep -oE "$HERMES_HOME/tools/python[^ ]*/bin/python3" "$HERMES_HOME/hermes-agent/.hermes/bin/hermes" | head -1)
[ -x "$PY" ] || { echo "No encuentro el Python de Hermes"; exit 1; }
exec "$PY" -I -c '
import os, runpy, sys
sys.path.insert(0, os.environ["HERMES_HOME"] + "/hermes-agent")
sys._hermes_pin_default_home = True
import hermes_bootstrap
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")' "$AQUI/compra_codex.py" "$@"
