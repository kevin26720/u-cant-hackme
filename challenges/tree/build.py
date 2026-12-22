"""Genera los artefactos (archivos descargables) de los retos del árbol.

Cada reto produce una carpeta out/<slug>/ con sus archivos y un challenge.json
con los metadatos que usa seed.py para registrarlo (MinIO + Postgres).
Todo el material es sintético y didáctico.

Uso (desde la raíz del repo):
  docker run --rm -v "$PWD/challenges/tree:/w" -w /w python:3.11-slim python build.py
"""
import hashlib
import json
import os
import shutil

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
CHALLENGES = []
shutil.rmtree(OUT, ignore_errors=True)  # no dejar archivos de versiones anteriores


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def challenge(node, slug, name, category, difficulty, points, description, flag, hints, files):
    d = os.path.join(OUT, slug)
    os.makedirs(d, exist_ok=True)
    manifest = []
    for fname, data in files.items():
        if isinstance(data, str):
            data = data.encode()
        with open(os.path.join(d, fname), "wb") as fh:
            fh.write(data)
        manifest.append(fname)
    solution = SOLUTIONS[slug]  # KeyError si falta: toda guía es obligatoria (ver check al final)
    # La guía se escribe para poder revisarla, pero NO entra en el manifiesto ni en `files`: seed.py
    # solo sube los ficheros del manifiesto (los descargables), así que la solución nunca se sirve como
    # artefacto. seed.py la publica en lab_templates.solution_md, que solo se entrega tras resolver (8G).
    with open(os.path.join(d, "SOLUTION.md"), "w", encoding="utf-8") as fh:
        fh.write(solution)
    meta = dict(node=node, slug=slug, name=name, category=category, difficulty=difficulty,
                points=points, description=description, flag=flag, hints=hints, files=manifest,
                solution=solution)
    with open(os.path.join(d, "challenge.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    CHALLENGES.append(meta)


# Guías de resolución (en español). Dan el método y la FORMA de la flag, nunca su valor concreto: estos
# retos tienen flag estática (la misma para todos), así que el valor literal no se escribe; el alumno lo
# calcula. seed.py las publica en solution_md (solo se entregan tras resolver, Fase 8G).
SOLUTIONS = {
    "cadena-de-custodia": """# Solución: Cadena de custodia: eslabón roto

## Vector
El registro encadena cada fila con el hash de la anterior: `hash_entry = SHA-256("id|item|entrega|recibe|hash_prev")`.
Una entrada fue alterada y su `hash_entry` ya no cuadra con ese cálculo.

## Herramientas
Una hoja de cálculo o unas líneas de Python (`hashlib`).

## Pasos
1. Abre `custodia.csv`.
2. Para cada fila, recalcula `SHA-256("id|item|entrega|recibe|hash_prev")` y compáralo con el `hash_entry` guardado.
3. La primera fila cuyo hash recalculado no coincide es el eslabón roto.

Ojo: los hashes no se "revierten"; se vuelven a calcular. El campo separador del cálculo es `|`, aunque el
CSV use `;`. Se calcula sobre el texto en UTF-8, sin salto de línea final.

```python
import csv, hashlib

with open("custodia.csv", encoding="utf-8") as f:
    for row in csv.DictReader(f, delimiter=";"):
        texto = "|".join([row["id"], row["item"], row["entrega"], row["recibe"], row["hash_prev"]])
        if hashlib.sha256(texto.encode("utf-8")).hexdigest() != row["hash_entry"]:
            print("Primera fila alterada:", row["id"])
            break
```

## La flag
`CTF{custodia_<ID de la primera entrada alterada, en minúsculas>}`.
""",
    "hash-de-verificacion": """# Solución: Hash de verificación: ¿qué copia cambió?

## Vector
Se entregan tres copias forenses y los hashes SHA-256 originales. Una copia fue modificada, así que su
hash actual ya no coincide con el registrado.

## Herramientas
`sha256sum` (o `Get-FileHash` en Windows).

## Pasos
1. `sha256sum *.img`.
2. Compara cada hash con los de `hashes_originales.txt`.
3. El fichero cuyo hash no coincide es la copia alterada.

## La flag
`CTF{hash_<nombre del archivo alterado, sin extensión>}`.
""",
    "imagen-bit-a-bit": """# Solución: Imagen bit a bit: espacio sobrante

## Vector
La imagen de disco conserva datos fuera de los archivos visibles (espacio no asignado / slack space).
El texto escondido no está en ningún fichero del sistema, sino en los bytes crudos.

## Herramientas
`strings`, `xxd` o un editor hexadecimal.

## Pasos
1. `strings disco.img` (o inspecciona con `xxd`).
2. Busca una cadena de texto legible entre los bytes de relleno: aparece `FLAG=CTF{...}`.

## La flag
La cadena `CTF{...}` recuperada del espacio no asignado.
""",
    "timestamps-del-sistema": """# Solución: Timestamps: el archivo que miente

## Vector
En un sistema de ficheros, un archivo no puede modificarse antes de existir. Un timestomping deja la
fecha de modificación anterior a la de creación.

## Herramientas
Una hoja de cálculo o lectura directa del CSV.

## Pasos
1. Abre `mft_resumen.csv`.
2. Compara, en cada fila, la columna `modificado` con `creado`.
3. El archivo cuya fecha de modificación es anterior a su creación es el manipulado.

## La flag
`CTF{timestomp_<nombre del archivo sin extensión>}`.
""",
    "analisis-de-memoria-ram": """# Solución: Memoria RAM: proceso oculto

## Vector
Un proceso fue desenlazado de la lista activa del sistema para esconderse, pero su estructura sigue en
memoria. El formato del volcado está descrito en `LEEME.txt`: cada proceso es un registro que empieza
por la marca `PRC1`, con un byte `enlazado` (1 si aparece en la lista activa, 0 si no).

## Herramientas
Un script corto en Python (`struct`) o `strings`.

## Pasos
1. Recorre `memoria.raw` buscando todas las marcas `PRC1` y descodifica cada registro según `LEEME.txt`.
2. Compara el conjunto completo con los que tienen `enlazado=1`: el que falta en la lista activa es el oculto.
3. Lee su línea de comandos (también `strings memoria.raw` la muestra): contiene la flag.

## La flag
`CTF{ram_proceso_oculto_<pid del proceso oculto>}`.
""",
    "analisis-de-disco": """# Solución: Análisis de disco: partición eliminada

## Vector
La tabla de particiones marca una entrada como eliminada, pero sus datos siguen en el fragmento
recuperado de esa partición.

## Herramientas
`strings` o un editor hexadecimal.

## Pasos
1. Lee `tabla_particiones.txt` para identificar la partición ELIMINADA.
2. `strings particion3.bin`: entre los bytes aparece una línea `RECUPERADO: CTF{...}`.

## La flag
La cadena `CTF{...}` recuperada del fragmento de la partición eliminada.
""",
    "registro-de-eventos": """# Solución: Registro de eventos: acceso tras fuerza bruta

## Vector
Varios fallos de inicio de sesión (evento 4625) desde la misma IP, seguidos de un acceso exitoso
(4624) y de la creación de una cuenta: un ataque de fuerza bruta con éxito.

## Herramientas
`grep`, o lectura directa del log.

## Pasos
1. Filtra los eventos de fallo: `grep 4625 eventos.log`. Todos vienen de la misma IP.
2. Comprueba que esa misma IP consigue después un 4624 (logon correcto).
3. Esa es la IP del atacante.

## La flag
`CTF{eventos_<IP del atacante con los puntos sustituidos por guiones bajos>}`.
""",
    "artefactos-registro-windows": """# Solución: Registro de Windows: persistencia

## Vector
La clave `...\\CurrentVersion\\Run` del registro de Windows lanza programas al iniciar sesión: es un
mecanismo de persistencia habitual del malware.

## Herramientas
Lectura del export del registro.

## Pasos
1. Abre `export.reg`.
2. Busca la clave `Run`: lanza un ejecutable desde una ruta sospechosa (`C:\\Users\\Public\\...`).
3. El nombre de ese ejecutable da la flag.

## La flag
`CTF{registro_<nombre del ejecutable sin extensión>}`.
""",
    "deteccion-anti-forense": """# Solución: Anti-forense: el hueco en los logs

## Vector
El atacante borró entradas del log para ocultar su actividad, dejando un salto de tiempo anómalo entre
dos líneas consecutivas.

## Herramientas
Lectura del log y cálculo de diferencias de tiempo.

## Pasos
1. Abre `auth_resumen.log`.
2. Calcula la diferencia de tiempo entre cada par de líneas consecutivas.
3. El mayor salto marca el borrado; la hora de inicio de ese hueco es la respuesta.

## La flag
`CTF{antiforense_<hora de inicio del hueco en formato hhmmss>}`.
""",
    "captura-de-trafico": """# Solución: Captura de tráfico: exfiltración por DNS

## Vector
Entre consultas DNS normales hay un grupo que exfiltra datos: los nombres de subdominio llevan texto
hexadecimal y van a un servidor DNS distinto del habitual.

## Herramientas
Wireshark o `tshark`.

## Pasos
1. Abre `captura.pcap` y filtra `dns`.
2. Fíjate en las consultas dirigidas al servidor DNS sospechoso: sus etiquetas tienen un prefijo numérico y datos en hexadecimal.
3. Ordena por el prefijo numérico, concatena el hexadecimal y conviértelo a texto: ese es el dato exfiltrado.

## La flag
La cadena `CTF{...}` reconstruida a partir del hexadecimal exfiltrado.
""",
    "reconstruccion-linea-de-tiempo": """# Solución: Línea de tiempo del incidente

## Vector
Los eventos llegaron desordenados desde cuatro fuentes. Ordenados por hora, revelan la secuencia real
del incidente.

## Herramientas
Una hoja de cálculo o `sort`.

## Pasos
1. Abre `eventos_desordenados.csv`.
2. Ordena las filas por la columna `hora`.
3. Identifica la fuente del tercer evento en orden cronológico.

## La flag
`CTF{timeline_<fuente del tercer evento en orden cronológico>}`.
""",
    "analisis-de-malware": """# Solución: Análisis de malware: configuración cifrada

## Vector
Análisis estático de un dropper (pseudocódigo en texto, no ejecuta nada). Su configuración (C2 y mutex)
está cifrada con un XOR de un byte; la clave se deduce del propio código.

## Herramientas
Lectura del código y un XOR de un byte (CyberChef o unas líneas de Python).

## Pasos
1. Lee `muestra.c.txt`. La función `derive_key()` indica que la clave es un carácter del nombre de sección (`.texZ`).
2. Aplica XOR de ese byte sobre el arreglo `CFG`.
3. El texto descifrado contiene el C2 y el nombre del mutex; ese nombre de mutex es la flag.

## La flag
El nombre del mutex que aparece en la configuración descifrada (de la forma `CTF{malware_mutex_...}`).
""",
    "informe-pericial": """# Solución: Informe pericial: hallazgos críticos

## Vector
El informe lista hallazgos con su severidad. La respuesta es cuántos son de severidad CRÍTICA.

## Herramientas
Lectura del CSV o `grep -c`.

## Pasos
1. Abre `hallazgos.csv`.
2. Cuenta las filas con severidad `CRITICO`.

## La flag
`CTF{informe_<número de hallazgos con severidad CRITICO>}`.
""",
    "fundamentos-de-cifrado": """# Solución: Fundamentos: desplazamiento de bytes

## Vector
Cada byte del mensaje se cifró sumándole una clave fija (0-255). Solo hay 256 claves posibles.

## Herramientas
Unas líneas de Python o CyberChef.

## Pasos
1. Lee el valor hexadecimal de `mensaje.hex`.
2. Prueba las 256 claves: para cada una, resta la clave a cada byte.
3. La clave correcta produce un texto que empieza por `CTF{`.

## La flag
El texto descifrado (empieza por `CTF{`).
""",
    "xor-bit-a-bit": """# Solución: XOR: clave corta reutilizada

## Vector
El mensaje se cifró con XOR usando una clave de 3 bytes repetida. Como el texto claro empieza por `CTF`,
los primeros bytes revelan la clave (texto_claro XOR cifrado = clave).

## Herramientas
Python o CyberChef.

## Pasos
1. XOR de los tres primeros bytes del cifrado con `CTF` para recuperar la clave de 3 bytes.
2. Aplica esa clave repetida (XOR) sobre todo el cifrado.

## La flag
El texto descifrado.
""",
    "cifrado-de-vigenere": """# Solución: Vigenère: longitud de clave

## Vector
Texto en español cifrado con Vigenère (clave de 5 letras). La longitud de clave se obtiene por el método
de Kasiski o el índice de coincidencia; luego, análisis de frecuencias por columna.

## Herramientas
dcode.fr, CyberChef o un script.

## Pasos
1. Determina la longitud de la clave (5) con Kasiski o el índice de coincidencia.
2. Separa el texto en 5 columnas y rompe cada una con análisis de frecuencias (español).
3. El texto claro contiene la frase 'VIGENERE ROTO', pero esa frase no es la flag: la flag es la clave de 5 letras que has recuperado.

## La flag
`CTF{<clave de 5 letras en minúsculas>}`.
""",
    "rsa-fundamentos": """# Solución: RSA: módulo pequeño

## Vector
RSA con un módulo `n` producto de dos primos cercanos a 10^6: se factoriza al instante. Cada número de
`c` es un carácter ASCII cifrado por separado.

## Herramientas
Python (o una herramienta como factordb / sympy).

## Pasos
1. Factoriza `n = p·q` (ambos cercanos a 10^6).
2. Calcula `d = e^{-1} mod (p-1)(q-1)`.
3. Descifra cada número de `c` con `m = c^d mod n` y conviértelo a carácter.

## La flag
El texto ASCII resultante.
""",
    "hashing-y-colisiones": """# Solución: Hashing: colisión en un hash truncado

## Vector
El sistema solo guarda los 5 primeros caracteres hex (20 bits) del SHA-256. Con 20 bits, encontrar una
colisión por fuerza bruta cuesta del orden de un millón de intentos.

## Herramientas
Python (`hashlib`).

## Pasos
1. Lee la firma guardada (`firma_guardada.txt`) y el formato del contrato fraudulento (`LEEME.txt`).
2. Prueba `N = 0, 1, 2, ...` calculando `sha256("Transferir 9999 USD a la cuenta 6677 ref=<N>")[:5]`.
3. El primer `N` cuyo hash truncado coincide con la firma guardada es la respuesta.

## La flag
`CTF{colision_<N>}`.
""",
    "modulos-rsa-compartidos": """# Solución: RSA: primo compartido

## Vector
Dos módulos RSA comparten un factor primo. Su máximo común divisor es, directamente, ese primo
compartido; con él se factorizan ambos.

## Herramientas
Python (`math.gcd`).

## Pasos
1. Lee `n1` y `n2` de `claves.txt`.
2. Calcula `gcd(n1, n2)`: es el primo compartido.

## La flag
`CTF{<primo compartido>}`.
""",
    "padding-oracle": """# Solución: Padding oracle: respuestas del servidor

## Vector
Se registra la respuesta del oráculo (relleno válido SÍ/NO) para los 256 valores del último byte. Solo
uno es válido.

## Herramientas
Lectura del CSV o `grep`.

## Pasos
1. Abre `oraculo.csv`.
2. Busca la única fila con `relleno_valido=SI` y toma su valor decimal.
3. Conviértelo a hexadecimal.

## La flag
`CTF{oraculo_<valor hexadecimal del intento válido, en minúsculas>}`.
""",
    "factorizacion-claves-debiles": """# Solución: Claves débiles: módulo diminuto

## Vector
El módulo RSA es demasiado pequeño: se factoriza probando divisores hasta su raíz cuadrada.

## Herramientas
Python, factordb o una calculadora.

## Pasos
1. Lee `n` de `n.txt`.
2. Factorízalo (`p·q`), por división por tentativa hasta √n.

## La flag
`CTF{<primo menor>_<primo mayor>}`.
""",
    "curvas-elipticas-fundamentos": """# Solución: ECC: duplicar un punto

## Vector
Operación básica de curva elíptica: calcular 2G = G + G con la fórmula de duplicación sobre el cuerpo
finito dado.

## Herramientas
Python o cálculo a mano con la fórmula.

## Pasos
1. Lee `p`, `a`, `b` y `G` de `curva.txt`.
2. Aplica la duplicación: `λ = (3·x² + a) / (2·y) mod p`, luego `x_r = λ² − 2x`, `y_r = λ(x − x_r) − y`.
3. El resultado es el punto 2G = (x, y).

## La flag
`CTF{ecc_<x>_<y>}`.
""",
    "longitud-de-clave-insuficiente": """# Solución: Clave de 16 bits: fuerza bruta

## Vector
El mensaje se cifró con XOR y una clave de solo 16 bits: son 65 536 claves, triviales de recorrer.

## Herramientas
Python.

## Pasos
1. Lee el hexadecimal de `cifrado.hex`.
2. Prueba las 65 536 claves de 2 bytes aplicando XOR.
3. La clave correcta da un texto que empieza por `CTF{`.

## La flag
El texto descifrado (empieza por `CTF{`).
""",
    "ruptura-de-rsa-real": """# Solución: RSA sin padding: e=3

## Vector
Mensaje corto cifrado con `e=3` y sin relleno: como `m^3 < n`, el cifrado `c = m^3` no se reduce módulo
`n`, así que basta la raíz cúbica entera de `c`.

## Herramientas
Python (raíz cúbica entera, por ejemplo con búsqueda binaria o `gmpy2`).

## Pasos
1. Lee `c` de `datos.txt`.
2. Calcula la raíz cúbica entera de `c`: es `m`.
3. Convierte `m` de entero a bytes ASCII.

## La flag
El texto ASCII resultante.
""",
    "ecc-mal-implementada": """# Solución: ECC: curva diminuta

## Vector
El grupo de la curva es diminuto, así que el logaritmo discreto (recuperar `k` tal que `Q = kG`) se
resuelve por fuerza bruta.

## Herramientas
Python.

## Pasos
1. Lee `p`, `a`, `b`, `G` y `Q` de `publico.txt`.
2. Calcula `kG` para `k = 1, 2, 3, ...` hasta que coincida con `Q`.
3. Ese `k` es la clave privada.

## La flag
`CTF{ecc_k_<k>}`.
""",
}


# ───────────────────────── forense ─────────────────────────

# forense-42 · Cadena de custodia
def custody():
    rows = [("EV-001", "Laptop Dell", "R. Mora", "R. Mora"), ("EV-002", "USB Kingston 16GB", "R. Mora", "L. Vega"),
            ("EV-003", "Disco externo WD", "L. Vega", "L. Vega"), ("EV-004", "Teléfono Android", "L. Vega", "M. Ortiz"),
            ("EV-005", "Tarjeta SD", "M. Ortiz", "M. Ortiz")]
    prev = "0" * 64
    lines = ["id;item;entrega;recibe;hash_prev;hash_entry"]
    for i, (eid, item, a, b) in enumerate(rows):
        entry = sha256(f"{eid}|{item}|{a}|{b}|{prev}".encode())
        if eid == "EV-004":  # entrada manipulada: la cadena se rompe aquí
            entry = sha256(b"manipulada")
        lines.append(f"{eid};{item};{a};{b};{prev};{entry}")
        prev = entry
    return "\n".join(lines) + "\n"


challenge("forense-42", "cadena-de-custodia", "Cadena de custodia: eslabón roto", "forensics", "easy", 100,
          'Recibes custodia.csv: cada fila anota una entrega de evidencia y guarda dos hashes, el suyo '
          '(hash_entry) y el de la fila anterior (hash_prev), de modo que las filas forman una cadena. Alguien '
          'alteró una fila y la cadena se rompe a partir de ella. Encuentra la primera fila alterada. La flag '
          'es CTF{custodia_<id de esa fila en minúsculas>}; por ejemplo, para la fila EV-009 sería '
          'CTF{custodia_ev-009}.',
          "CTF{custodia_ev-004}",
          ['No intentes «descifrar» los hashes: un hash no se revierte. Lo que se hace es volver a calcular el '
            'hash de cada fila con sus propios datos y compararlo con el que trae guardado en hash_entry.',
           "hash_entry = SHA-256 de 'id|item|entrega|recibe|hash_prev', con | como separador (el CSV usa ;), en "
            'UTF-8 y sin salto de línea.',
           'Busca la primera fila cuyo hash calculado no coincide con hash_entry. La flag usa su ID en '
            'minúsculas y con guion, no el hash.'],
          {"custodia.csv": custody()})

# forense-40 · Hash de verificación
def hashes():
    imgs = {"evidencia_a.img": b"A" * 4096, "evidencia_b.img": b"B" * 4096, "evidencia_c.img": b"C" * 4096}
    orig = {k: sha256(v) for k, v in imgs.items()}
    imgs["evidencia_b.img"] = b"B" * 4095 + b"X"  # copia alterada
    return imgs, orig


imgs, orig = hashes()
files = dict(imgs)
files["hashes_originales.txt"] = "\n".join(f"{h}  {k}" for k, h in orig.items()) + "\n"
challenge("forense-40", "hash-de-verificacion", "Hash de verificación: ¿qué copia cambió?", "forensics", "easy", 100,
          'Recibes tres copias de una evidencia (evidencia_a.img, evidencia_b.img y evidencia_c.img) y '
          'hashes_originales.txt, con el hash SHA-256 que tenía cada copia cuando se adquirió. Una de las '
          'copias cambió después. Encuentra cuál. La flag es CTF{hash_<nombre del archivo alterado sin .img>}; '
          'por ejemplo, para evidencia_x.img sería CTF{hash_evidencia_x}.',
          "CTF{hash_evidencia_b}",
          ['Un hash SHA-256 es la huella de un archivo: si cambia un solo byte, la huella cambia por completo. '
            'Calcula la huella actual de cada copia y compárala con la que anota hashes_originales.txt.',
           'Para calcularla: sha256sum evidencia_*.img en Linux, shasum -a 256 evidencia_*.img en macOS, o '
            'Get-FileHash evidencia_a.img en PowerShell de Windows (usa SHA-256 por defecto).',
           'La copia cuyo hash calculado no coincide con su línea de hashes_originales.txt es la alterada. La '
            'flag usa su nombre sin la extensión .img.'], files)

# forense-34 · Imagen bit a bit
sector = bytearray(512)
sector[0:3] = b"\xeb\x3c\x90"
sector[3:11] = b"MSDOS5.0"
sector[510:512] = b"\x55\xaa"
slack = bytearray(2048)
msg = b"FLAG=CTF{imagen_bit_a_bit_slack_space}"
slack[600:600 + len(msg)] = msg
challenge("forense-34", "imagen-bit-a-bit", "Imagen bit a bit: espacio sobrante", "forensics", "medium", 200,
          'Recibes disco.img, una copia exacta, byte a byte, de un disco pequeño. Además del sector de '
          'arranque, la imagen conserva bytes que no pertenecen a ningún archivo, y entre ellos quedó un texto.'
          ' Recupéralo: la flag aparece escrita tal cual dentro de la imagen, con la forma CTF{...}.',
          "CTF{imagen_bit_a_bit_slack_space}",
          ['No hace falta montar la imagen ni entender su sistema de archivos: casi todos sus bytes son ceros, y'
            ' lo que buscas es un trozo de texto legible entre ellos.',
           'Para ver el texto legible de un archivo binario: strings disco.img en Linux o macOS, o un editor '
            'hexadecimal (HxD en Windows, xxd en Linux), que muestra los bytes y su texto al lado.'],
          {"disco.img": bytes(sector) + bytes(slack)})

# forense-28 · Timestamps del sistema de archivos
mft = ["archivo;modificado;accedido;cambiado_mft;creado"]
mft += ["informe.docx;2026-03-02 09:10:00;2026-03-02 09:12:00;2026-03-02 09:10:00;2026-03-01 18:00:00",
        "notas.txt;2026-03-02 10:00:00;2026-03-02 10:05:00;2026-03-02 10:00:00;2026-03-02 09:55:00",
        "backup.zip;2026-03-03 02:14:00;2026-03-03 02:14:00;2026-03-03 02:14:00;2026-03-03 02:14:00",
        "cliente.xls;2019-01-01 00:00:00;2026-03-03 02:20:00;2026-03-03 02:21:07;2026-03-03 02:21:07"]
challenge("forense-28", "timestamps-del-sistema", "Timestamps: el archivo que miente", "forensics", "medium", 200,
          'Recibes mft_resumen.csv, un resumen de las fechas de cuatro archivos de un equipo: cuándo se '
          'modificaron, se accedieron, cambió su registro y se crearon. Uno de los archivos tiene fechas '
          'imposibles porque alguien las falsificó. Encuéntralo. La flag es CTF{timestomp_<nombre del archivo '
          'sin extensión>}; por ejemplo, para ejemplo.pdf sería CTF{timestomp_ejemplo}.',
          "CTF{timestomp_cliente}",
          ['Mira cada fila por separado y compara la columna modificado con la columna creado.',
           'Un archivo no puede modificarse antes de haber sido creado: el que tiene una fecha de modificación '
            'anterior a su fecha de creación es el falsificado.'],
          {"mft_resumen.csv": "\n".join(mft) + "\n"})

# forense-35 · Análisis de memoria RAM
import struct as _st

# Volcado sintético con un formato propio (ver LEEME.txt): una lista enlazada de
# procesos (lo que vería un "pslist") y registros de procesos sueltos en memoria
# (lo que encontraría un escaneo de estructuras). Un proceso fue desenlazado.
PROC_MAGIC = b"PRC1"


def _proc(pid, ppid, name, cmd, linked):
    rec = PROC_MAGIC + _st.pack("<IIB", pid, ppid, 1 if linked else 0)
    rec += name.encode().ljust(16, b"\0") + cmd.encode().ljust(96, b"\0")
    return rec


_procs = [(4, 0, "System", "", 1), (312, 4, "smss.exe", "\\SystemRoot\\System32\\smss.exe", 1),
          (688, 312, "services.exe", "C:\\Windows\\System32\\services.exe", 1),
          (1204, 688, "svchost.exe", "svchost.exe -k netsvcs", 1),
          (2210, 1204, "explorer.exe", "C:\\Windows\\explorer.exe", 1),
          (3777, 2210, "updsvc.exe", "updsvc.exe --token=CTF{ram_proceso_oculto_3777}", 0)]
_dump = bytearray(b"MEMDUMP1" + b"\0" * 56)
for _p in _procs:
    _dump += b"\xcc" * 32 + _proc(*_p) + b"\x00" * 48
_dump += b"\xcc" * 64
leeme = ("Formato del volcado (little-endian)\n"
         "- Cabecera: 'MEMDUMP1' + relleno hasta 64 bytes.\n"
         "- Cada proceso es un registro que empieza por la marca 'PRC1':\n"
         "    4 bytes marca | u32 pid | u32 ppid | u8 enlazado | 16 bytes nombre | 96 bytes linea de comandos\n"
         "- 'enlazado' = 1 si el proceso aparece en la lista activa del sistema; 0 si fue desenlazado.\n"
         "Tarea: compara la lista activa con un escaneo de todas las marcas PRC1 y analiza el proceso que no aparece en la lista.\n")
challenge("forense-35", "analisis-de-memoria-ram", "Memoria RAM: proceso oculto", "forensics", "medium", 250,
          'Recibes memoria.raw, el volcado de memoria de un equipo comprometido, y LEEME.txt, que explica cómo '
          'se guarda cada proceso dentro del volcado. Uno de los procesos se borró de la lista de procesos '
          'activos para esconderse. Encuéntralo y lee su línea de comandos: la flag aparece escrita tal cual en'
          ' ella, con la forma CTF{...}.',
          "CTF{ram_proceso_oculto_3777}",
          ['Empieza por LEEME.txt: cada proceso es un registro que empieza por las letras PRC1 y tiene un campo '
            'enlazado, que vale 1 si el proceso está en la lista activa y 0 si se escondió. Busca todos los PRC1 '
            'del volcado (con un editor hexadecimal o un script) y fíjate en cuál tiene enlazado=0.',
           'La línea de comandos es texto legible: strings memoria.raw la muestra junto a las de los demás '
            'procesos. Busca la del proceso escondido.'],
          {"memoria.raw": bytes(_dump), "LEEME.txt": leeme})

# forense-20 · Análisis de disco
tabla = ["# particion;inicio;fin;sistema;estado",
         "1;2048;1050623;NTFS;activa", "2;1050624;2099199;ext4;activa", "3;2099200;3147775;FAT32;ELIMINADA (entrada recuperada)"]
entrada = bytearray(1024)
txt = b"RECUPERADO: CTF{analisis_de_disco_particion_3}"
entrada[100:100 + len(txt)] = txt
challenge("forense-20", "analisis-de-disco", "Análisis de disco: partición eliminada", "forensics", "medium", 250,
          'Recibes tabla_particiones.txt, la tabla de particiones de un disco, y particion3.bin, un fragmento '
          'recuperado de una de ellas. En la tabla, una partición figura como eliminada. Descubre qué quedó '
          'guardado en el fragmento: la flag aparece escrita tal cual en él, con la forma CTF{...}.',
          "CTF{analisis_de_disco_particion_3}",
          ['Lee primero tabla_particiones.txt: la columna estado dice qué partición se eliminó, y el fragmento '
            'que recibes es de esa partición. particion3.bin es binario y casi todo son ceros: busca texto '
            'legible entre ellos.',
           'strings particion3.bin en Linux o macOS, o un editor hexadecimal en Windows, muestran una línea que '
            'empieza por RECUPERADO: seguida de la flag.'], {"tabla_particiones.txt": "\n".join(tabla) + "\n", "particion3.bin": bytes(entrada)})

# forense-19 · Registro de eventos
ev = []
for i in range(1, 41):
    ev.append(f"2026-03-04T08:{i % 60:02d}:00Z;4624;logon;usuario=jperez;origen=10.0.0.{i % 20 + 2}")
for i in range(6):
    ev.append(f"2026-03-04T03:1{i}:00Z;4625;fallo;usuario=admin;origen=185.220.101.7")
ev.append("2026-03-04T03:17:42Z;4624;logon;usuario=admin;origen=185.220.101.7")
ev.append("2026-03-04T03:18:10Z;4720;cuenta_creada;usuario=svc_backup$;origen=185.220.101.7")
challenge("forense-19", "registro-de-eventos", "Registro de eventos: acceso tras fuerza bruta", "forensics", "medium", 250,
          'Recibes eventos.log, el registro de inicios de sesión de un servidor; cada línea tiene fecha, código'
          ' de evento, tipo, usuario e IP de origen. Alguien probó contraseñas contra una cuenta hasta '
          'conseguir entrar. Encuentra la IP desde la que lo hizo. La flag es CTF{eventos_<esa IP con los '
          'puntos cambiados por guiones bajos>}; por ejemplo, para 10.1.2.3 sería CTF{eventos_10_1_2_3}.',
          "CTF{eventos_185_220_101_7}",
          ['En Windows cada evento tiene un número: 4625 es un inicio de sesión fallido y 4624 uno correcto. En '
            'este registro es la segunda columna. Empieza por mirar solo los 4625.',
           'La IP atacante es la que acumula fallos (4625) y justo después consigue un 4624 con el mismo '
            'usuario.'],
          {"eventos.log": "\n".join(ev) + "\n"})

# forense-27 · Artefactos del registro de Windows
reg = ["[HKLM\\SYSTEM\\CurrentControlSet\\Enum\\USBSTOR\\Disk&Ven_Kingston&Prod_DataTraveler&Rev_1.00\\0019E0A1B2C3D4]",
       "\"FriendlyName\"=\"Kingston DataTraveler\"", "\"LastArrival\"=\"2026-03-03 01:58:11\"", "",
       "[HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run]", "\"Updater\"=\"C:\\\\Users\\\\Public\\\\upd.exe\"", "",
       "[HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RecentDocs]", "\"0\"=\"plan_confidencial.docx\""]
challenge("forense-27", "artefactos-registro-windows", "Registro de Windows: persistencia", "forensics", "medium", 250,
          'Recibes export.reg, una exportación en texto del registro de Windows de un equipo sospechoso. Uno de'
          ' los programas que aparecen se configuró para arrancar solo cada vez que el usuario inicia sesión. '
          'Encuéntralo. La flag es CTF{registro_<nombre del ejecutable, sin la ruta ni .exe>}; por ejemplo, '
          'para C:\\Temp\\ejemplo.exe sería CTF{registro_ejemplo}.',
          "CTF{registro_upd}",
          ['export.reg es texto: ábrelo con cualquier editor. Cada línea entre corchetes es una clave del '
            'registro, y debajo van sus valores. Windows arranca al iniciar sesión los programas de las claves '
            'que terminan en \\CurrentVersion\\Run.',
           'Dentro de esa clave, el valor apunta a la ruta completa del ejecutable. La flag usa solo su nombre, '
            'sin la ruta ni la extensión .exe.'], {"export.reg": "\n".join(reg) + "\n"})

# forense-11 · Detección de anti-forense
log = ["2026-03-05 10:00:01 INFO inicio de sesión usuario=root", "2026-03-05 10:02:14 INFO comando ejecutado: ls /var/www",
       "2026-03-05 10:03:55 INFO comando ejecutado: tar czf /tmp/x.tgz /srv/data",
       "2026-03-05 11:47:09 INFO comando ejecutado: cat /etc/passwd",
       "2026-03-05 11:48:30 INFO fin de sesión usuario=root"]
challenge("forense-11", "deteccion-anti-forense", "Anti-forense: el hueco en los logs", "forensics", "hard", 300,
          'Recibes auth_resumen.log, unas pocas líneas del registro de actividad de un servidor, cada una con '
          'fecha y hora. Quien atacó el servidor borró las líneas de una parte de su sesión, y eso dejó un '
          'hueco en el tiempo. Encuentra dónde empieza. La flag es CTF{antiforense_<hora de la última línea '
          'antes del hueco, como hhmmss, sin los dos puntos>}; por ejemplo, para las 09:05:30 sería '
          'CTF{antiforense_090530}.',
          "CTF{antiforense_100355}",
          ['Las líneas están en orden. Calcula cuánto tiempo pasa entre cada línea y la siguiente: casi siempre '
            'son uno o dos minutos.',
           'El salto mucho mayor que los demás es el hueco del borrado. La flag usa la hora de la línea anterior'
            ' al salto, no la de la siguiente.'],
          {"auth_resumen.log": "\n".join(log) + "\n"})

# forense-17 · Captura de tráfico (PCAP) — captura real con exfiltración por DNS
import struct


def _ip_checksum(h: bytes) -> int:
    s = sum(struct.unpack("!10H", h))
    s = (s & 0xFFFF) + (s >> 16)
    s = (s & 0xFFFF) + (s >> 16)
    return ~s & 0xFFFF


def _dns_query(name: str, txid: int) -> bytes:
    q = b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\x00"
    return struct.pack("!HHHHHH", txid, 0x0100, 1, 0, 0, 0) + q + struct.pack("!HH", 1, 1)


def _udp_frame(src, dst, sport, dport, payload):
    udp = struct.pack("!HHHH", sport, dport, 8 + len(payload), 0) + payload
    ip = struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(udp), 0x1234, 0, 64, 17, 0,
                     bytes(map(int, src.split("."))), bytes(map(int, dst.split("."))))
    ip = ip[:10] + struct.pack("!H", _ip_checksum(ip)) + ip[12:]
    eth = bytes.fromhex("aabbccddeeff") + bytes.fromhex("112233445566") + b"\x08\x00"
    return eth + ip + udp


def make_pcap():
    pkts, t, txid = [], 1772600000, 1
    for host in ["www.ejemplo.test", "mail.ejemplo.test", "cdn.ejemplo.test", "api.ejemplo.test"] * 4:
        pkts.append((t, _udp_frame("192.168.1.20", "192.168.1.1", 40000 + txid, 53, _dns_query(host, txid))))
        t += 3
        txid += 1
    secreto = b"CTF{pcap_exfiltracion_dns}"
    hexdata = secreto.hex()
    for i in range(0, len(hexdata), 16):
        label = f"{i // 16:02d}-{hexdata[i:i + 16]}"
        pkts.append((t, _udp_frame("192.168.1.20", "203.0.113.53", 41000 + txid, 53,
                                   _dns_query(f"{label}.sync.ejemplo-cdn.test", txid))))
        t += 1
        txid += 1
    out = struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)
    for ts, fr in pkts:
        out += struct.pack("<IIII", ts, 0, len(fr), len(fr)) + fr
    return out


