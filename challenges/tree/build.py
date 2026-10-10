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
    meta = dict(node=node, slug=slug, name=name, category=category, difficulty=difficulty,
                points=points, description=description, flag=flag, hints=hints, files=manifest)
    with open(os.path.join(d, "challenge.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    CHALLENGES.append(meta)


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
          "El registro de custodia encadena cada entrada con el hash de la anterior. Una entrada fue alterada. "
          "La flag es CTF{custodia_<ID de la primera entrada cuyo hash no coincide, en minúsculas>}.",
          "CTF{custodia_ev-004}",
          ["hash_entry = SHA-256 de 'id|item|entrega|recibe|hash_prev'", "Recalcula cada fila y compara con hash_entry"],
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
          "Se entregan tres copias forenses y los hashes SHA-256 originales. Una copia no coincide. "
          "La flag es CTF{hash_<nombre del archivo alterado sin extensión>}.",
          "CTF{hash_evidencia_b}",
          ["sha256sum *.img", "Compara con hashes_originales.txt"], files)

# forense-34 · Imagen bit a bit
sector = bytearray(512)
sector[0:3] = b"\xeb\x3c\x90"
sector[3:11] = b"MSDOS5.0"
sector[510:512] = b"\x55\xaa"
slack = bytearray(2048)
msg = b"FLAG=CTF{imagen_bit_a_bit_slack_space}"
slack[600:600 + len(msg)] = msg
challenge("forense-34", "imagen-bit-a-bit", "Imagen bit a bit: espacio sobrante", "forensics", "medium", 200,
          "La imagen conserva datos fuera de los archivos visibles. Inspecciona los bytes crudos y recupera la flag.",
          "CTF{imagen_bit_a_bit_slack_space}",
          ["strings disco.img", "El texto está en un área no asignada"],
          {"disco.img": bytes(sector) + bytes(slack)})

# forense-28 · Timestamps del sistema de archivos
mft = ["archivo;modificado;accedido;cambiado_mft;creado"]
mft += ["informe.docx;2026-03-02 09:10:00;2026-03-02 09:12:00;2026-03-02 09:10:00;2026-03-01 18:00:00",
        "notas.txt;2026-03-02 10:00:00;2026-03-02 10:05:00;2026-03-02 10:00:00;2026-03-02 09:55:00",
        "backup.zip;2026-03-03 02:14:00;2026-03-03 02:14:00;2026-03-03 02:14:00;2026-03-03 02:14:00",
        "cliente.xls;2019-01-01 00:00:00;2026-03-03 02:20:00;2026-03-03 02:21:07;2026-03-03 02:21:07"]
challenge("forense-28", "timestamps-del-sistema", "Timestamps: el archivo que miente", "forensics", "medium", 200,
          "Un archivo muestra fecha de modificación anterior a su creación. Es señal de manipulación de tiempos. "
          "La flag es CTF{timestomp_<nombre del archivo sin extensión>}.",
          "CTF{timestomp_cliente}",
          ["Compara 'modificado' con 'creado'", "Un archivo no puede modificarse antes de existir"],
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
          "Volcado de memoria de un equipo comprometido. Un proceso fue desenlazado de la lista activa para esconderse. "
          "Encuéntralo escaneando las estructuras de proceso (formato en LEEME.txt) y revisa su línea de comandos: la flag está ahí.",
          "CTF{ram_proceso_oculto_3777}",
          ["Cuenta los registros PRC1 y compáralos con los que tienen enlazado=1", "strings también sirve para ver la línea de comandos"],
          {"memoria.raw": bytes(_dump), "LEEME.txt": leeme})

# forense-20 · Análisis de disco
tabla = ["# particion;inicio;fin;sistema;estado",
         "1;2048;1050623;NTFS;activa", "2;1050624;2099199;ext4;activa", "3;2099200;3147775;FAT32;ELIMINADA (entrada recuperada)"]
entrada = bytearray(1024)
txt = b"RECUPERADO: CTF{analisis_de_disco_particion_3}"
entrada[100:100 + len(txt)] = txt
challenge("forense-20", "analisis-de-disco", "Análisis de disco: partición eliminada", "forensics", "medium", 250,
          "La tabla de particiones muestra una entrada eliminada. Inspecciona el fragmento recuperado de esa partición.",
          "CTF{analisis_de_disco_particion_3}",
          ["strings particion3.bin"], {"tabla_particiones.txt": "\n".join(tabla) + "\n", "particion3.bin": bytes(entrada)})

# forense-19 · Registro de eventos
ev = []
for i in range(1, 41):
    ev.append(f"2026-03-04T08:{i % 60:02d}:00Z;4624;logon;usuario=jperez;origen=10.0.0.{i % 20 + 2}")
for i in range(6):
    ev.append(f"2026-03-04T03:1{i}:00Z;4625;fallo;usuario=admin;origen=185.220.101.7")
ev.append("2026-03-04T03:17:42Z;4624;logon;usuario=admin;origen=185.220.101.7")
ev.append("2026-03-04T03:18:10Z;4720;cuenta_creada;usuario=svc_backup$;origen=185.220.101.7")
challenge("forense-19", "registro-de-eventos", "Registro de eventos: acceso tras fuerza bruta", "forensics", "medium", 250,
          "Hubo varios fallos de inicio de sesión seguidos de un acceso exitoso desde la misma IP. "
          "La flag es CTF{eventos_<IP atacante con los puntos reemplazados por guiones bajos>}.",
          "CTF{eventos_185_220_101_7}",
          ["Filtra los eventos 4625", "La IP repetida que luego logra 4624 es la del atacante"],
          {"eventos.log": "\n".join(ev) + "\n"})

# forense-27 · Artefactos del registro de Windows
reg = ["[HKLM\\SYSTEM\\CurrentControlSet\\Enum\\USBSTOR\\Disk&Ven_Kingston&Prod_DataTraveler&Rev_1.00\\0019E0A1B2C3D4]",
       "\"FriendlyName\"=\"Kingston DataTraveler\"", "\"LastArrival\"=\"2026-03-03 01:58:11\"", "",
       "[HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run]", "\"Updater\"=\"C:\\\\Users\\\\Public\\\\upd.exe\"", "",
       "[HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RecentDocs]", "\"0\"=\"plan_confidencial.docx\""]
challenge("forense-27", "artefactos-registro-windows", "Registro de Windows: persistencia", "forensics", "medium", 250,
          "Un export del registro contiene una clave de persistencia (Run). "
          "La flag es CTF{registro_<nombre del ejecutable sin extensión>}.",
          "CTF{registro_upd}",
          ["La clave Run lanza programas al iniciar sesión"], {"export.reg": "\n".join(reg) + "\n"})

# forense-11 · Detección de anti-forense
log = ["2026-03-05 10:00:01 INFO inicio de sesión usuario=root", "2026-03-05 10:02:14 INFO comando ejecutado: ls /var/www",
       "2026-03-05 10:03:55 INFO comando ejecutado: tar czf /tmp/x.tgz /srv/data",
       "2026-03-05 11:47:09 INFO comando ejecutado: cat /etc/passwd",
       "2026-03-05 11:48:30 INFO fin de sesión usuario=root"]
challenge("forense-11", "deteccion-anti-forense", "Anti-forense: el hueco en los logs", "forensics", "hard", 300,
          "El log tiene un hueco de tiempo sospechoso entre dos entradas consecutivas. "
          "La flag es CTF{antiforense_<hora de inicio del hueco hhmmss>}.",
          "CTF{antiforense_100355}",
          ["Calcula la diferencia entre líneas consecutivas", "El mayor salto indica borrado"],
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
          "Se capturó el tráfico de un equipo sospechoso (archivo .pcap, ábrelo con Wireshark o tshark). "
          "Entre las consultas DNS normales hay un grupo que no encaja: alguien está sacando datos escondidos en los nombres "
          "de dominio. Reconstruye lo que se exfiltró; la flag está dentro de esos datos.",
          "CTF{pcap_exfiltracion_dns}",
          ["Filtra dns y fíjate en qué servidor DNS responde cada consulta", "Las etiquetas de los subdominios sospechosos son hexadecimal",
           "Ordena por el prefijo numérico, concatena el hex y conviértelo a texto"],
          {"captura.pcap": make_pcap()})

# forense-10 · Reconstrucción de la línea de tiempo
tl = ["hora;fuente;evento", "03:10;firewall;conexión entrante desde IP externa", "03:17;auth;inicio de sesión exitoso admin",
      "03:18;auth;creación de cuenta svc_backup$", "03:25;filesystem;creación de upd.exe", "03:40;network;transferencia grande a 203.0.113.50"]
mezclado = tl[:1] + [tl[4], tl[2], tl[5], tl[3]]
challenge("forense-10", "reconstruccion-linea-de-tiempo", "Línea de tiempo del incidente", "forensics", "hard", 350,
          "Los eventos llegaron desordenados desde cuatro fuentes. Ordénalos cronológicamente. "
          "La flag es CTF{timeline_<fuente del tercer evento en orden cronológico>}.",
          "CTF{timeline_auth}",
          ["Ordena por la columna hora"], {"eventos_desordenados.csv": "\n".join(mezclado) + "\n"})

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
          "Análisis estático de un dropper (pseudocódigo en texto, no ejecuta nada). Su configuración está cifrada: "
          "deduce la clave a partir del código, descífrala y extrae los indicadores de compromiso. "
          "La flag es el nombre del mutex que aparece en la configuración.",
          "CTF{malware_mutex_Global_x7q}",
          ["Lee derive_key(): la clave sale de un carácter del nombre de sección", "XOR de un byte sobre el arreglo CFG"],
          {"muestra.c.txt": muestra})

