#!/bin/bash
# E2E del progreso real del árbol (Fase 8H): con un jugador nuevo, solo las raíces de cada rama están
# abiertas; resolver la raíz forense abre sus hijos y no sus nietos; un reto bloqueado da 403 al
# arrancarlo, al descargar sus ficheros, al revelar una pista y al enviar una flag; un cofre abre uno.
# Comprueba además que las 52 claves de backend/internal/labs/skilltree.json son plantillas activas.
# Usa un usuario desechable (e2e_tree) y lo borra al terminar con todo lo que genere. La flag de la raíz
# se lee de challenges/tree/out (build.py) y nunca se imprime.
# Uso (raíz del repo, stack levantado, desde Git Bash SIN exportar MSYS_NO_PATHCONV):
#   challenges/e2e/tree.sh
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh

ROOT_KEY=tree-cadena-de-custodia        # raíz de forense (descarga, flag estática)
CHILD_KEY=tree-hash-de-verificacion     # hijo de la raíz (descarga)
GRAND_KEY=forensic-file-analysis        # nieto (contenedor)
LOCKED_CT=idor-user-vault               # nodo web no raíz (contenedor)
WEB_ROOT=basic-web                      # raíz web (contenedor)
ROOT_FLAG=$(sed -nE 's/^  "flag": "([^"]+)",?$/\1/p' challenges/tree/out/cadena-de-custodia/challenge.json 2>/dev/null)
[ -n "$ROOT_FLAG" ] || { echo "falta challenges/tree/out (ejecuta challenges/tree/build.py)"; exit 1; }

PW='E2e-tree-Pass-6153!'
M=$(logto_m2m)
U1=e2e_tree; M1=e2e_tree@ops.range
LID1=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U1\",\"password\":\"$PW\",\"primaryEmail\":\"$M1\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID1" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID1"
  local U="select id from users where email = '$M1'"
  $PG -c "delete from user_flags where user_id in ($U); delete from user_hint_reveals where user_id in ($U);
          delete from user_lab_unlocks where user_id in ($U); delete from lab_instances where user_id in ($U);
          delete from audit_logs where user_id in ($U); delete from users where email = '$M1'" >/dev/null ||
    echo "AVISO: la limpieza de la base de datos falló; revisa el usuario $M1"
  rm -rf "${E2E_TMP:?}"
}
trap cleanup EXIT

T1=$(user_token username $U1 "$PW")
H1="Authorization: Bearer $T1"
curl -s -o /dev/null -H "$H1" $API/auth/me   # provisiona en la BD local
check "el usuario de prueba es jugador (role user)" test "$($PG -c "select role from users where email='$M1'")" = user

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
node_js() { docker run --rm -i node:22-alpine node -e "$1"; }
# snap: una línea por plantilla "clave fuente resuelto(t/f) id" del GET /labs/templates/unlocks del jugador.
snap() {
  curl -s $API/labs/templates/unlocks -H "$H1" | node_js '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  for (const t of JSON.parse(s)) console.log(t.key, t.unlock_source, t.solved ? "t" : "f", t.id, t.solved_at ? "at" : "-");
});' > "$E2E_TMP/unlocks.txt"
}
src() { awk -v k="$1" '$1 == k { print $2 }' "$E2E_TMP/unlocks.txt"; }
solved() { awk -v k="$1" '$1 == k { print $3 }' "$E2E_TMP/unlocks.txt"; }
tid() { awk -v k="$1" '$1 == k { print $4 }' "$E2E_TMP/unlocks.txt"; }
# Claves del árbol y raíces, de skilltree.json.
node_js 'let s=""; process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{for (const ns of Object.values(JSON.parse(s).branches)) for (const n of ns) console.log(n.key, n.requires.length ? "node" : "root")})' \
  < backend/internal/labs/skilltree.json > "$E2E_TMP/tree.txt"
start() { code -m 60 -X POST $API/labs/start -H "$H1" -H 'Content-Type: application/json' -d "{\"templateId\":\"$1\"}"; }
submit() { code -X POST $API/flags/submit -H "$H1" -H 'Content-Type: application/json' -d "{\"templateId\":\"$1\",\"flag\":\"$2\"}"; }

echo "== 1. jugador nuevo: solo las raíces"
snap
check "el árbol tiene 52 nodos y 3 raíces" test "$(wc -l < "$E2E_TMP/tree.txt")" = 52 -a "$(grep -c ' root$' "$E2E_TMP/tree.txt")" = 3
MISSING=$(awk 'NR == FNR { have[$1] = 1; next } !have[$1] { print $1 }' "$E2E_TMP/unlocks.txt" "$E2E_TMP/tree.txt")
check "las 52 claves del árbol son plantillas activas${MISSING:+ (faltan: $MISSING)}" test -z "$MISSING"
OPEN_TREE=$(awk 'NR == FNR { tree[$1] = 1; next } tree[$1] && $2 != "locked" { print $1 "=" $2 }' "$E2E_TMP/tree.txt" "$E2E_TMP/unlocks.txt" | sort | tr '\n' ' ')
echo "     nodos del árbol abiertos: $OPEN_TREE"
check "abiertos del árbol = las 3 raíces (fuente root)" test "$OPEN_TREE" = "basic-web=root tree-cadena-de-custodia=root tree-fundamentos-de-cifrado=root "
check "un reto fácil que no es raíz ($CHILD_KEY) ya no es de inicio: locked" test "$(src $CHILD_KEY)" = locked
check "los retos de la comunidad siguen abiertos (community)" sh -c "awk '\$1 ~ /^reviewed-/ && \$2 != \"community\"' '$E2E_TMP/unlocks.txt' | grep -q . && exit 1 || exit 0"
check "nada resuelto aún (solved=false, sin solved_at)" sh -c "! awk '\$3 == \"t\" || \$5 != \"-\"' '$E2E_TMP/unlocks.txt' | grep -q ."
check "jugador nuevo: 0 cofres disponibles (F7, Fase 9A)" test "$(curl -s $API/labs/crates/status -H "$H1" | sed -nE 's/.*"availableBoxes":([0-9]+).*/\1/p')" = 0
CHILD=$(tid $CHILD_KEY); ROOT=$(tid $ROOT_KEY); GRAND=$(tid $GRAND_KEY)