challenge("forense-17", "captura-de-trafico", "Captura de tráfico: exfiltración por DNS", "forensics", "hard", 300,
          'Recibes captura.pcap, una grabación del tráfico de red de un equipo sospechoso; se abre con '
          'Wireshark (gratuito, con interfaz gráfica) o con tshark. Casi todo son consultas DNS normales, pero '
          'un grupo de consultas lleva datos escondidos en los nombres de dominio que pide. Reconstruye esos '
          'datos: al juntarlos y descodificarlos aparece la flag tal cual, con la forma CTF{...}.',
          "CTF{pcap_exfiltracion_dns}",
          ['Escribe dns en la barra de filtro de Wireshark y mira a qué servidor (columna Destination) se envía '
            'cada consulta: casi todas van al mismo, y unas pocas a otro distinto.',
           'Esas consultas sospechosas piden nombres como 00-xxxxxxxxxxxxxxxx.sync.ejemplo-cdn.test: un número '
            'de orden, un guion y una cadena hexadecimal.',
           'Ordénalas por ese número, junta todas las cadenas hexadecimales en una y conviértela a texto (por '
            'ejemplo, en CyberChef con la receta From Hex).'],
          {"captura.pcap": make_pcap()})

# forense-10 · Reconstrucción de la línea de tiempo
tl = ["hora;fuente;evento", "03:10;firewall;conexión entrante desde IP externa", "03:17;auth;inicio de sesión exitoso admin",
      "03:18;auth;creación de cuenta svc_backup$", "03:25;filesystem;creación de upd.exe", "03:40;network;transferencia grande a 203.0.113.50"]
