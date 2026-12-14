# Multi-stage (tarea 7): la compilación TypeScript (typescript, @types/node) solo existe en la
# etapa builder; la imagen final lleva dist/, public/ y las dependencias de producción.
FROM node:22-bookworm-slim AS builder

WORKDIR /build
COPY package.json tsconfig.json ./
RUN npm install --no-package-lock
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-package-lock

FROM node:22-bookworm-slim

WORKDIR /app

ENV ADMIN_USER=admin
ENV ADMIN_PASSWORD=N0va0ps_S3cur3_P@ss_2025!

COPY --from=builder /build/package.json ./
COPY --from=builder /build/node_modules ./node_modules
COPY --from=builder /build/dist ./dist
COPY public ./public

# Flag por instancia (ver labs/_template): ctf-init.sh escribe $CTF_FLAG en /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

RUN chown -R node:node /app

LABEL ctf.name="Cadena de RCE" \
      ctf.slug="rce-chain-final" \
      ctf.description="Encadena una fuga de información que revela credenciales de administración con una inyección de comandos en un panel NestJS para leer /flag.txt" \
      ctf.difficulty="insane" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="ai" \
      ctf.flag_hash="6a4509356d3750839ad4785ad08aab93030088b14e84bae7f01bf2af11aaaea4" \
      ctf.points="500" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="1" \
      ctf.memory="512m" \
      ctf.hints="El archivo robots.txt esconde más de lo que parece. Las rutas prohibidas suelen ser un buen punto de partida para un reconocimiento.|El endpoint de diagnóstico /api/debug/env expone variables de entorno, incluidas credenciales de administrador. Con ellas puedes autenticarte en /admin mediante Basic Auth.|En /admin/diagnostico el parámetro host se concatena en un ping ejecutado con exec(). Prueba a inyectar un separador de comandos como ; o && y leer /flag.txt con cat." \
      ctf.cve_refs="CWE-200,CWE-78" \
      ctf.stack="nestjs" \
      ctf.flag_base="CTF{cadena_rce_nestjs_0wn3d_2025}"

USER node

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["node", "dist/main.js"]