echo "== 2. un reto bloqueado se niega"
check "arrancar $LOCKED_CT (bloqueado) -> 403" test "$(start "$(tid $LOCKED_CT)")" = 403
check "arrancar la raíz $WEB_ROOT pasa el desbloqueo y pide la VPN -> 412" test "$(start "$(tid $WEB_ROOT)")" = 412
check "descargar los ficheros de $CHILD_KEY -> 403" test "$(code $API/labs/templates/$CHILD/artifacts/0 -H "$H1")" = 403
check "descargar los ficheros de la raíz -> 200" test "$(code $API/labs/templates/$ROOT/artifacts/0 -H "$H1")" = 200
check "revelar una pista de $CHILD_KEY -> 403" test "$(code -X POST $API/labs/templates/$CHILD/hints/next -H "$H1")" = 403
check "ninguna pista registrada" test "$($PG -c "select count(*) from user_hint_reveals r join users u on u.id=r.user_id where u.email='$M1'")" = 0
check "GET de pistas de $CHILD_KEY sigue respondiendo (solo el total) -> 200" test "$(code $API/labs/templates/$CHILD/hints -H "$H1")" = 200
check "enviar una flag a $CHILD_KEY -> 403" test "$(submit "$CHILD" 'CTF{cualquiera}')" = 403

echo "== 3. resolver la raíz abre sus hijos, no sus nietos"
check "flag de la raíz -> 201" test "$(submit "$ROOT" "$ROOT_FLAG")" = 201
snap
check "la raíz figura resuelta (solved=true, solved_at)" test "$(solved $ROOT_KEY)$(awk -v k=$ROOT_KEY '$1 == k { print $5 }' "$E2E_TMP/unlocks.txt")" = tat
check "$CHILD_KEY abierto por el árbol (tree)" test "$(src $CHILD_KEY)" = tree
check "otro nieto (digital-footprint, hijo de $CHILD_KEY) sigue bloqueado" test "$(src digital-footprint)" = locked
check "el nieto $GRAND_KEY sigue bloqueado" test "$(src $GRAND_KEY)" = locked
check "descargar los ficheros de $CHILD_KEY -> 200" test "$(code $API/labs/templates/$CHILD/artifacts/0 -H "$H1")" = 200
check "revelar una pista de $CHILD_KEY -> 200" test "$(code -X POST $API/labs/templates/$CHILD/hints/next -H "$H1")" = 200
check "las pistas del reto resuelto informan solved=true" sh -c "curl -s $API/labs/templates/$ROOT/hints -H '$H1' | grep -q '\"solved\":true'"

echo "== 4. un cofre abre un reto bloqueado"
LOCKED_BEFORE=$(awk '$2 == "locked"' "$E2E_TMP/unlocks.txt" | wc -l)
# Desde la Fase 9A un jugador nuevo no tiene cofres y la raíz da menos de 200 puntos: se le da un
# crédito (un cofre bronze cuesta 1) para probar la apertura.
$PG -c "update users set box_credits = 1 where email = '$M1'" >/dev/null
AV0=$(curl -s $API/labs/crates/status -H "$H1" | sed -nE 's/.*"availableBoxes":([0-9]+).*/\1/p')
check "el jugador tiene al menos un cofre (tiene $AV0)" test "${AV0:-0}" -ge 1
R=$(curl -s -X POST $API/labs/crates/open -H "$H1" -H 'Content-Type: application/json' -d '{"type":"bronze"}')
BOXED=$(echo "$R" | sed -nE 's/.*"unlocked":\{"id":"([^"]+)".*/\1/p')
check "abrir un cofre bronze desbloquea un reto" test -n "$BOXED"
snap
BOXKEY=$(awk -v i="$BOXED" '$4 == i { print $1 }' "$E2E_TMP/unlocks.txt")
echo "     el cofre abrió: $BOXKEY"
check "ese reto pasa a fuente box" test "$(src "$BOXKEY")" = box
check "un bloqueado menos ($LOCKED_BEFORE -> $((LOCKED_BEFORE - 1)))" test "$(awk '$2 == "locked"' "$E2E_TMP/unlocks.txt" | wc -l)" = $((LOCKED_BEFORE - 1))
check "lockedLabs del estado de cofres coincide" test "$(curl -s $API/labs/crates/status -H "$H1" | sed -nE 's/.*"lockedLabs":([0-9]+).*/\1/p')" = $((LOCKED_BEFORE - 1))

summary