mezclado = tl[:1] + [tl[4], tl[2], tl[5], tl[1], tl[3]]
# Comprobación: el CSV debe permitir resolver el reto. Ordenado por hora, el tercer evento es de "auth"
# (la flag) y aparecen las cuatro fuentes que anuncia la descripción.
_orden = sorted((l.split(";") for l in mezclado[1:]), key=lambda r: r[0])
assert len(mezclado) == len(tl), "eventos_desordenados.csv debe contener todos los eventos"
assert _orden[2][1] == "auth", f"el tercer evento debería ser de auth, es {_orden[2][1]}"
assert len({r[1] for r in _orden}) == 4, "deben aparecer cuatro fuentes distintas"
challenge("forense-10", "reconstruccion-linea-de-tiempo", "Línea de tiempo del incidente", "forensics", "hard", 350,
          'Recibes eventos_desordenados.csv: los eventos de un incidente, cada uno con su hora, la fuente que '
          'lo registró (firewall, auth, filesystem o network) y una descripción, pero mezclados. Ponlos en '
          'orden cronológico y fíjate en el tercero. La flag es CTF{timeline_<fuente del tercer evento, tal '
          'como aparece en la columna fuente>}; por ejemplo, si fuera la fuente dns, sería CTF{timeline_dns}.',
          "CTF{timeline_auth}",
          ['Abre el CSV con una hoja de cálculo o un editor de texto y ordena las filas por la columna hora, de '
            'la más temprana a la más tardía (sin contar la fila de títulos). La flag usa la fuente de la tercera'
            ' fila ordenada.'], {"eventos_desordenados.csv": "\n".join(mezclado) + "\n"})

