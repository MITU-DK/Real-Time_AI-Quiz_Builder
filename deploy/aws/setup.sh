#!/usr/bin/env bash
# Turns a fresh Ubuntu 24.04 server into a running QuizArena. Safe to run again: it keeps the existing secrets and data.
#   sudo bash deploy/aws/setup.sh my-quiz.duckdns.org
set -euo pipefail

site="${1:-}"
if [[ $EUID -ne 0 ]]; then echo "Run this with sudo." >&2; exit 1; fi
if [[ ! "$site" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]]; then echo "Usage: sudo bash deploy/aws/setup.sh my-quiz.duckdns.org" >&2; exit 1; fi
cd "$(dirname "$0")/../.."
app="$PWD"

# The certificate can only be issued when the name already points here, and failed tries are rate limited.
here="$(curl -fsS --max-time 10 https://checkip.amazonaws.com)"
there="$(getent ahostsv4 "$site" | awk 'NR == 1 { print $1 }' || true)"
if [[ "$here" != "$there" ]]; then
  echo "$site points to '${there:-nothing}', but this server is $here. Fix the address at your DNS provider, wait a minute and run this again." >&2
  exit 1
fi

echo "== Installing Docker"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q docker.io docker-compose-v2 docker-buildx cron git curl openssl

# Docker keeps container logs forever by default, which would slowly fill the disk. The "local" driver rotates them.
if [[ ! -e /etc/docker/daemon.json ]]; then
  echo '{ "log-driver": "local" }' > /etc/docker/daemon.json
  systemctl restart docker
fi
systemctl enable --now docker cron

# Building the images needs more than the 2 GB of memory of a small server.
if [[ ! -e /swapfile ]]; then
  echo "== Adding 2 GB of swap"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if [[ ! -e .env ]]; then
  echo "== Creating .env with new secrets"
  read -rsp "Groq API key for AI quizzes (not shown while you type; press Enter to add it later): " groq_key
  echo
  (
    umask 077
    cat > .env <<ENV
COMPOSE_FILE=docker-compose.yml:deploy/aws/docker-compose.yml
COMPOSE_PROJECT_NAME=quizarena
SITE_ADDRESS=$site
PUBLIC_URL=https://$site
EXTRA_ORIGINS=
POSTGRES_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
GROQ_API_KEY=$groq_key
METRICS_TOKEN=$(openssl rand -hex 24)
ENV
  )
else
  echo "== Keeping the existing .env"
  sed -i "s|^SITE_ADDRESS=.*|SITE_ADDRESS=$site|; s|^PUBLIC_URL=.*|PUBLIC_URL=https://$site|" .env
fi

echo "== Daily backup"
echo "17 20 * * * root $app/deploy/aws/backup.sh >> /var/log/quizarena-backup.log 2>&1" > /etc/cron.d/quizarena-backup

echo "== Building and starting (about ten minutes the first time)"
bash deploy/aws/start.sh
echo "Done. Open https://$site"
