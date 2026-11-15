FROM node:20.18-bookworm-slim

# Flag por instancia (ver labs/_template): ctf-init.sh escribe $CTF_FLAG en /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --ignore-scripts

COPY server.js ./

RUN apt-get update && apt-get install -y --no-install-recommends libcap2-bin && \
    rm -rf /var/lib/apt/lists/* && \
    setcap 'cap_net_bind_service=+ep' "$(readlink -f "$(which node)")"

USER node

EXPOSE 80

LABEL ctf.name="Deserialización Insegura" \
      ctf.slug="insecure-deserialization" \
      ctf.description="Servicio Express que restaura perfiles serializados con node-serialize, vulnerable a RCE por deserialización insegura (CWE-502 / CVE-2017-5941)." \
      ctf.difficulty="hard" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="ai" \
      ctf.flag_hash="2d142a9a6fcba96ceef091747b744d63d7f0889a7084034759d63242b05b7825" \
      ctf.points="350" \
      ctf.ports="80" \
      ctf.time_limit="15" \
      ctf.cpu="0.5" \
      ctf.memory="256m" \
      ctf.hints="El servicio restaura perfiles serializados con node-serialize; investiga qué función peligrosa evalúa al deserializar|node-serialize usa eval para reconstruir funciones marcadas con _$$ND_FUNC$$_; crea una IIFE|Envía una propiedad con _$$ND_FUNC$$_function(){ return require('child_process').execSync('cat /flag.txt').toString(); }()" \
      ctf.cve_refs="CWE-502|CVE-2017-5941" \
      ctf.stack="express" \
      ctf.flag_base="CTF{nunca_deserialices_datos_no_confiables}"

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["node", "server.js"]