# forense-5 · Análisis de malware (muestra inofensiva con cadena ofuscada)
import base64
_key = 0x5A
_cfg = b"c2=update.ejemplo-cdn.test;mutex=CTF{malware_mutex_Global_x7q}"
_blob = ", ".join(f"0x{b ^ _key:02x}" for b in _cfg)
muestra = ("// MUESTRA SINTETICA E INOFENSIVA — pseudocódigo en texto, no se ejecuta.\n"
           "// Representa el desensamblado de un dropper: su configuración (C2 y mutex) está cifrada con XOR de un byte.\n\n"
           "static const unsigned char CFG[] = { " + _blob + " };\n\n"
           "void init_config(void) {\n"
           "    for (int i = 0; i < sizeof(CFG); i++)\n"
           f"        cfg_plain[i] = CFG[i] ^ KEY;   // KEY se calcula abajo\n"
           "}\n\n"
           "unsigned char derive_key(void) {\n"
           "    // la clave es el último byte del nombre de la sección ('.tex' + 'Z')\n"
           "    return section_name[4];\n"
           "}\n\n"
           "// Cadenas visibles en la sección .rdata:\n"
           "//   \"Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run\"\n"
           "//   \"UpdateService\"\n"
           "// Nombre de la sección ejecutable: \".texZ\"\n")
