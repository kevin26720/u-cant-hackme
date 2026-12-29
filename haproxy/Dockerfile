# HAProxy oficial mas las correcciones de Alpine que la imagen todavia no trae (CVE-2026-124747 en busybox).
# La configuracion se monta desde haproxy.cfg (ver docker-compose.yml). Base fijada por digest.
FROM haproxy:2.8-alpine@sha256:a6cd5aabc15f43a29297bb63133558aba14f29d3c252cbac745452b7254d9b63
USER root
RUN apk upgrade --no-cache
USER haproxy
