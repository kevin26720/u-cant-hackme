import json

d = json.load(open('public/arbol3-final.json', encoding='utf-8'))
nodes = {n['id']: n for n in d['nodes']}
edges = d['edges']
struct = json.load(open('public/arbol3-branch-structure.json', encoding='utf-8'))

SCALE = 0.635
OFFX, OFFY = 15, 20


def tx(x):
    return round(x * SCALE + OFFX)


def ty(y):
    return round(y * SCALE + OFFY)


def tsize(r):
    return round(r * 2 * SCALE)


def esc(s):
    return s.replace("'", "\\'")


def gen_branch(branch, fn_name, image_map, content):
    order = struct[branch]['order']
    parent = struct[branch]['parent']
    extra = struct[branch]['extra']
    leaves = set(struct[branch]['leaves'])
    lines = []
    lines.append(f"const {branch.upper()}_NODES: SkillNode[] = [")
    for i, nid in enumerate(order):
        n = nodes[nid]
        c = content[i]
        prereq_ids = []
        p = parent.get(str(nid))
        if p is not None:
            prereq_ids.append(p)
        prereq_ids += extra.get(str(nid), [])
        prereq_str = ', '.join(str(p) for p in prereq_ids)
        extra_parts = []
        if i == 0:
            extra_parts.append("isRoot: true")
            if branch in image_map:
                extra_parts.append(f"image: '{image_map[branch]}'")
        if nid in leaves:
            extra_parts.append("isFinal: true")
        if c.get('progress'):
            cur, tot = c['progress']
            extra_parts.append(f"progress: {{ current: {cur}, total: {tot} }}")
        extra_str = ''
        if extra_parts:
            extra_str = ", { " + ', '.join(extra_parts) + " }"
        lines.append(
            f"  {fn_name}({nid}, {tx(n['x'])}, {ty(n['y'])}, {tsize(n['r'])}, '{c['icon']}', '{esc(c['title'])}',\n"
            f"    '{esc(c['description'])}',\n"
            f"    '{c['status']}', [{prereq_str}]{extra_str}),"
        )
    lines.append("];")
    return '\n'.join(lines)


FORENSE_CONTENT = [
    {'title': 'Cadena de custodia', 'description': 'Preservar la integridad de la evidencia desde el momento de la recolección.', 'status': 'completed', 'icon': 'start'},
    {'title': 'Hash de verificación', 'description': 'MD5/SHA-256 para probar que una copia forense no fue alterada.', 'status': 'completed', 'icon': 'shield'},
    {'title': 'Imagen bit a bit', 'description': 'Clonado exacto del medio original con dd / FTK Imager.', 'status': 'completed', 'icon': 'node'},
    {'title': 'Metadatos EXIF', 'description': 'Datos ocultos en fotos y documentos que delatan origen y edición.', 'status': 'completed', 'icon': 'eye'},
    {'title': 'Timestamps del sistema de archivos', 'description': 'MACB times en NTFS/ext4 y qué revelan sobre la actividad real.', 'status': 'in_progress', 'icon': 'bulb', 'progress': (2, 4)},
    {'title': 'Análisis de memoria RAM', 'description': 'Volcado y extracción de artefactos en vivo desde un dump de memoria.', 'status': 'locked', 'icon': 'heart'},
    {'title': 'Análisis de disco', 'description': 'Recuperación de particiones y archivos borrados.', 'status': 'locked', 'icon': 'gem'},
    {'title': 'Registro de eventos', 'description': 'Correlacionar logs de Windows/Linux con la línea de tiempo del incidente.', 'status': 'locked', 'icon': 'lock'},
    {'title': 'Artefactos del registro de Windows', 'description': 'Claves del registro que delatan ejecución, persistencia y USBs conectados.', 'status': 'locked', 'icon': 'key'},
    {'title': 'Detección de anti-forense', 'description': 'Identificar wipers, timestomping y logs alterados.', 'status': 'locked', 'icon': 'skull'},
    {'title': 'Captura de tráfico (PCAP)', 'description': 'Reconstrucción de sesiones y exfiltración a partir de una captura de red.', 'status': 'locked', 'icon': 'node'},
    {'title': 'Correlación de eventos', 'description': 'Cruzar evidencia de varias fuentes para confirmar una hipótesis.', 'status': 'locked', 'icon': 'chain'},
    {'title': 'Reconstrucción de la línea de tiempo', 'description': 'Unir toda la evidencia recolectada en una cronología coherente del incidente.', 'status': 'locked', 'icon': 'bulb'},
    {'title': 'Análisis de malware', 'description': 'Ingeniería inversa estática y dinámica del binario encontrado en la escena.', 'status': 'locked', 'icon': 'question'},
    {'title': 'Informe pericial', 'description': 'Redactar el informe final con validez legal.', 'status': 'locked', 'icon': 'gem'},
]

