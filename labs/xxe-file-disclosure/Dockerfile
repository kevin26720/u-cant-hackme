FROM python:3.11.9-slim-bookworm

LABEL ctf.name="XXE: lectura de archivos" \
      ctf.slug="xxe-file-disclosure" \
      ctf.description="API de importación XML vulnerable a XXE (CWE-611). Un parser de lxml mal configurado resuelve entidades externas y permite leer /flag.txt del sistema de archivos del contenedor." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="ai" \
      ctf.flag_hash="aefec93c3f7ac47c57b7064506bdac7d27ed34802cdb97c62da9e0c7e9b1a95e" \
      ctf.points="300" \
      ctf.ports="80" \
      ctf.time_limit="15" \
      ctf.cpu="0.5" \
      ctf.memory="256m" \
      ctf.hints="El servicio procesa XML recibido; analiza si permite DTD y entidades externas.|Prueba una entidad SYSTEM apuntando a file:///flag.txt dentro de un DOCTYPE y referencia su valor.|Envía por POST a /import un XML con <!DOCTYPE foo [<!ENTITY xxe SYSTEM 'file:///flag.txt'>]> y usa &xxe; en un elemento." \
      ctf.cve_refs="CWE-611" \
      ctf.stack="python" \
      ctf.flag_base="CTF{xx3_l3ctur4_d3_archiv0s_611}"

# Flag por instancia (ver labs/_template): ctf-init.sh escribe $CTF_FLAG en /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

RUN pip install --no-cache-dir lxml==5.2.1

RUN useradd -m ctfplayer

WORKDIR /app
COPY --chown=ctfplayer:ctfplayer app.py /app/app.py

USER ctfplayer
EXPOSE 80

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
