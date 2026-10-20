FROM python:3.11.9-slim-bookworm

# Metadata de la plataforma. La flag de abajo es parte del reto: es un
# laboratorio didáctico aislado, sin salida a Internet y accesible solo por VPN.
LABEL ctf.name="Portal de Documentos Aurelia" \
      ctf.slug="portal-documentos-aurelia" \
      ctf.description="Portal de documentación interna que lee archivos según un parámetro de la URL y se protege con un filtro ingenuo contra Path Traversal (CWE-22). El estudiante debe esquivar el filtro para leer la flag en /flag.txt." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="manual" \
      ctf.flag_hash="104c873af9ce09add971caad965803fcaca3eb4668efc098594b1dd1426c7326" \
      ctf.points="150" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.hints="El visor construye la ruta del archivo a partir del parámetro doc|Prueba ../ y observa en el mensaje de error qué nombre llega realmente al servidor|El filtro elimina ../ una sola vez: piensa qué queda al borrar esa secuencia de ....//" \
      ctf.cve_refs="CWE-22; CWE-180" \
      ctf.stack="python"

# Usuario sin privilegios: la app no necesita root (el puerto 80 se enlaza sin
# privilegios dentro del contenedor).
RUN useradd --no-create-home --shell /usr/sbin/nologin ctfplayer

WORKDIR /app
COPY app.py /app/app.py
COPY docs /app/docs

# Flag del reto: legible por cualquier usuario, fuera del directorio de documentos.
RUN echo "CTF{el_filtro_ingenuo_no_detiene_path_traversal}" > /flag.txt && chmod 444 /flag.txt

USER ctfplayer

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1/salud', timeout=2).status == 200 else 1)"

CMD ["python", "-u", "app.py"]
