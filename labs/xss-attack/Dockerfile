FROM python:3.11-slim-bookworm

LABEL ctf.name="XSS: GuestBook Exploit" \
      ctf.slug="xss-attack" \
      ctf.description="Un libro de visitas guarda los mensajes y los muestra sin escapar el HTML. Un bot administrador abre la página cada vez que llega un mensaje nuevo, con una cookie de sesión que contiene la flag. Inyecta un XSS almacenado que lea esa cookie y la publique como mensaje nuevo: el laboratorio no tiene salida a internet." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.flag_hash="abceb55429968952eb3da3c6f98b52ddcadefe3efb5265854ea2c665ae504b13" \
      ctf.points="200" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="384m" \
      ctf.flag_base="CTF{st0r3d_xss_c00ki3_th3ft}" \
      ctf.hints="Deja un mensaje con algo de HTML, como <b>hola</b>. ¿Se muestra en negrita en el libro de visitas?|Los mensajes se guardan y se muestran sin escapar: un <script> que dejes se ejecuta en el navegador de cada visitante, también en el del bot administrador, que abre la página cuando llega un mensaje nuevo.|La cookie del administrador no es HttpOnly, así que document.cookie la lee. El laboratorio no tiene salida a internet: haz que tu script la publique como mensaje nuevo, con un fetch POST a /post con el campo message, y recarga la página unos segundos después."

# chromium: el navegador sin ventana del bot administrador (paquete de Debian; una instancia por
# contenedor, así que cada jugador tiene su propio bot y su propia flag). tini recoge los procesos
# que deja Chromium al cerrarse.
RUN apt-get update \
      && apt-get install -y --no-install-recommends chromium tini curl iproute2 net-tools procps \
      && rm -rf /var/lib/apt/lists/* \
      && useradd --create-home --shell /usr/sbin/nologin ctfplayer

WORKDIR /app
COPY app.py .

# Flag por instancia (ver labs/_template): ctf-init.sh, como PID 1, escribe $CTF_FLAG en /run/ctf/flag
# (solo legible por ctfplayer), quita CTF_FLAG del entorno y ejecuta tini, que arranca la aplicación.
# Así ni la aplicación ni el navegador del bot heredan CTF_FLAG.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh
ENV CTF_FLAG_MODE=400

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["/usr/bin/tini", "--", "python", "app.py"]
