FROM python:3.11.9-slim-bookworm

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
LABEL ctf.hints="Revisa primero robots.txt y el código fuente de la portada.|El sitemap.xml incluye rutas no indexadas. Combina lo que ves en /dev/backup y el sitemap.|La ruta /api/v1/internal te llevará a un endpoint de depuración."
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
