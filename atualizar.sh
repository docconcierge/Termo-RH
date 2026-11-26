#!/bin/bash
# Atualiza o servidor de produção com a versão mais recente do GitHub.
# Uso (no servidor): bash /opt/termos-rh/atualizar.sh
set -e

cd /opt/termos-rh
git pull
docker compose up -d --build
docker logs --tail 20 termos-rh-termos-rh-1