# forense-16 · Informe pericial
hallazgos = ["H1;Hash de la imagen verificado;OK", "H2;Cadena de custodia íntegra;OK",
             "H3;Cuenta svc_backup$ creada por el atacante;CRITICO", "H4;Exfiltración a 203.0.113.50;CRITICO",
             "H5;Antivirus desactualizado;BAJO"]
challenge("forense-16", "informe-pericial", "Informe pericial: hallazgos críticos", "forensics", "hard", 350,
          "Lista de hallazgos del caso. La flag es CTF{informe_<número de hallazgos con severidad CRITICO>}.",
          "CTF{informe_2}",
          ["Cuenta las filas con severidad CRITICO"], {"hallazgos.csv": "id;hallazgo;severidad\n" + "\n".join(hallazgos) + "\n"})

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
          "Cada byte del mensaje se desplazó sumando una clave fija (0-255). Recupera el texto.",
          secreto, ["Prueba las 256 claves posibles", "El texto claro empieza por 'CTF{'"],
          {"mensaje.hex": cif + "\n"})

# cripto-30 · XOR
clave_xor = b"K3y"
texto = b"CTF{xor_clave_corta_reutilizada}"
xored = bytes(b ^ clave_xor[i % 3] for i, b in enumerate(texto)).hex()
challenge("cripto-30", "xor-bit-a-bit", "XOR: clave corta reutilizada", "crypto", "easy", 100,
          "Un mensaje fue cifrado con XOR usando una clave de 3 bytes repetida. Sabes que empieza por 'CTF'.",
          texto.decode(), ["texto ^ cifrado revela la clave en los primeros bytes"], {"cifrado.hex": xored + "\n"})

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


