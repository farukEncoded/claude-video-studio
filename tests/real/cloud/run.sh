#!/usr/bin/env bash
# A stand-in for a session of Claude Code in the cloud, to try the skill there as often as needed: a bare Ubuntu, as root,
# whose only way out is a proxy that lets through what such a session reaches without any setting (addresses.txt).
# It is made after https://code.claude.com/docs/en/cloud-environments; it is not such a session. Needs Docker.
#   bash tests/real/cloud/run.sh <owner/repo> <commit, tag or branch on GitHub> [Node.js version] [folder for the results]
# SETUP_SCRIPT=yes: the line for the environment's setup script runs first, as it would before a session starts.
set -euo pipefail
repo="$1"; ref="$2"; node="${3:-22.12.0}"; out="${4:-$(mktemp -d)}"
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../../.." && pwd)"; mkdir -p "$out"

docker build -q -t studio-cloud --build-arg "NODE=$node" - <<'FILE'
FROM ubuntu:24.04
ARG NODE
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl git python3 python3-venv unzip wget xz-utils >/dev/null
RUN curl -fsSL "https://nodejs.org/dist/v$NODE/node-v$NODE-linux-x64.tar.xz" | tar -xJ --strip-components=1 -C /usr/local
RUN curl -fsSL https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb -o /tmp/chrome.deb && apt-get install -y -qq --no-install-recommends /tmp/chrome.deb >/dev/null && rm /tmp/chrome.deb
ENV CHROME_PATH=/usr/bin/google-chrome CLAUDE_CODE_REMOTE=true
FILE

clean() { docker rm -f studio-proxy studio-session >/dev/null 2>&1 || true; docker network rm studio-inside studio-outside >/dev/null 2>&1 || true; }
clean; trap clean EXIT
docker network create studio-outside >/dev/null
docker network create --internal studio-inside >/dev/null          # no way to the internet from here
docker run -d --name studio-proxy --network studio-outside -v "$here:/proxy:ro" node:24-slim node /proxy/proxy.mjs /proxy/addresses.txt 3128 >/dev/null
docker network connect studio-inside studio-proxy
for _ in $(seq 30); do docker logs studio-proxy 2>&1 | grep -q ready && break; sleep 1; done

p=http://studio-proxy:3128; n=localhost,127.0.0.1; code=0
docker run --name studio-session --network studio-inside --shm-size=1g -v "$root:/repo:ro" -v "$out:/results" \
  -e "HTTPS_PROXY=$p" -e "https_proxy=$p" -e "HTTP_PROXY=$p" -e "http_proxy=$p" -e "NO_PROXY=$n" -e "no_proxy=$n" -e "REPO=$repo" -e "REF=$ref" -e "SETUP_SCRIPT=${SETUP_SCRIPT:-}" \
  studio-cloud bash /repo/tests/real/cloud/session.sh || code=$?
echo; echo "== what the proxy saw"; docker logs studio-proxy 2>&1 | grep -v ready | sort
exit "$code"
