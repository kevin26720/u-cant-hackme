FROM python:3.11-slim-bookworm

# Etiquetas de metadata obligatorias
LABEL ctf.name="Enumeración de endpoints"
LABEL ctf.slug="endpoint-enumeration"
LABEL ctf.description="Sitio corporativo aparentemente inocuo que filtra rutas sensibles en robots.txt, comentarios HTML y sitemap. Encuentra el endpoint de depuración para leer la flag."
LABEL ctf.difficulty="easy"
LABEL ctf.category="web"
LABEL ctf.challenge_type="ctf"
LABEL ctf.generated_by="ai"
LABEL ctf.flag_hash="35f6060d88b9d47be5484ba13f52a9ecde8fe9e64938a9897b5540d341c97cfd"
LABEL ctf.points="100"
LABEL ctf.ports="80"
LABEL ctf.time_limit="15"
LABEL ctf.cpu="0.5"
LABEL ctf.memory="128m"
LABEL ctf.hints="Lo que no sale en el menú suele estar mencionado en otros sitios: mira el código fuente de la portada (Ctrl+U en el navegador) y el fichero /robots.txt, que lista las rutas que el sitio no quiere en los buscadores.|El fichero /sitemap.xml, el mapa del sitio para los buscadores, nombra una ruta de API interna que no debería ser pública. /dev/backup también la menciona.|Accede a /api/v1/internal para listar endpoints disponibles, luego ve a /api/v1/internal/debug para obtener la flag."
LABEL ctf.cve_refs="CWE-200; CWE-538"
LABEL ctf.stack="python"
LABEL ctf.flag_base="CTF{hidden_endpoints_are_not_security}"

# Flag por instancia (ver labs/_template): ctf-init.sh escribe $CTF_FLAG en /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

# Copiar aplicación. El contenedor corre como root para poder escuchar en el
# puerto 80 (igual que otros labs del proyecto); la flag es de solo lectura y
# el reto no tiene frontera de privilegios que proteger.
WORKDIR /app
COPY app.py /app/app.py

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
