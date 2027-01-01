#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
# Run on the prospective release commit. This never creates a tag or release.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
repo=stuff-of-awe/prover-images
sha=$(git rev-parse HEAD)
[[ $# == 0 || ( $# == 1 && $1 == --require-rehearsal ) ]]
revision=$(jq -er '.revision | select(type == "string" and test("^[a-f0-9]{40}$"))' index/remote-access.json)
version=$(sed -n 's/^version := "\([^"]*\)"$/\1/p' Justfile)
[[ "$version" =~ ^[1-9][0-9]*\.[0-9]+\.[0-9]+$ ]]
grep -Fxq "version: $version" CITATION.cff
grep -Fxq "  (version \"$version\")" build/guix.scm
grep -Fxq "    :version \"$version\"" prover-images_chora.deed
grep -Fxq "=== [$version]" CHANGELOG.adoc
if [[ "${GITHUB_REF:-}" == refs/tags/* ]]; then
  test "$GITHUB_REF" = "refs/tags/v$version"
fi
if [[ "${1:-}" == --require-rehearsal || "${GITHUB_REF:-}" == refs/tags/* ]]; then
  gh api "repos/$repo/actions/workflows/release.yml/runs?branch=main&event=workflow_dispatch&head_sha=$sha" |
    jq -e --arg sha "$sha" '[.workflow_runs[] | select(.head_sha == $sha and .event == "workflow_dispatch" and .head_branch == "main")] |
      max_by(.run_number) | .conclusion == "success"' >/dev/null
fi
test -z "$(git status --porcelain --untracked-files=no)"
test "$(gh api "repos/$repo/commits/main" --jq .sha)" = "$sha"
git merge-base --is-ancestor "$revision" "$sha"
git diff --exit-code "$revision" "$sha" -- build/container tests/images tests/pwg1 \
  scripts/test-prover-images.sh scripts/check-pwg1-receipt.sh .github/workflows/prover-images.yml

# Check the current main gate, plus the actual publishing run and every matrix job.
gh api "repos/$repo/commits/$sha/status" |
  jq -e --arg sha "$sha" '.sha == $sha and .state == "success" and
    any(.statuses[]; .context == "CI / gate" and .state == "success")' >/dev/null
run=$(gh api "repos/$repo/actions/workflows/prover-images.yml/runs?branch=main&event=push&head_sha=$revision" |
  jq -er --arg sha "$revision" --arg repo "$repo" '
    [.workflow_runs[] | select(.head_sha == $sha and .event == "push" and
     .head_branch == "main" and .head_repository.full_name == $repo)] |
    max_by(.run_number) | select(.conclusion == "success") | .id | numbers')
gh api "repos/$repo/actions/runs/$run/jobs?filter=latest&per_page=100" |
  jq -e --arg sha "$revision" --slurpfile index index/remote-access.json '
    ([$index[0].images[].name | "build-test (" + . + ")"] + ["consumer-container"] | sort) as $expected |
    (.jobs | length) == .total_count and
    ([.jobs[] | select(.conclusion == "success" and .head_sha == $sha) | .name] | sort) == $expected' >/dev/null

node scripts/lattice.mjs
node --test tests/release/*.test.mjs
node scripts/verify-release.mjs --check "$revision"
printf 'Verified v%s at %s with images from %s (run %s)\n' "$version" "$sha" "$revision" "$run"
