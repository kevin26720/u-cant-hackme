FROM python:3.11-slim-bookworm

LABEL ctf.name="Web: Insecure Direct Object Reference (IDOR)" \
      ctf.slug="idor-user-vault" \
      ctf.description="Aplicacion de notas privadas 'SecureVault' donde el endpoint /api/notes?user_id= no verifica que el usuario autenticado sea dueno del user_id consultado (CWE-639, OWASP A01:2021 Broken Access Control). El participante debe explotar esta falta de autorizacion horizontal para acceder a las notas clasificadas del administrador (user_id=1) y obtener la bandera." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="manual" \
      ctf.flag_hash="f32dcee4a543a191e0f5a4842eb9c56242bb7471da3b00d8e6ffdf26151c7672" \
      ctf.points="150" \
      ctf.ports="80" \
      ctf.time_limit="45" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.hints="Entra con la cuenta de invitado que muestra la página de login y mira cómo se cargan tus notas.|La API /api/notes recibe el número de usuario en el parámetro user_id. ¿Comprueba que ese usuario eres tú?|Con tu sesión de invitado, pide /api/notes?user_id=1: el usuario 1 es el administrador." \
      ctf.cve_refs="CWE-639,CWE-284" \
      ctf.flag_base="CTF{1d0r_br0k3n_4cc3ss_c0ntr0l_2026}"

RUN useradd -m -u 1000 -s /bin/bash ctfplayer

WORKDIR /app

COPY --chown=ctfplayer:ctfplayer app.py .

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag (444)
# and removes it from the environment, so app.py reads it from /flag.txt.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

USER ctfplayer

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
