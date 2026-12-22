# Multi-stage (tarea 7): la compilación TypeScript solo existe en la etapa builder; la imagen
# final lleva dist/ y las dependencias de producción (antes `COPY . .` metía también el código
# fuente y este Dockerfile en la imagen).
FROM node:22-bookworm-slim AS builder

WORKDIR /build
COPY package.json tsconfig.json ./
RUN npm install
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim

LABEL ctf.name="SSRF: sondeo interno" \
      ctf.slug="ssrf-internal-probe" \
      ctf.description="Herramienta de comprobación de estado web vulnerable a SSRF. El servidor solicita URLs sin validar, permitiendo acceder a un servicio interno que expone la flag." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="ai" \
      ctf.flag_hash="229936294e92d17cac596e7c14cda16a123b5b50fe8153c8686a22906ada47ce" \
      ctf.points="250" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="512m" \
      ctf.hints="La petición la realiza el servidor, no tu navegador. Piensa en qué direcciones IP puede alcanzar el servidor directamente.|Prueba a usar http://127.0.0.1:3001/ como URL. El puerto 3001 no está expuesto al exterior, pero el servidor puede acceder a él internamente.|El servicio interno simulado responde con el contenido de /flag.txt cuando se le hace una petición GET a la raíz." \
      ctf.cve_refs="CWE-918" \
      ctf.stack="nestjs" \
      ctf.flag_base="CTF{ssrf_al_servicio_interno_3001}"

WORKDIR /app

COPY --from=builder /build/package.json ./
COPY --from=builder /build/node_modules ./node_modules
COPY --from=builder /build/dist ./dist

# Flag leída por el servicio interno (127.0.0.1:3001); solo se alcanza explotando el SSRF.
# Flag por instancia (ver labs/_template): ctf-init.sh escribe $CTF_FLAG en /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

USER node

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["node", "dist/main.js"]
