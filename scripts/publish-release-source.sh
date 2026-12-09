#!/usr/bin/env bash
# Publish the readable release source to the `release` branch.
#
# Greasy Fork's sync_identifier points at:
#   https://raw.githubusercontent.com/moekyo/S1Plus-Manual/release/S1Plus.js
# The publish action appends one linear commit to `release` whose tree
# contains only the built readable release source at S1Plus.js.
#
# The commit MUST have the previous `release` tip as its parent. Greasy Fork
# computes "commits in this push" from before..after; an orphan commit (or a
# force-push that rewrites history) yields `{"message":"No commits found in
# this push."}` and nothing is published.
#
# Usage:
#   scripts/publish-release-source.sh [--version X.Y.Z] [--message "release: vX.Y.Z"] [--dry-run]
#
# Preconditions:
#   - working tree clean
#   - dist/S1Plus.release.js already built from the current S1Plus.js
#     (node scripts/build-release-source.js && node scripts/check-release-artifact.js --source dist/S1Plus.release.js)
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

VERSION=""
MESSAGE=""
DRY_RUN="0"
while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:-}"; shift 2 ;;
    --message) MESSAGE="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN="1"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

RELEASE_SOURCE="dist/S1Plus.release.js"
if [ ! -f "$RELEASE_SOURCE" ]; then
  echo "missing $RELEASE_SOURCE; run node scripts/build-release-source.js first" >&2
  exit 1
fi
if grep -q '<LIB_ID>' "$RELEASE_SOURCE"; then
  echo "release source still contains <LIB_ID>; fill the real Greasy Fork Library ID first" >&2
  exit 1
fi
node scripts/check-release-artifact.js --source "$RELEASE_SOURCE" || exit 1
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "working tree is not clean; commit or stash changes before publishing" >&2
  exit 1
fi

SOURCE_VERSION="$(sed -E -n 's|^// @version[[:space:]]+([0-9][0-9.]*)$|\1|p' S1Plus.js | head -1)"
RELEASE_VERSION="$(sed -E -n 's|^// @version[[:space:]]+([0-9][0-9.]*)$|\1|p' "$RELEASE_SOURCE" | head -1)"
if [ -z "$SOURCE_VERSION" ] || [ "$SOURCE_VERSION" != "$RELEASE_VERSION" ]; then
  echo "release source @version ($RELEASE_VERSION) does not match source ($SOURCE_VERSION); rebuild first" >&2
  exit 1
fi
if [ -z "$VERSION" ]; then
  VERSION="$SOURCE_VERSION"
fi
if [ "$VERSION" != "$SOURCE_VERSION" ]; then
  echo "--version $VERSION does not match source @version $SOURCE_VERSION" >&2
  exit 1
fi
if [ -z "$MESSAGE" ]; then
  MESSAGE="release: v$VERSION"
fi

PARENT=""
if git fetch --quiet origin refs/heads/release 2>/dev/null; then
  PARENT="$(git rev-parse FETCH_HEAD)"
fi

BLOB="$(git hash-object -w "$RELEASE_SOURCE")"
INDEX_FILE="$(mktemp)"
trap 'rm -f "$INDEX_FILE"' EXIT
GIT_INDEX_FILE="$INDEX_FILE" git read-tree --empty
GIT_INDEX_FILE="$INDEX_FILE" git update-index --add --cacheinfo "100644,$BLOB,S1Plus.js"
TREE="$(GIT_INDEX_FILE="$INDEX_FILE" git write-tree)"
if [ -n "$PARENT" ]; then
  PARENT_TREE="$(git rev-parse "$PARENT^{tree}")"
  if [ "$TREE" = "$PARENT_TREE" ]; then
    echo "release source content is identical to the current release tip; refusing to create an empty commit." >&2
    echo "Greasy Fork reports 'No commits found in this push' for commits with no changed files." >&2
    exit 1
  fi
  COMMIT="$(git commit-tree "$TREE" -p "$PARENT" -m "$MESSAGE")"
else
  COMMIT="$(git commit-tree "$TREE" -m "$MESSAGE")"
fi

echo "release commit: $COMMIT (v$VERSION, $(wc -c < "$RELEASE_SOURCE" | tr -d ' ') bytes readable source)"
echo "parent: ${PARENT:-<root commit; first publish>}"

if [ "$DRY_RUN" = "1" ]; then
  echo "dry run; not pushing. Would run: git branch -f release $COMMIT && git push origin $COMMIT:refs/heads/release"
  exit 0
fi

git branch -f release "$COMMIT"
git push origin "$COMMIT:refs/heads/release"
echo "pushed release; Greasy Fork webhook should now publish v$VERSION"
