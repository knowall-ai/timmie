#!/usr/bin/env bash
# Bump the web app's version, then make the release commit and tag.
# npm version only commits and tags when package.json is at the git root, and ours is in web/,
# so it bumps the number and this script does the commit and the tag.
# Usage (from web/): bun run release patch|minor|major
set -euo pipefail

bump=${1:?Usage: bun run release patch|minor|major}
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "Commit or stash your changes before releasing." >&2
  exit 1
fi

case "$bump" in
  patch|minor|major) ;;
  *) echo "Expected patch, minor or major" >&2; exit 1 ;;
esac

start=$(git rev-parse HEAD)
release_commit=
rollback() {
  # Only roll back our own commit, never move a branch another process updated.
  if [[ -n "$release_commit" ]]; then
    git update-ref HEAD "$start" "$release_commit" || return 1
  fi
  git restore --source="$start" --staged --worktree -- package.json
}
trap rollback ERR
tag=$(npm version "$bump" --no-git-tag-version --ignore-scripts)
if git show-ref --verify --quiet "refs/tags/$tag"; then
  echo "Tag $tag already exists" >&2
  rollback
  exit 1
fi
git add package.json
git commit -m "chore: release $tag"
release_commit=$(git rev-parse HEAD)
git tag -a "$tag" -m "chore: release $tag" "$release_commit"
trap - ERR
echo "Tagged $tag. Push with: git push && git push --tags"
