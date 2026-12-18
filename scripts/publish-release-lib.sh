#!/usr/bin/env bash
# Publish the readable UI Library source to the `library-release` branch.
#
# Greasy Fork's Library Source Syncing should point at:
#   https://raw.githubusercontent.com/moekyo/S1Plus-Manual/library-release/S1Plus-UI.lib.js
# The publish action appends one linear commit to `library-release` whose tree
# contains only S1Plus-UI.lib.js, then waits for Greasy Fork to publish that
# version and pins the returned immutable code_url as the main script @require.
#
# Usage:
#   scripts/publish-release-lib.sh [--version X.Y.Z] [--library-id 611607]
#                                  [--message "release-lib: vX.Y.Z"] [--dry-run]
#                                  [--no-wait] [--resolve-only]
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

VERSION=""
LIBRARY_ID=""
MESSAGE=""
DRY_RUN="0"
WAIT="1"
RESOLVE_ONLY="0"
while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:-}"; shift 2 ;;
    --library-id) LIBRARY_ID="${2:-}"; shift 2 ;;
    --message) MESSAGE="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN="1"; shift ;;
    --no-wait) WAIT="0"; shift ;;
    --resolve-only) RESOLVE_ONLY="1"; WAIT="1"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

LIB_SOURCE="S1Plus-UI.lib.js"
LIB_HEADER="src/ui-lib/header.txt"
MAIN_HEADER="src/main/header.txt"
BRANCH="${S1P_LIB_RELEASE_BRANCH:-library-release}"

if [ ! -f "$LIB_SOURCE" ]; then
  echo "missing $LIB_SOURCE; run npm run build first" >&2
  exit 1
fi
SOURCE_VERSION="$(sed -E -n 's|^// @version[[:space:]]+([0-9][0-9.]*)$|\1|p' "$LIB_SOURCE" | head -1)"
HEADER_VERSION="$(sed -E -n 's|^// @version[[:space:]]+([0-9][0-9.]*)$|\1|p' "$LIB_HEADER" | head -1)"
if [ -z "$SOURCE_VERSION" ] || [ "$HEADER_VERSION" != "$SOURCE_VERSION" ]; then
  echo "S1Plus-UI.lib.js @version ($SOURCE_VERSION) does not match $LIB_HEADER ($HEADER_VERSION); rebuild first" >&2
  exit 1
fi
if [ -z "$VERSION" ]; then
  VERSION="$SOURCE_VERSION"
fi
if [ "$VERSION" != "$SOURCE_VERSION" ]; then
  echo "--version $VERSION does not match S1Plus-UI.lib.js @version $SOURCE_VERSION" >&2
  exit 1
fi
if [ -z "$LIBRARY_ID" ]; then
  LIBRARY_ID="$(sed -E -n 's|^// @require[[:space:]]+https://update\.greasyfork\.org/scripts/([0-9]+)/.*|\1|p' "$MAIN_HEADER" | head -1)"
fi
if [ -z "$LIBRARY_ID" ]; then
  echo "unable to infer Greasy Fork Library ID from $MAIN_HEADER; pass --library-id" >&2
  exit 1
fi
if [ -z "$MESSAGE" ]; then
  MESSAGE="release-lib: v$VERSION"
fi

node scripts/build-src.mjs --check
node scripts/check-release-artifact.js --check-libs-only
node tests/test-release-artifact-size.js

resolve_and_pin_require() {
  local api_url="https://greasyfork.org/scripts/${LIBRARY_ID}.json"
  local deadline=$((SECONDS + 180))
  local payload=""
  local published_version=""
  local code_url=""
  while true; do
    payload="$(curl -fsSL --max-time 20 "$api_url" 2>/dev/null || true)"
    if [ -n "$payload" ]; then
      published_version="$(printf '%s' "$payload" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).version||""))}catch(e){}})')"
      code_url="$(printf '%s' "$payload" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).code_url||""))}catch(e){}})')"
      if [ "$published_version" = "$VERSION" ] && [ -n "$code_url" ]; then
        break
      fi
    fi
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "timed out waiting for Greasy Fork Library $LIBRARY_ID to publish v$VERSION" >&2
      echo "last version: ${published_version:-<unknown>}; URL: ${code_url:-<unknown>}" >&2
      exit 1
    fi
    sleep 2
  done

  case "$code_url" in
    https://update.greasyfork.org/scripts/${LIBRARY_ID}/*/*.js) ;;
    *)
      echo "unexpected Greasy Fork code_url: $code_url" >&2
      exit 1
      ;;
  esac
  node - "$code_url" "$MAIN_HEADER" <<'NODE'