pt = "LA SEGURIDAD DE UN SISTEMA DEPENDE DE SU ESLABON MAS DEBIL Y LA BANDERA ES VIGENERE ROTO POR LONGITUD DE CLAVE"
challenge("cripto-22", "cifrado-de-vigenere", "Vigenère: longitud de clave", "crypto", "medium", 200,
          "Texto en español cifrado con Vigenère (clave de 5 letras). El texto claro contiene la frase 'VIGENERE ROTO'. "
          "La flag es CTF{<CLAVE EN MINUSCULAS>}.",
          "CTF{lunar}", ["Kasiski o índice de coincidencia para la longitud", "Luego análisis de frecuencias por columna"],
          {"cifrado.txt": vig(pt, "LUNAR") + "\n"})

# cripto-13 · RSA fundamentos
p, q = 1000003, 1000033
n, e, d = rsa_keys(p, q)
flag13 = "CTF{rsa}"
challenge("cripto-13", "rsa-fundamentos", "RSA: módulo pequeño", "crypto", "medium", 250,
          "RSA con módulo pequeño. Factoriza n, calcula d y descifra cada número de c (uno por carácter ASCII).",
          "CTF{rsa}", ["n es producto de dos primos cercanos a 10^6"],
          {"datos.txt": f"n={n}\ne={e}\nc={','.join(str(pow(ord(ch), e, n)) for ch in flag13)}\n"})

# cripto-14 · Hashing y colisiones: colisión sobre un hash truncado
_legit = "Transferir 100 USD a la cuenta 4455 (contrato legitimo)"
_trunc = hashlib.sha256(_legit.encode()).hexdigest()[:5]  # 20 bits
_n = 0
while hashlib.sha256(f"Transferir 9999 USD a la cuenta 6677 ref={_n}".encode()).hexdigest()[:5] != _trunc:
    _n += 1
challenge("cripto-14", "hashing-y-colisiones", "Hashing: colisión en un hash truncado", "crypto", "medium", 250,
          "Un sistema de firmas solo guarda los primeros 5 caracteres hexadecimales (20 bits) del SHA-256 de cada contrato. "
          "Un atacante quiere hacer pasar un contrato fraudulento por el legítimo. Busca el menor valor de 'ref' para el que "
          "'Transferir 9999 USD a la cuenta 6677 ref=<N>' tenga la misma firma truncada que el contrato legítimo. "
          "La flag es CTF{colision_<N>}.",
          f"CTF{{colision_{_n}}}",
          ["Prueba N = 0, 1, 2, ... y compara los 5 primeros caracteres del SHA-256", "Con 20 bits bastan del orden de un millón de intentos"],
          {"contrato_legitimo.txt": _legit + "\n",
           "firma_guardada.txt": _trunc + "\n",
           "LEEME.txt": "La firma guardada es sha256(contrato)[:5] en hexadecimal.\nEl contrato fraudulento tiene el formato:\n"
                        "Transferir 9999 USD a la cuenta 6677 ref=<N>\n(sin salto de línea al calcular el hash)\n"})