challenge("forense-5", "analisis-de-malware", "Análisis de malware: configuración cifrada", "forensics", "hard", 350,
          'Recibes muestra.c.txt, el código de un programa malicioso escrito como texto: no se ejecuta, solo se'
          ' lee. El programa guarda su configuración cifrada en el arreglo CFG y la descifra al arrancar con '
          'una clave que él mismo calcula. Descifra esa configuración: dentro hay un campo mutex= cuyo valor ya'
          ' tiene la forma CTF{...}, y ese valor completo es la flag.',
          "CTF{malware_mutex_Global_x7q}",
          ['Lee init_config(): cada byte de CFG se combina con KEY mediante ^, que es la operación XOR. '
            'derive_key() devuelve section_name[4], el carácter en la posición 4 (contando desde 0) del nombre de'
            ' la sección que aparece al final del archivo; el código ASCII de ese carácter es la clave.',
           'Aplica XOR con esa clave, un solo byte, a todos los valores de CFG y convierte el resultado a texto:'
            ' por ejemplo, en CyberChef con From Hex (delimitador «0x with comma») y XOR, o con un script de pocas líneas.'],
          {"muestra.c.txt": muestra})

# forense-16 · Informe pericial
hallazgos = ["H1;Hash de la imagen verificado;OK", "H2;Cadena de custodia íntegra;OK",
             "H3;Cuenta svc_backup$ creada por el atacante;CRITICO", "H4;Exfiltración a 203.0.113.50;CRITICO",
             "H5;Antivirus desactualizado;BAJO"]