CRIPTO_CONTENT = [
    {'title': 'Fundamentos de cifrado', 'description': 'Conceptos base: claves, modos de operación y primitivas criptográficas.', 'status': 'completed', 'icon': 'start'},
    {'title': 'César y sustitución', 'description': 'Cifrados clásicos y por qué ceden ante análisis de frecuencias.', 'status': 'completed', 'icon': 'bulb'},
    {'title': 'XOR y operaciones a nivel de bit', 'description': 'Debilidades de un cifrado XOR con clave corta o reutilizada.', 'status': 'completed', 'icon': 'node'},
    {'title': 'Análisis de frecuencias', 'description': 'Explotar la distribución estadística del lenguaje para romper una sustitución.', 'status': 'completed', 'icon': 'eye'},
    {'title': 'Cifrado de Vigenère', 'description': 'Recuperar la longitud de clave y romper una polialfabética.', 'status': 'in_progress', 'icon': 'question', 'progress': (1, 3)},
    {'title': 'RSA: fundamentos', 'description': 'Claves públicas/privadas, exponentes y por qué un mal parámetro lo rompe todo.', 'status': 'locked', 'icon': 'key'},
    {'title': 'Hashing y colisiones', 'description': 'Funciones hash, ataques de cumpleaños y por qué MD5 ya no alcanza.', 'status': 'locked', 'icon': 'heart'},
    {'title': 'Módulos RSA compartidos', 'description': 'Factorizar por MCD cuando dos claves comparten un primo.', 'status': 'locked', 'icon': 'chain'},
    {'title': 'AES en modo ECB', 'description': 'Patrones filtrados por un modo de operación sin encadenamiento.', 'status': 'locked', 'icon': 'node'},
    {'title': 'Padding oracle', 'description': 'Descifrar byte a byte abusando de los errores de relleno del servidor.', 'status': 'locked', 'icon': 'lock'},
    {'title': 'Factorización de claves débiles', 'description': 'Módulos pequeños o generados con poca entropía.', 'status': 'locked', 'icon': 'gem'},
    {'title': 'Curvas elípticas: fundamentos', 'description': 'La aritmética detrás de ECC y su ventaja de clave corta.', 'status': 'locked', 'icon': 'bulb'},
    {'title': 'Longitud de clave insuficiente', 'description': 'Cuándo un tamaño de clave seguro deja de serlo.', 'status': 'locked', 'icon': 'key'},
    {'title': 'Ruptura de RSA real', 'description': 'Recuperar la clave privada de una implementación RSA real.', 'status': 'locked', 'icon': 'skull'},
    {'title': 'ECC mal implementada', 'description': 'Ataque práctico contra una curva elíptica mal parametrizada.', 'status': 'locked', 'icon': 'gem'},
]

WEB_CONTENT = [
    {'title': 'Reconocimiento', 'description': 'El punto de partida: mapear la superficie de ataque de una app web.', 'status': 'completed', 'icon': 'start'},
    {'title': 'Cabeceras y cookies', 'description': 'Auditoría de cabeceras de seguridad y flags de cookies.', 'status': 'completed', 'icon': 'shield'},
    {'title': 'Enumeración', 'description': 'Descubrir rutas, parámetros y endpoints ocultos.', 'status': 'completed', 'icon': 'eye', 'progress': (5, 5)},
    {'title': 'IDOR', 'description': 'Acceso indebido a recursos ajenos manipulando IDs.', 'status': 'available', 'icon': 'question'},
    {'title': 'Inyección SQL', 'description': 'Extracción de datos vía consultas SQL manipuladas.', 'status': 'in_progress', 'icon': 'gem', 'progress': (3, 5)},
    {'title': 'XSS almacenado', 'description': 'Persistencia de payload malicioso en la app.', 'status': 'locked', 'icon': 'flag'},
    {'title': 'Path Traversal', 'description': 'Escapar del directorio esperado para leer archivos arbitrarios del servidor.', 'status': 'locked', 'icon': 'node'},
    {'title': 'Command Injection', 'description': 'Ejecutar comandos del sistema operativo a través de un input mal saneado.', 'status': 'locked', 'icon': 'skull'},
    {'title': 'JWT / sesiones', 'description': 'Forjar o manipular tokens de sesión.', 'status': 'locked', 'icon': 'key', 'progress': (0, 3)},
    {'title': 'SSRF (opcional)', 'description': 'Forzar al servidor a hacer peticiones internas.', 'status': 'locked', 'icon': 'node'},
    {'title': 'CSRF', 'description': 'Forzar al navegador de una víctima autenticada a ejecutar una acción sin su consentimiento.', 'status': 'locked', 'icon': 'shield'},
    {'title': 'XXE (XML External Entity)', 'description': 'Abusar de un parser XML para leer archivos locales o hacer SSRF.', 'status': 'locked', 'icon': 'question'},
    {'title': 'Deserialización', 'description': 'Ejecución remota de código vía objetos deserializados.', 'status': 'locked', 'icon': 'chain'},
    {'title': 'SSTI', 'description': 'Inyectar sintaxis de motor de plantillas del lado del servidor para lograr RCE.', 'status': 'locked', 'icon': 'bulb'},
    {'title': 'Cadena de RCE', 'description': 'Encadenar todo lo anterior para lograr RCE completo.', 'status': 'locked', 'icon': 'skull'},
]

image_map = {'forense': '/forense.png', 'cripto': '/cripto.png', 'web': '/web.png'}

out = []
out.append(gen_branch('forense', 'forenseNode', image_map, FORENSE_CONTENT))
out.append(gen_branch('cripto', 'criptoNode', image_map, CRIPTO_CONTENT))
out.append(gen_branch('web', 'webNode', image_map, WEB_CONTENT))

with open('scratch_data_ts.txt', 'w', encoding='utf-8') as f:
    f.write('\n\n'.join(out))

print('written scratch_data_ts.txt')