# cripto-6 · Módulos RSA compartidos (primo común)
p1, p2, p3 = 1000003, 1000033, 1000037
n1, n2 = p1 * p2, p1 * p3
challenge("cripto-6", "modulos-rsa-compartidos", "RSA: primo compartido", "crypto", "hard", 300,
          "Dos módulos RSA comparten un factor primo. Usa el MCD para factorizarlos. "
          "La flag es CTF{<primo compartido>}.",
          f"CTF{{{p1}}}", ["gcd(n1, n2)"], {"claves.txt": f"n1={n1}\nn2={n2}\ne=65537\n"})

# cripto-2 · Padding oracle (simulación de respuestas)
bloques = ["bloque;relleno_valido"]
for guess in range(256):
    bloques.append(f"{guess};{'SI' if guess == 0x5a else 'NO'}")
challenge("cripto-2", "padding-oracle", "Padding oracle: respuestas del servidor", "crypto", "hard", 350,
          "Registro de las respuestas de un oráculo de relleno al probar los 256 valores del último byte. "
          "La flag es CTF{oraculo_<valor hex del intento válido en minúsculas>}.",
          "CTF{oraculo_5a}", ["Busca la fila con relleno_valido=SI", "Convierte el decimal a hexadecimal"],
          {"oraculo.csv": "\n".join(bloques) + "\n"})

# cripto-7 · Factorización de claves débiles
pa, qa = 1000003, 1000033
challenge("cripto-7", "factorizacion-claves-debiles", "Claves débiles: módulo diminuto", "crypto", "hard", 300,
          "El módulo es demasiado pequeño. Factorízalo. La flag es CTF{<primo menor>_<primo mayor>}.",
          f"CTF{{{pa}_{qa}}}", ["Prueba divisores hasta la raíz cuadrada"], {"n.txt": f"n={pa * qa}\n"})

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
          f"Curva y^2 = x^3 + {a_}x + {b_} sobre F_{P_}. Calcula 2G con G={G}. La flag es CTF{{ecc_<x>_<y>}}.",
          f"CTF{{ecc_{R[0]}_{R[1]}}}", ["Fórmula de duplicación: λ=(3x²+a)/(2y)"],
          {"curva.txt": f"p={P_}\na={a_}\nb={b_}\nG={G}\n"})

# cripto-0 · Longitud de clave insuficiente
k_ = 4242
pt_ = b"CTF{clave_de_16_bits_insuficiente}"
ks = bytes([(k_ >> 8) & 255, k_ & 255])
challenge("cripto-0", "longitud-de-clave-insuficiente", "Clave de 16 bits: fuerza bruta", "crypto", "expert", 400,
          "Mensaje cifrado con XOR y una clave de solo 16 bits. Recupera el texto por fuerza bruta (empieza por 'CTF{').",
          pt_.decode(), ["Son solo 65 536 claves"],
          {"cifrado.hex": bytes(b ^ ks[i % 2] for i, b in enumerate(pt_)).hex() + "\n"})

# cripto-3 · Ruptura de RSA real (e pequeño sin padding)
msg3 = txt_to_int("CTF{e3}")
challenge("cripto-3", "ruptura-de-rsa-real", "RSA sin padding: e=3", "crypto", "expert", 450,
          "Mensaje corto cifrado con e=3 y sin relleno: c = m^3 no se reduce módulo n. Saca la raíz cúbica entera de c. "
          "El mensaje es la flag en ASCII.",
          "CTF{e3}", ["Si m^3 < n entonces c es un cubo perfecto"],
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
          f"Curva y^2 = x^3 + 2x + 3 sobre F_97 con G={G1} y clave pública Q={Q}. Recupera el escalar privado k tal que Q=kG. "
          "La flag es CTF{ecc_k_<k>}.",
          f"CTF{{ecc_k_{secreto_k}}}", ["El grupo es diminuto: prueba k=1,2,3,..."],
          {"publico.txt": f"p=97\na=2\nb=3\nG={G1}\nQ={Q}\n"})


def finish():
    index = os.path.join(OUT, "index.json")
    with open(index, "w", encoding="utf-8") as fh:
        json.dump(CHALLENGES, fh, ensure_ascii=False, indent=2)
    print(f"{len(CHALLENGES)} retos generados en {OUT}")


if __name__ == "__main__":
    pass
finish()