challenge("forense-16", "informe-pericial", "Informe pericial: hallazgos críticos", "forensics", "hard", 350,
          'Recibes hallazgos.csv, la lista de hallazgos de una investigación; cada uno tiene una severidad (OK,'
          ' BAJO o CRITICO). El resumen del informe pericial necesita saber cuántos hallazgos son críticos. La '
          'flag es CTF{informe_<ese número, en cifras>}; por ejemplo, CTF{informe_7}.',
          "CTF{informe_2}",
          ['Abre el CSV y cuenta las filas cuya última columna dice CRITICO, sin contar la fila de títulos.'], {"hallazgos.csv": "id;hallazgo;severidad\n" + "\n".join(hallazgos) + "\n"})

# ───────────────────────── cripto ─────────────────────────
import itertools
import math


def rsa_keys(p, q, e=65537):
    n = p * q
    d = pow(e, -1, (p - 1) * (q - 1))
    return n, e, d


def txt_to_int(s: str) -> int:
    return int.from_bytes(s.encode(), "big")


# cripto-39 · Fundamentos de cifrado
secreto = "CTF{fundamentos_cifrado_simetrico}"
clave = 7
cif = bytes((b + clave) % 256 for b in secreto.encode()).hex()
challenge("cripto-39", "fundamentos-de-cifrado", "Fundamentos: desplazamiento de bytes", "crypto", "easy", 100,
          'Recibes mensaje.hex, un mensaje cifrado escrito en hexadecimal (dos caracteres por byte). Para '
          'cifrarlo, a cada byte se le sumó el mismo número secreto, entre 0 y 255, volviendo a empezar desde 0'
          ' al pasar de 255. Recupera el mensaje original: la flag es el propio mensaje, que empieza por CTF{.',
          secreto, ['Convierte primero el hexadecimal en bytes: cada pareja de caracteres, como 4a, es un byte. Para '
            'descifrar hay que restar a cada byte la misma clave, y como solo hay 256 claves posibles se pueden '
            'probar todas.',
           'Atajo: el mensaje empieza por C, cuyo código es 0x43. Resta 0x43 al primer byte cifrado y tendrás la'
            ' clave; después réstala a todos los bytes (con un script o en CyberChef: From Hex y SUB).'],
          {"mensaje.hex": cif + "\n"})

# cripto-30 · XOR
clave_xor = b"K3y"
texto = b"CTF{xor_clave_corta_reutilizada}"
xored = bytes(b ^ clave_xor[i % 3] for i, b in enumerate(texto)).hex()
challenge("cripto-30", "xor-bit-a-bit", "XOR: clave corta reutilizada", "crypto", "easy", 100,
          'Recibes cifrado.hex, un mensaje en hexadecimal cifrado con XOR y una clave de 3 bytes que se repite:'
          ' el byte 1 de la clave cifra el byte 1 del mensaje, el 2 el 2, el 3 el 3, otra vez el 1 el byte 4, y'
          ' así hasta el final. Sabes que el mensaje empieza por CTF. Recupera el mensaje completo: ese mensaje'
          ' es la flag.',
          texto.decode(), ['XOR se deshace consigo mismo: si cifrado = mensaje XOR clave, entonces clave = mensaje XOR cifrado. '
            'Conoces los 3 primeros bytes del mensaje, y la clave mide justo 3 bytes.',
           'Haz XOR de los 3 primeros bytes del cifrado con C, T y F (0x43, 0x54, 0x46) para obtener la clave, y'
            ' aplícala repetida sobre todo el cifrado, por ejemplo en CyberChef con From Hex y después XOR.'], {"cifrado.hex": xored + "\n"})

