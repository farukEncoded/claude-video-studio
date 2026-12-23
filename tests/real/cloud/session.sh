#!/usr/bin/env bash
# Runs inside the stand-in (see run.sh): the skill comes into the repository of the session, then a video that talks is made.
set -euo pipefail
echo "node $(node --version), $(google-chrome --version)"; bad=0

if [ "$SETUP_SCRIPT" = yes ]; then
  echo; echo "== the setup script of the environment"; s=$SECONDS
  curl -fsSL "https://raw.githubusercontent.com/$REPO/$REF/install.sh" | bash -s -- --ref "$REF" || true
  echo "the setup script took $((SECONDS - s)) seconds"; s=$SECONDS
  if node /root/.claude/skills/video-studio/scripts/studio.mjs doctor --json | grep -q '"ok": true'; then echo "ok   the tools are ready before the session starts"; else echo "FAIL the tools are not ready"; bad=1; fi
fi
mkdir /work; cd /work; git init -q .

echo; echo "== the skill"
curl -fsSL "https://raw.githubusercontent.com/$REPO/$REF/install.sh" | bash -s -- --ref "$REF" --skill-only --no-claude --target .claude/skills
skill="$PWD/.claude/skills/video-studio"; cli="$skill/scripts/studio.mjs"
diff <(cd "$skill" && find . -type f | sed 's#^\./##' | LC_ALL=C sort) <(LC_ALL=C sort "$skill/files.txt") && echo "ok   every file is there"

echo; echo "== the tools"; s=$SECONDS
bash "$skill/scripts/bootstrap.sh"
echo "the tools took $((SECONDS - s)) seconds"
echo "$(node --version) starts it, $(node "$cli" version --json | sed -n 's/.*"node": "\(.*\)".*/v\1/p') does the work"

says() {      # says <words> <command>: the answer must hold these words
  local want="$1" said; shift; said="$(node "$cli" "$@" 2>&1 || true)"
  if grep -Fq -- "$want" <<<"$said"; then echo "ok   $*: $want"; else echo "FAIL $*: no \"$want\" in:"; tail -n 8 <<<"$said"; bad=1; fi
}
echo; echo "== what it says here"
VIDEO_STUDIO_HOME=/tmp/another says 'taken away afterwards' start
says 'the network settings here do not allow incompetech.com' music get inc-USUAN1900060 --out /tmp/music
says 'Allowed domains' photos search bakery
says 'huggingface.co' setup --only captions --yes
says '"changed": true' update --fresh --yes --json

echo; echo "== the free voice"
node "$cli" setup --only voice --yes

echo; echo "== a video"
node /repo/tests/real/first-video.mjs "$skill" "$PWD/try" --speak || bad=1
cp -r try/report/. /results/ 2>/dev/null || true; chmod -R a+rX /results
node "$cli" new "Cloud Bakery" --json | tee /tmp/new.json | head -c 300; echo
if grep -q '"dir": "/work/videos/' /tmp/new.json; then echo "ok   new projects go into the repository"; else echo "FAIL a new project went somewhere else"; bad=1; fi
git add -A videos; if git status --short | grep -q '\.history\|node_modules'; then echo "FAIL working files would be committed"; git status --short | head; bad=1; else echo "ok   only the project would be committed"; fi

echo; echo "== when the small browser cannot be downloaded, the installed Chrome renders"
alone() { env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy node "$cli" "$@"; }      # no proxy, no way out
rm -rf /root/.cache/hyperframes/chrome; before="$(date +%s)"
if alone doctor --fresh --json | grep -q '"ok": true'; then echo "FAIL the check does not notice that the browser is gone"; bad=1; fi
alone setup --only chrome --yes | tail -n 4
if alone render try/corner-bakery --json >/tmp/render.json && [ "$(stat -c %Y try/corner-bakery/renders/*.mp4 | sort -n | tail -1)" -ge "$before" ]; then echo "ok   a video with $(google-chrome --version)"; else echo "FAIL no video"; tail -n 8 /tmp/render.json; bad=1; fi
exit "$bad"
