#!/usr/bin/env bash
set -eu

if [[ ! ${PR_NUMBER:-} =~ ^[1-9][0-9]*$ || ! ${BASE_SHA:-} =~ ^[a-f0-9]{40}$ || ! ${HEAD_SHA:-} =~ ^[a-f0-9]{40}$ ]]; then
  echo 'Invalid PR number, base SHA, or head SHA.' >&2
  exit 2
fi

for delay in 0 2 4 8 12; do
  if (( delay > 0 )); then sleep "$delay"; fi
  if git fetch --no-tags origin "refs/pull/$PR_NUMBER/merge" &&
      candidate=$(git rev-parse --verify 'FETCH_HEAD^{commit}') &&
      parents=$(git show -s --format=%P "$candidate") && [[ $parents == "$BASE_SHA $HEAD_SHA" ]]; then
    printf 'sha=%s\n' "$candidate" >> "$GITHUB_OUTPUT"
    exit 0
  fi
done

echo 'GitHub did not publish the test merge for this base and head. Check for merge conflicts or rerun the current PR revision.' >&2
exit 1
