#!/usr/bin/env bash
# Video Studio installer for macOS and Linux: copies the skill into ~/.claude/skills, then installs the
# video tools it needs (Node.js 22+, FFmpeg, HyperFrames and its headless Chrome).
#   curl -fsSL https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.sh | bash -s -- --full
#   bash install.sh --plan        only show what would happen
# Options: --full (local AI voice + captions)  --plan  --skill-only  --with voice,captions
#          --target <skills folder> (repeatable, for other agents)  --no-claude  --ref <branch|tag>
set -euo pipefail

main() {
  local repo="${VIDEO_STUDIO_REPO:-farukEncoded/claude-video-studio}" ref=main
  local full=0 plan=0 skill_only=0 with="" no_claude=0
  local targets=()

  while [ $# -gt 0 ]; do
    case "$1" in
      --full) full=1 ;;
      --plan|--plan-only|--dry-run) plan=1 ;;
      --skill-only) skill_only=1 ;;
      --with) shift; with="${1:-}" ;;
      --with=*) with="${1#--with=}" ;;
      --target) shift; targets+=("${1:?--target needs a folder}") ;;
      --target=*) targets+=("${1#--target=}") ;;
      --no-claude) no_claude=1 ;;
      --ref) shift; ref="${1:?--ref needs a branch or tag}" ;;
      --ref=*) ref="${1#--ref=}" ;;
      --repo) shift; repo="${1:?--repo needs owner/name}" ;;
      -h|--help) echo "Usage: install.sh [--full] [--plan] [--skill-only] [--with voice,captions] [--target DIR] [--no-claude] [--ref REF]"; return 0 ;;
      *) echo "Unknown option: $1 (try --help)" >&2; return 2 ;;
    esac
    shift
  done

  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*)
      echo "On Windows, use the PowerShell installer:" >&2
      echo "  irm https://raw.githubusercontent.com/$repo/$ref/install.ps1 | iex" >&2
      return 1 ;;
  esac

  echo "Video Studio installer ($(uname -s))"

  # 1. Find the skill: this clone, or a fresh download of the repo.
  local here="" src="" tmp=""
  if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; fi
  if [ -n "$here" ] && [ -f "$here/skills/video-studio/SKILL.md" ]; then
    src="$here/skills/video-studio"
  else
    tmp="$(mktemp -d "${TMPDIR:-/tmp}/video-studio.XXXXXX")"
    # shellcheck disable=SC2064
    trap "rm -rf '$tmp'" EXIT
    local url="https://github.com/$repo/archive/$ref.tar.gz"
    echo "> Downloading $repo ($ref)"
    if command -v curl >/dev/null 2>&1; then curl -fsSL "$url" | tar -xz -C "$tmp"
    elif command -v wget >/dev/null 2>&1; then wget -qO- "$url" | tar -xz -C "$tmp"
    else echo "Need curl or wget to download $url" >&2; return 1; fi
    local root
    root="$(find "$tmp" -mindepth 1 -maxdepth 1 -type d | head -n1)"
    src="$root/skills/video-studio"
    [ -f "$src/SKILL.md" ] || { echo "The download did not contain skills/video-studio." >&2; return 1; }
  fi

  # 2. Copy it into each skills folder (replacing an older Video Studio, never anything else).
  local dirs=()
  [ "$no_claude" = 1 ] || dirs+=("$HOME/.claude/skills")
  if [ ${#targets[@]} -gt 0 ]; then dirs+=("${targets[@]}"); fi
  [ ${#dirs[@]} -gt 0 ] || { echo "Nowhere to install: drop --no-claude or give --target <skills folder>." >&2; return 1; }

  local first="" dir dest
  echo "> Skill"
  for dir in "${dirs[@]}"; do
    case "$dir" in "~") dir="$HOME" ;; "~/"*) dir="$HOME/${dir#\~/}" ;; esac
    dest="$dir/video-studio"
    if [ -e "$dest" ] && ! grep -qE '^name: video-studio[[:space:]]*$' "$dest/SKILL.md" 2>/dev/null; then
      echo "$dest already exists and is not Video Studio. Move it away, then run this again." >&2
      return 1
    fi
    if [ "$plan" = 1 ]; then echo "  would install into $dest"; continue; fi
    mkdir -p "$dir"
    rm -rf "$dest.new"
    cp -R "$src" "$dest.new"
    rm -rf "$dest"
    mv "$dest.new" "$dest"
    chmod +x "$dest/scripts/bootstrap.sh" "$dest/scripts/studio.mjs" 2>/dev/null || true
    echo "  installed: $dest"
    [ -n "$first" ] || first="$dest"
  done
  if [ -f "$HOME/.claude/plugins/installed_plugins.json" ] && grep -q '"video-studio@' "$HOME/.claude/plugins/installed_plugins.json"; then
    echo "  note: the video-studio plugin is also installed in Claude Code. Keep one: claude plugin uninstall video-studio@video-studio"
  fi

  # 3. The video tools (only what is missing).
  if [ "$skill_only" = 1 ]; then
    echo "> Tools: skipped (--skill-only). The skill offers to install them the first time you use it."
  else
    local skill="${first:-$src}" args=()
    if [ "$full" = 1 ]; then args+=(--full); fi
    if [ "$plan" = 1 ]; then args+=(--plan); fi
    if [ -n "$with" ]; then args+=(--with "$with"); fi
    echo "> Tools"
    local status=0
    if [ -t 0 ]; then
      bash "$skill/scripts/bootstrap.sh" ${args[@]+"${args[@]}"} || status=$?
    else
      bash "$skill/scripts/bootstrap.sh" ${args[@]+"${args[@]}"} </dev/null || status=$?
    fi
    if [ "$status" -ne 0 ]; then
      echo "Tool setup stopped (exit $status). Fix the message above, then run: bash \"$skill/scripts/bootstrap.sh\"" >&2
      return "$status"
    fi
  fi

  echo
  if [ "$plan" = 1 ]; then
    echo "Nothing was changed. Run again without --plan to install."
  else
    echo "Done. In Claude Code, type /video-studio, or just say what you need, for example:"
    echo "  \"Make a 15-second reel for my bakery\"   or   \"Show me ideas for my salon\""
    echo "Not listed yet? Type /reload-skills, or start a new session."
  fi
}

main "$@"
