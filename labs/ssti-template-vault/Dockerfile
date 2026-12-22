FROM python:3.11-slim-bookworm

LABEL ctf.name="Web: Server-Side Template Injection (SSTI)" \
      ctf.slug="ssti-template-vault" \
      ctf.description="Entorno de formacion donde los participantes analizan una aplicacion de generacion de reportes vulnerable a inyeccion de plantillas en Jinja2 (CWE-1336). El objetivo es explotar la evaluacion no sanitizada para obtener ejecucion remota de codigo (RCE) y recuperar la bandera del sistema en /flag.txt." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="manual" \
      ctf.flag_hash="a645f9a87e0c2bf8a77323e9470df4b0c657c49f4827683350af8d7c61386652" \
      ctf.points="250" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="256m" \
      ctf.hints="El formulario genera un reporte con lo que escribes en sus campos. Comprueba si el servidor copia tu texto tal cual o si lo interpreta como parte de una plantilla.|Escribe {{ 7 * 7 }} en un campo: si el reporte muestra 49, el servidor está evaluando tu texto como una plantilla Jinja2, el motor de plantillas de Python.|Desde una plantilla Jinja2 se puede llegar al sistema operativo: {{ cycler.__init__.__globals__.os.popen('cat /flag.txt').read() }} ejecuta una orden y muestra su salida en el reporte." \
      ctf.cve_refs="CWE-1336,CWE-94" \
      ctf.flag_base="CTF{j1nj42_sst1_rce_byp4ss_2026}"

RUN pip install --no-cache-dir jinja2==3.1.4 markupsafe==2.1.5

RUN useradd -m -u 1000 -s /bin/bash ctfplayer

WORKDIR /app

COPY --chown=ctfplayer:ctfplayer app.py .

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

USER ctfplayer

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