# cripto-22 · Vigenère
def vig(t, k):
    out, j = [], 0
    for c in t:
        if c.isalpha():
            s = ord(k[j % len(k)]) - 65
            out.append(chr((ord(c) - 65 + s) % 26 + 65))
            j += 1
        else:
            out.append(c)
    return "".join(out)


pt = "LA SEGURIDAD DE UN SISTEMA DEPENDE DE SU ESLABON MAS DEBIL Y ESTE ES UN VIGENERE ROTO POR LONGITUD DE CLAVE"
challenge("cripto-22", "cifrado-de-vigenere", "Vigenère: longitud de clave", "crypto", "medium", 200,
          'Recibes cifrado.txt, un texto en español escrito en mayúsculas y cifrado con Vigenère usando una '
          'clave de 5 letras; los espacios no se cifraron. Sabes que el texto original contiene las palabras '
          'VIGENERE ROTO. Averigua la clave: la flag es la clave, no el texto, en la forma CTF{<clave en '
          'minúsculas>}; por ejemplo, con la clave PERRO sería CTF{perro}.',
          "CTF{lunar}", ['En Vigenère cada letra se desplaza según la letra de la clave que le toca, y la clave se repite cada'
            ' 5 letras (sin contar espacios). Así, las letras 1, 6, 11… usan todas el mismo desplazamiento, igual'
            ' que un César.',
           'Separa el texto en 5 grupos (letras 1, 6, 11…; letras 2, 7, 12…; etc.) y rompe cada grupo como un '
            'César: en español la letra más frecuente suele ser la E. La flag no es la frase del texto: es la '
            'clave de 5 letras, en minúsculas.',
           'Atajo: busca en el cifrado un trozo con la forma de VIGENERE ROTO (8 letras, espacio, 4 letras) y '
            'resta letra a letra el texto conocido: salen las letras de la clave, en algún orden rotado. También '
            'puedes usar un descifrador de Vigenère en línea, como el de dCode, indicando una clave de 5 letras.'],
          {"cifrado.txt": vig(pt, "LUNAR") + "\n"})

# cripto-13 · RSA fundamentos
p, q = 1000003, 1000033
n, e, d = rsa_keys(p, q)
flag13 = "CTF{rsa}"
challenge("cripto-13", "rsa-fundamentos", "RSA: módulo pequeño", "crypto", "medium", 250,
          'Recibes datos.txt con una clave pública RSA (n y e) y c, una lista de números separados por comas: '
          'cada número es un carácter del mensaje cifrado por separado. El módulo n es tan pequeño que se puede'
          ' factorizar. Descifra los números y conviértelos en caracteres: el mensaje es la flag, con la forma '
          'CTF{...}.',
          "CTF{rsa}", ['Para descifrar RSA necesitas la clave privada d, y para calcularla necesitas los dos primos p y q '
            'con n = p·q. Aquí los dos primos están cerca de 1 000 000: una búsqueda corta los encuentra.',
           'Con p y q: phi = (p−1)·(q−1) y d es el inverso de e módulo phi (en Python, d = pow(e, -1, phi)).',
           'Cada número de c se descifra con m = c^d mod n (en Python, pow(c, d, n)); m es el código ASCII de un'
            ' carácter (chr(m) en Python).'],
          {"datos.txt": f"n={n}\ne={e}\nc={','.join(str(pow(ord(ch), e, n)) for ch in flag13)}\n"})

# cripto-14 · Hashing y colisiones: colisión sobre un hash truncado
_legit = "Transferir 100 USD a la cuenta 4455 (contrato legitimo)"
_trunc = hashlib.sha256(_legit.encode()).hexdigest()[:5]  # 20 bits
_n = 0
while hashlib.sha256(f"Transferir 9999 USD a la cuenta 6677 ref={_n}".encode()).hexdigest()[:5] != _trunc:
    _n += 1
challenge("cripto-14", "hashing-y-colisiones", "Hashing: colisión en un hash truncado", "crypto", "medium", 250,
          'Recibes contrato_legitimo.txt, firma_guardada.txt y LEEME.txt. El sistema de firmas solo guarda los '
          '5 primeros caracteres hexadecimales (20 bits) del SHA-256 de cada contrato. Un atacante quiere que '
          "el contrato fraudulento 'Transferir 9999 USD a la cuenta 6677 ref=<N>' tenga la misma firma guardada"
          ' que el legítimo. Encuentra el menor N (0, 1, 2…) que lo consigue. La flag es CTF{colision_<N>}; por'
          ' ejemplo, CTF{colision_42}.',
          f"CTF{{colision_{_n}}}",
          ['Prueba N = 0, 1, 2, ... con un bucle: calcula el SHA-256 del texto del contrato fraudulento con ese '
            'N, sin salto de línea, y compara sus 5 primeros caracteres con firma_guardada.txt.',
           'Con 20 bits bastan del orden de un millón de intentos: unos segundos en Python, con '
            "hashlib.sha256(f'Transferir 9999 USD a la cuenta 6677 ref={n}'.encode()).hexdigest()[:5]."],
          {"contrato_legitimo.txt": _legit + "\n",
           "firma_guardada.txt": _trunc + "\n",
           "LEEME.txt": "La firma guardada es sha256(contrato)[:5] en hexadecimal.\nEl contrato fraudulento tiene el formato:\n"
                        "Transferir 9999 USD a la cuenta 6677 ref=<N>\n(sin salto de línea al calcular el hash)\n"})

# cripto-6 · Módulos RSA compartidos (primo común)
p1, p2, p3 = 1000003, 1000033, 1000037
n1, n2 = p1 * p2, p1 * p3
challenge("cripto-6", "modulos-rsa-compartidos", "RSA: primo compartido", "crypto", "hard", 300,
          'Recibes claves.txt con dos claves públicas RSA, n1 y n2. Cada una es el producto de dos primos, pero'
          ' quien las generó repitió uno de los primos en las dos claves. Encuentra ese primo compartido. La '
          'flag es CTF{<el primo, en cifras>}; por ejemplo, CTF{104729}.',
          f"CTF{{{p1}}}", ['Si un mismo primo divide a n1 y a n2, es un divisor común de los dos. El máximo común divisor (MCD) '
            'de dos números se calcula al instante aunque sean enormes, sin factorizar nada: en Python, '
            'math.gcd(n1, n2).'], {"claves.txt": f"n1={n1}\nn2={n2}\ne=65537\n"})

# cripto-2 · Padding oracle (simulación de respuestas)
bloques = ["bloque;relleno_valido"]
for guess in range(256):
    bloques.append(f"{guess};{'SI' if guess == 0x5a else 'NO'}")
challenge("cripto-2", "padding-oracle", "Padding oracle: respuestas del servidor", "crypto", "hard", 350,
          'Recibes oraculo.csv: un atacante probó contra un servidor los 256 valores posibles de un byte '
          '(columna bloque, de 0 a 255), y la columna relleno_valido anota si el servidor aceptó el relleno '
          '(SI) o no (NO). Solo un intento fue aceptado. La flag es CTF{oraculo_<valor de ese intento en '
          'hexadecimal, con dos cifras en minúsculas>}; por ejemplo, para el 10 sería CTF{oraculo_0a}.',
          "CTF{oraculo_5a}", ['Busca la única fila cuya columna relleno_valido vale SI.',
           'El valor de esa fila está en decimal: conviértelo a hexadecimal (por ejemplo, 255 es ff) y escríbelo'
            ' en minúsculas.'],
          {"oraculo.csv": "\n".join(bloques) + "\n"})

