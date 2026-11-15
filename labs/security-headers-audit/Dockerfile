FROM node:20.18-bookworm-slim

# Flag por instancia (ver labs/_template): ctf-init.sh escribe $CTF_FLAG en /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

WORKDIR /app

COPY package.json ./
RUN npm install --only=production

COPY server.js ./

# Cambiar a usuario no root
USER node

EXPOSE 80

LABEL ctf.name="Cabeceras y cookies"
LABEL ctf.slug="security-headers-audit"
LABEL ctf.description="Panel de empresa ficticia con ausencia de cabeceras de seguridad y cookie de rol manipulable. Audita las respuestas HTTP y escala a admin."
LABEL ctf.difficulty="easy"
LABEL ctf.category="web"
LABEL ctf.challenge_type="ctf"
LABEL ctf.generated_by="ai"
LABEL ctf.flag_hash="8c111a9330382014575a32ac3003f25315d9c297d2b3fe1eccb4a3f0aab28e1b"
LABEL ctf.points="100"
LABEL ctf.ports="80"
LABEL ctf.time_limit="20"
LABEL ctf.cpu="0.5"
LABEL ctf.memory="256m"
LABEL ctf.hints="Revisa las cabeceras HTTP de la respuesta del servidor. ¿Faltan algunas de seguridad?|La cookie que se establece al iniciar sesión no tiene HttpOnly. ¿Puedes modificarla desde la consola del navegador?|Cambia el valor de la cookie 'role' de 'guest' a 'admin' y accede a /admin."
LABEL ctf.cve_refs="CWE-1004;CWE-614;CWE-693"
LABEL ctf.stack="express"
LABEL ctf.flag_base="CTF{cabeceras_y_cookies_auditadas}"

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["node", "server.js"]
