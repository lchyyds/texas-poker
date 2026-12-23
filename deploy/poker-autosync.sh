#!/usr/bin/env bash
# Zero-cost GitHub auto-sync for Texas Poker Trainer (runs every 30 min via cron).
# Pulls prebuilt static bundle from GitHub `deploy` branch (no npm install / build on 2G ECS).
set -euo pipefail

REPO_URL="https://github.com/lchyyds/texas-poker.git"
BRANCH="deploy"
REPO_DIR="/opt/texas-poker-repo"
APP_DIR="/opt/texas-poker"
STATE_FILE="/var/lib/poker-autosync.sha"
LOG_FILE="/var/log/poker-autosync.log"
LOCK_FILE="/run/poker-autosync.lock"

mkdir -p "$APP_DIR"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

log() {
  echo "$(date -Is) $*" >> "$LOG_FILE"
}

# Respect shared 15 GB monthly traffic circuit breaker
if [ -f /etc/nginx/scmj_quota_lock ]; then
  exit 0
fi

# Cheap remote HEAD check first (skips fetch when unchanged)
REMOTE_SHA="$(git ls-remote "$REPO_URL" "refs/heads/${BRANCH}" 2>/dev/null | awk '{print $1}' || true)"
if [ -z "$REMOTE_SHA" ]; then
  log "warn: ls-remote failed, skipping this cycle"
  exit 0
fi

LOCAL_SHA=""
[ -f "$STATE_FILE" ] && LOCAL_SHA="$(cat "$STATE_FILE" 2>/dev/null || true)"

if [ "$REMOTE_SHA" = "$LOCAL_SHA" ] && [ -f "$APP_DIR/dist/index.html" ]; then
  exit 0
fi

if [ ! -d "$REPO_DIR/.git" ]; then
  rm -rf "$REPO_DIR"
  if ! git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$REPO_DIR" >/dev/null 2>&1; then
    log "error: initial git clone failed"
    exit 1
  fi
else
  if ! git -C "$REPO_DIR" fetch --depth 1 origin "$BRANCH" >/dev/null 2>&1; then
    log "warn: git fetch failed, skipping"
    exit 0
  fi
  git -C "$REPO_DIR" reset --hard FETCH_HEAD >/dev/null 2>&1
fi

NEW_SHA="$(git -C "$REPO_DIR" rev-parse HEAD)"

# Sanity check before swapping
if [ ! -s "$REPO_DIR/index.html" ]; then
  log "error: missing index.html in commit $NEW_SHA, aborting sync"
  exit 1
fi

# Atomic swap of dist/ (never touches mahjong or nginx)
rm -rf "$APP_DIR/dist.new" "$APP_DIR/dist.old"
mkdir -p "$APP_DIR/dist.new"
cp -r "$REPO_DIR"/. "$APP_DIR/dist.new/"
rm -rf "$APP_DIR/dist.new/.git"
chmod -R a+rX "$APP_DIR/dist.new"
[ -d "$APP_DIR/dist" ] && mv "$APP_DIR/dist" "$APP_DIR/dist.old"
mv "$APP_DIR/dist.new" "$APP_DIR/dist"
rm -rf "$APP_DIR/dist.old"

echo "$NEW_SHA" > "$STATE_FILE"
log "synced $NEW_SHA (static ok)"
