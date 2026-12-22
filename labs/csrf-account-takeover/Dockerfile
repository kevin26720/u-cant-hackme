FROM node:22-bookworm-slim

# Instalar libcap2-bin para setcap (permitir que node escuche en puerto 80 como no-root)
RUN apt-get update && apt-get install -y libcap2-bin && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copiar dependencias primero para cachear capa npm
COPY package.json ./
RUN npm install --only=production

# Copiar código de la aplicación
COPY server.js .

# Flag por instancia (ver labs/_template): ctf-init.sh escribe $CTF_FLAG en /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

# Otorgar capacidad para enlazar puerto 80 al binario de node
RUN setcap 'cap_net_bind_service=+ep' /usr/local/bin/node

# Cambiar a usuario no-root (node)
USER node

EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["node", "server.js"]

# Metadatos del reto
LABEL ctf.name="CSRF: cambio de estado sin token"
LABEL ctf.slug="csrf-account-takeover"
LABEL ctf.description="Panel de cuenta vulnerable a CSRF: el cambio de email se acepta sin token anti-CSRF ni verificación de origen. El estudiante debe forjar una petición que cambie el email a un valor crítico para obtener la flag."
LABEL ctf.difficulty="medium"
LABEL ctf.category="web"
LABEL ctf.challenge_type="ctf"
LABEL ctf.generated_by="ai"
LABEL ctf.flag_hash="8f5d3c8ffeb5191694bcc4869a53833726925b1f7dd2239f6e9b0b2c602da472"
LABEL ctf.flag_base="CTF{csrf_account_takeover_flag_2024}"
LABEL ctf.points="250"
LABEL ctf.ports="80"
LABEL ctf.time_limit="30"
LABEL ctf.cpu="0.5"
LABEL ctf.memory="256m"
LABEL ctf.hints="La aplicación cambia el email sin validar el origen de la petición. ¿Puedes forjar una petición desde otro sitio?|El endpoint /change-email acepta tanto GET como POST. Prueba a crear un formulario HTML que envíe por GET.|Crea en tu máquina una página HTML con un formulario oculto: action='http://<IP>/change-email', method='GET' y un campo oculto email con el valor flag@ctf.local. Un script lo envía solo al cargar la página (form.submit()). Ábrela en el mismo navegador donde tienes abierta la sesión de la víctima: la petición sale de otra página, pero lleva la cookie de la víctima."
LABEL ctf.cve_refs="CWE-352"
LABEL ctf.stack="express"