# cripto-7 · Factorización de claves débiles
pa, qa = 1000003, 1000033
challenge("cripto-7", "factorizacion-claves-debiles", "Claves débiles: módulo diminuto", "crypto", "hard", 300,
          'Recibes n.txt con el módulo n de una clave RSA. n es el producto de dos primos y es tan pequeño que '
          'se puede descomponer en sus factores. Encuentra los dos primos. La flag es CTF{<primo menor>_<primo '
          'mayor>}; por ejemplo, CTF{101_113}.',
          f"CTF{{{pa}_{qa}}}", ['Divide n entre 3, 5, 7, 9… hasta encontrar un número que lo divida exactamente; basta con llegar a '
            'su raíz cuadrada. Aquí n tiene 13 cifras y los dos primos rondan el millón, así que un script tarda '
            'menos de un segundo (también factordb.com o sympy.factorint(n) en Python).'], {"n.txt": f"n={pa * qa}\n"})

# cripto-4 · Curvas elípticas: fundamentos (suma de puntos)
P_, a_, b_ = 97, 2, 3
def ec_add(P, Q):
    if P is None: return Q
    if Q is None: return P
    if P[0] == Q[0] and (P[1] + Q[1]) % P_ == 0: return None
    if P == Q: l = (3 * P[0] ** 2 + a_) * pow(2 * P[1], -1, P_) % P_
    else: l = (Q[1] - P[1]) * pow(Q[0] - P[0], -1, P_) % P_
    x = (l * l - P[0] - Q[0]) % P_
    return (x, (l * (P[0] - x) - P[1]) % P_)
G = (3, 6)
R = ec_add(G, G)
challenge("cripto-4", "curvas-elipticas-fundamentos", "ECC: duplicar un punto", "crypto", "hard", 300,
          f"Recibes curva.txt con la curva elíptica y^2 = x^3 + {a_}x + {b_} sobre los enteros módulo {P_} y el "
          f"punto G={G}. Calcula 2G, es decir, G + G (la duplicación del punto). La flag es CTF{{ecc_<x>_<y>}} "
          f"con las coordenadas del resultado; por ejemplo, para el punto (5, 12) sería CTF{{ecc_5_12}}.",
          f"CTF{{ecc_{R[0]}_{R[1]}}}", ["Fórmula de duplicación: λ=(3x²+a)/(2y), donde a es el coeficiente de x en la curva. Después, x' = λ²"
            " − 2x e y' = λ·(x − x') − y.",
           'Todo se calcula módulo p, y dividir es multiplicar por el inverso modular: λ = (3x² + a) · (2y)⁻¹ '
            "mod p. En Python, el inverso de 2y es pow(2*y, -1, p). Reduce también x' e y' módulo p."],
          {"curva.txt": f"p={P_}\na={a_}\nb={b_}\nG={G}\n"})

# cripto-0 · Longitud de clave insuficiente
k_ = 4242
pt_ = b"CTF{clave_de_16_bits_insuficiente}"
ks = bytes([(k_ >> 8) & 255, k_ & 255])
challenge("cripto-0", "longitud-de-clave-insuficiente", "Clave de 16 bits: fuerza bruta", "crypto", "expert", 400,
          'Recibes cifrado.hex, un mensaje en hexadecimal cifrado con XOR y una clave de solo 2 bytes (16 bits)'
          ' que se repite: el primer byte de la clave cifra las posiciones 1, 3, 5… y el segundo las 2, 4, 6…. '
          'Recupera el mensaje: la flag es el propio mensaje, que empieza por CTF{.',
          pt_.decode(), ['Son solo 65 536 claves: un bucle que pruebe cada pareja de bytes (de 0 a 255 cada uno), descifre con'
            ' XOR y se quede con el resultado que empieza por CTF{ termina en menos de un segundo.',
           'Atajo: como sabes que el mensaje empieza por CT, haz XOR de los dos primeros bytes del cifrado con '
            '0x43 y 0x54: eso es la clave.'],
          {"cifrado.hex": bytes(b ^ ks[i % 2] for i, b in enumerate(pt_)).hex() + "\n"})

# cripto-3 · Ruptura de RSA real (e pequeño sin padding)
msg3 = txt_to_int("CTF{e3}")
challenge("cripto-3", "ruptura-de-rsa-real", "RSA sin padding: e=3", "crypto", "expert", 450,
          'Recibes datos.txt con una clave pública RSA (e=3 y n) y un mensaje cifrado c. El mensaje se cifró '
          'tal cual, sin el relleno que RSA usa en la práctica, y es tan corto que eso lo debilita. Recupéralo:'
          ' convertido de número a texto, el mensaje es la flag, con la forma CTF{...}.',
          "CTF{e3}", ['Si m^3 < n entonces c es un cubo perfecto: RSA cifra con c = m^e mod n, y aquí, con e = 3 y un '
            'mensaje tan corto, la operación módulo n no llega a cambiar nada. Así que m es la raíz cúbica de c.',
           'c es demasiado grande para una raíz con decimales: usa una raíz entera exacta (gmpy2.iroot(c, 3) o '
            'sympy.integer_nthroot(c, 3) en Python) y convierte m a texto con m.to_bytes((m.bit_length() + 7) // '
            "8, 'big').decode()."],
          {"datos.txt": f"e=3\nn={1000003 * 1000033}\nc={msg3 ** 3}\n"})

# cripto-1 · ECC mal implementada (punto inválido / orden pequeño)
G1 = (3, 6)
def ec_mul(k, P):
    R = None
    for _ in range(k): R = ec_add(R, P)
    return R
secreto_k = 3
Q = ec_mul(secreto_k, G1)
challenge("cripto-1", "ecc-mal-implementada", "ECC: curva diminuta", "crypto", "expert", 500,
          f"Recibes publico.txt con la curva elíptica y^2 = x^3 + 2x + 3 sobre los enteros módulo 97, el punto "
          f"base G={G1} y la clave pública Q={Q}. La clave pública se obtuvo sumando G consigo mismo k veces (Q "
          f"= kG), y k es la clave privada. Encuentra k. La flag es CTF{{ecc_k_<k>}}; por ejemplo, "
          f"CTF{{ecc_k_25}}.",
          f"CTF{{ecc_k_{secreto_k}}}", ['El grupo es diminuto: prueba k=1,2,3,... Calcula G, 2G = G + G, 3G = 2G + G… y compara cada '
            'resultado con Q; en una curva tan pequeña llegas en pocos pasos.',
           'Para sumar dos puntos distintos: λ = (y2 − y1)/(x2 − x1), x3 = λ² − x1 − x2, y3 = λ·(x1 − x3) − y1, '
            'todo módulo 97 (dividir es multiplicar por el inverso: pow(d, -1, 97) en Python). La duplicación es '
            'la del reto «Curvas elípticas: fundamentos».'],
          {"publico.txt": f"p=97\na=2\nb=3\nG={G1}\nQ={Q}\n"})


def finish():
    used = {c["slug"] for c in CHALLENGES}
    extra = set(SOLUTIONS) - used
    if extra:
        raise SystemExit(f"SOLUTIONS tiene guías para slugs inexistentes: {sorted(extra)}")
    index = os.path.join(OUT, "index.json")
    with open(index, "w", encoding="utf-8") as fh:
        json.dump(CHALLENGES, fh, ensure_ascii=False, indent=2)
    print(f"{len(CHALLENGES)} retos generados en {OUT} ({len(used)} con guía)")


if __name__ == "__main__":
    pass
finish()
