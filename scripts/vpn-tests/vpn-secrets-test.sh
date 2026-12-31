#!/usr/bin/env bash
# =============================================================================
# vpn-secrets-test.sh - RNF-05 (gestion segura de secretos), SOLO LECTURA. Nunca imprime el contenido de una clave
# ni un valor de variable de entorno: solo rutas, contadores y permisos.
#
#   S1 (criterio 1) historial de git: ningun commit de ninguna rama contiene un bloque de clave privada
#      (se listan solo los nombres de archivo; los falsos positivos de pruebas deben justificarse a mano)
#   S2 (criterio 2) paquete de despliegue: ni los archivos versionados de despliegue ni las imagenes del
#      modulo (openvpn-hardened, backend, haproxy) contienen la llave privada de la CA ni claves privadas
#   S2b registros: ningun contenedor del modulo ha escrito un bloque de clave privada en sus logs
#   S4 (criterio 4) los componentes que NO emiten credenciales no pueden llegar a la llave privada de la CA:
#      S4a solo el backend monta el volumen de la PKI; S4b en nodos y HAProxy no existe ca.key ni *.key en private/ en
#      todo su sistema de archivos; S4c cada nodo solo tiene su propio material. MUTATE=1 lo comprueba con
#      un contenedor que monta el volumen completo (debe dar FAIL)
# El criterio 3 (el despliegue se detiene con secretos por defecto) lo cubre scripts/check-prod-secrets.sh, que este
# script NO ejecuta.
# Uso: scripts/vpn-tests/vpn-secrets-test.sh      Variables: OUT MUTATE
# Codigo de salida: 0 si no hay FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-secretos.txt}"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0; INFO=0
ok()   { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad()  { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
info() { INFO=$((INFO+1)); log "INFO  $1  $2"; }
T_START=$(date +%s)
KEYRE='BEGIN (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY'
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
PKI_VOL="${COMPOSE_PREFIX}_shared_pki"

log "=== vpn-secrets-test.sh (RNF-05, solo lectura)  $(now) ==="
cd "$REPO" || exit 1

# ---- S1 historial ------------------------------------------------------------
NC=$(git rev-list --all | wc -l | tr -d ' ')
HITS=$(git log --all -G"$KEYRE" --name-only --format= 2>/dev/null | sort -u | grep -v '^$')
NH=$(printf '%s' "$HITS" | grep -c . )
log "S1: $NC commits revisados en todas las ramas"
if [ "$NH" -eq 0 ]; then ok "S1" "0 archivos con bloques de clave privada en el historial"; else
  bad "S1" "$NH archivo(s) con bloques de clave privada en el historial (solo nombres):"; printf '%s\n' "$HITS" | sed 's/^/        /' | tee -a "$OUT"; fi
for f in .env .env.local; do
  C=$(git log --all --oneline -- "$f" 2>/dev/null | wc -l | tr -d ' ')
  if [ "$C" -eq 0 ]; then ok "S1b" "$f no aparece en ningun commit"; else bad "S1b" "$f aparece en $C commit(s) del historial local"; fi
done

# ---- S2 paquete de despliegue -------------------------------------------------
KEYFILES=$(git ls-files | grep -E '(^|/)(ca\.key|[^/]*\.key|[^/]*\.pem|id_rsa|id_ed25519|tls-crypt[^/]*)$' | grep -v '^docs/' )
NK=$(printf '%s' "$KEYFILES" | grep -c .)
if [ "$NK" -eq 0 ]; then ok "S2a" "ningun archivo versionado con nombre de llave (*.key, *.pem, ca.key, id_*, tls-crypt*)"; else bad "S2a" "$NK archivo(s) versionado(s) con nombre de llave:"; printf '%s\n' "$KEYFILES" | sed 's/^/        /' | tee -a "$OUT"; fi
NCONT=$(git grep -I -l -E "$KEYRE" -- . ':!scripts/vpn-tests' ':!*_test.go' 2>/dev/null | wc -l | tr -d ' ')
if [ "$NCONT" -eq 0 ]; then ok "S2b" "ningun archivo del arbol de trabajo versionado contiene un bloque de clave privada (salvo pruebas)"; else bad "S2b" "$NCONT archivo(s) versionado(s) contienen un bloque de clave privada"; git grep -I -l -E "$KEYRE" -- . ':!scripts/vpn-tests' ':!*_test.go' | sed 's/^/        /' | tee -a "$OUT"; fi
for IMG in openvpn-hardened:latest haproxy-hardened:latest $(docker ps --format '{{.Image}}' | grep backend | sort -u); do
  if ! docker image inspect "$IMG" >/dev/null 2>&1; then info "S2c" "$IMG: imagen no disponible"; continue; fi
  R=$(docker run --rm --entrypoint sh "$IMG" -c "find / -xdev \( -name ca.key -o -name '*.key' -o -name id_rsa -o -name id_ed25519 \) -not -path '/proc/*' -not -path '/usr/share/*' -not -path '/etc/ssl/*' -not -path '/usr/lib/*' 2>/dev/null | head -n 20; grep -rIl -E '$KEYRE' /etc /opt /app /srv /home /root 2>/dev/null | head -n 20" 2>&1)
  RC=$?
  if [ $RC -ne 0 ] && [ -z "$R" ]; then info "S2c" "$IMG: sin shell o no inspeccionable"; continue; fi
  N=$(printf '%s' "$R" | grep -c .)
  if [ "$N" -eq 0 ]; then ok "S2c" "$IMG: ni llaves ni bloques de clave privada en su sistema de archivos"; else bad "S2c" "$IMG: $N coincidencia(s):"; printf '%s\n' "$R" | sed 's/^/        /' | tee -a "$OUT"; fi
  ENVH=$(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$IMG" | grep -i -E '(PASSWORD|SECRET|TOKEN|PRIVATE)' | sed 's/=.*/=<oculto>/' )
  if [ -z "$ENVH" ]; then ok "S2d" "$IMG: ninguna variable de entorno con nombre de secreto incluida en la imagen"; else info "S2d" "$IMG: variables con nombre de secreto definidas en la imagen (valores ocultos): $(printf '%s' "$ENVH" | tr '\n' ' ')"; fi
done

# ---- S2b registros ------------------------------------------------------------
LOGHITS=0
for C in $(docker ps --format '{{.Names}}' | grep -E 'cibersistema|backend'); do
  N=$(docker logs "$C" 2>&1 | grep -c -E "$KEYRE")
  [ "$N" -gt 0 ] && { log "      $C: $N linea(s) con bloque de clave privada en sus logs"; LOGHITS=$((LOGHITS+N)); }
done
if [ "$LOGHITS" -eq 0 ]; then ok "S3" "ningun contenedor del modulo escribio un bloque de clave privada en sus logs"; else bad "S3" "$LOGHITS linea(s) con bloque de clave privada en los logs"; fi

# ---- S4 quien puede leer private/ca.key ---------------------------------------
# Desde el 16/12/2026 los nodos no montan el volumen de la PKI: cada uno monta el suyo (nodeN_pki) con
# solo su material. Por eso la prueba ya no se limita a "quien monta shared_pki" (eso dejaba a los nodos
# fuera sin avisar): comprueba lo que importa, que ca.key no existe en el sistema de archivos de los
# componentes que no emiten credenciales, y que cada nodo solo tiene su propio material.
log "--- S4: quien puede llegar a private/ca.key ---"
# S4a: el unico componente que monta el volumen de la PKI y sigue en marcha es el backend.
for C in $(docker ps --format '{{.Names}}'); do
  M=$(docker inspect -f '{{range .Mounts}}{{if eq .Name "'$PKI_VOL'"}}{{.Destination}}|{{.RW}}{{end}}{{end}}' "$C" 2>/dev/null | tr -d '\r')
  [ -z "$M" ] && continue
  case "$C" in
    *backend*) info "S4a" "$C monta $PKI_VOL (emite credenciales: la lee por diseno; rw=${M#*|})";;
    *) bad "S4a" "$C monta $PKI_VOL y no emite credenciales";;
  esac
done
# S4b: en estos contenedores no debe existir ningun ca.key ni carpeta private/ (busqueda en todo el sistema de archivos).
check_no_cakey() {  # $1 contenedor  $2 etiqueta
  local C="$1" L="$2" HIT
  HIT=$(docker exec "$C" sh -c 'find / \( -path /proc -o -path /sys -o -path /dev \) -prune -o \( -name ca.key -o -path '*/private/*.key' \) -print 2>/dev/null | head -n 3' 2>/dev/null | tr -d '\r' | tr '\n' ' ')
  if [ -z "$HIT" ]; then ok "S4b" "$L: no hay ca.key ni llaves en una carpeta private/ en su sistema de archivos"
  else bad "S4b" "$L: encuentra $HIT"; fi
}
NODES=""
for C in $(docker ps --format '{{.Names}}' | grep -E 'openvpn-node[0-9]+$'); do NODES="$NODES $C"; check_no_cakey "$C" "$C"; done
[ -z "$NODES" ] && info "S4b" "no hay nodos OpenVPN en marcha: nada que comprobar"
for C in $(docker ps --format '{{.Names}}' | grep -E 'haproxy'); do check_no_cakey "$C" "$C"; done
# S4c: cada nodo solo tiene su material (ni la llave de otro nodo ni nada fuera de la lista).
for C in $NODES; do
  N=$(echo "$C" | sed -E 's/.*node([0-9]+)$/\1/')
  EXTRA=$(docker exec "$C" sh -c "ls -A /etc/openvpn/pki 2>/dev/null" | tr -d '\r' | grep -v -x -E "ca.crt|crl.pem|dh.pem|tls-crypt.key|server-node$N.crt|server-node$N.key" | tr '\n' ' ')
  if [ -z "$EXTRA" ]; then ok "S4c" "$C: su volumen solo contiene su propio material"
  else bad "S4c" "$C: contiene ademas $EXTRA"; fi
done
# Mutacion (MUTATE=1): un contenedor con el volumen completo de la PKI debe hacer fallar S4b.
if [ "${MUTATE:-0}" = "1" ]; then
  log "--- MUTACION: contenedor con el volumen completo de la PKI (debe dar FAIL) ---"
  docker run -d --name a7mut-nodo -v "$PKI_VOL":/etc/openvpn/pki:ro alpine:latest sleep 60 >/dev/null 2>&1
  check_no_cakey a7mut-nodo "a7mut-nodo (mutacion)"
  docker rm -f a7mut-nodo >/dev/null 2>&1
fi

log ""
log "=== Resumen: PASS=$PASS FAIL=$FAIL INFO=$INFO  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL" -eq 0 ]