const fs = require("fs");
const [codeUrl, headerPath] = process.argv.slice(2);
const source = fs.readFileSync(headerPath, "utf8");
const lines = source.split(/\r?\n/);
let replaced = 0;
const nextLines = lines.map((line) => {
  if (!/^\/\/ @require\s+\S+/.test(line)) {
    return line;
  }
  replaced += 1;
  return `// @require      ${codeUrl}`;
});
if (replaced === 0) {
  throw new Error(`no @require line found in ${headerPath}`);
}
fs.writeFileSync(headerPath, nextLines.join("\n"));
console.log(`[release-lib] pinned ${headerPath} @require -> ${codeUrl}`);
NODE
  node scripts/build-src.mjs
  echo "library v$VERSION published; main @require pinned to $code_url"
}

if [ "$RESOLVE_ONLY" = "1" ]; then
  resolve_and_pin_require
  exit 0
fi

PARENT=""
if git fetch --quiet origin "refs/heads/$BRANCH" 2>/dev/null; then
  PARENT="$(git rev-parse FETCH_HEAD)"
fi

BLOB="$(git hash-object -w "$LIB_SOURCE")"
INDEX_FILE="$(git rev-parse --git-dir)/s1p-lib-index.$$"
trap 'rm -f "$INDEX_FILE"' EXIT
GIT_INDEX_FILE="$INDEX_FILE" git read-tree --empty
GIT_INDEX_FILE="$INDEX_FILE" git update-index --add --cacheinfo "100644,$BLOB,S1Plus-UI.lib.js"
TREE="$(GIT_INDEX_FILE="$INDEX_FILE" git write-tree)"
if [ -n "$PARENT" ]; then
  PARENT_TREE="$(git rev-parse "$PARENT^{tree}")"
  if [ "$TREE" = "$PARENT_TREE" ]; then
    echo "library source is identical to the current $BRANCH tip; refusing to create an empty commit." >&2
    if [ "$WAIT" = "1" ]; then
      echo "waiting for Greasy Fork Library $LIBRARY_ID v$VERSION and pinning @require..." >&2
    else
      exit 1
    fi
  fi
  COMMIT="$(git commit-tree "$TREE" -p "$PARENT" -m "$MESSAGE")"
else
  COMMIT="$(git commit-tree "$TREE" -m "$MESSAGE")"
fi

if [ "$TREE" != "${PARENT_TREE:-}" ]; then
  echo "library release commit: $COMMIT (v$VERSION, $(wc -c < "$LIB_SOURCE" | tr -d ' ') bytes readable source)"
  echo "parent: ${PARENT:-<root commit; first publish>}"
else
  echo "reusing existing library release content for v$VERSION"
fi

if [ "$DRY_RUN" = "1" ]; then
  echo "dry run; not pushing. Would run: git branch -f $BRANCH $COMMIT && git push origin $COMMIT:refs/heads/$BRANCH"
  exit 0
fi

if [ "$TREE" != "${PARENT_TREE:-}" ]; then
  git branch -f "$BRANCH" "$COMMIT"
  git push origin "$COMMIT:refs/heads/$BRANCH"
  echo "pushed $BRANCH; Greasy Fork Library sync should now publish v$VERSION"
fi

if [ "$WAIT" = "1" ]; then
  resolve_and_pin_require
else
  echo "not waiting for Greasy Fork; re-run with --resolve-only after the Library publishes v$VERSION"
fi
