#!/bin/sh
# Prints a SHA-256 over everything the source regression stage
# (`docker build --target openclaw-source-tests`) depends on:
#   - the Dockerfile up to that stage's end, which pins every base image by
#     digest and every downloaded archive or patch by checksum;
#   - each local file those stages COPY in;
#   - the `docker build` command that runs them (flags such as --shm-size).
# Two trees with the same key build the same source-test image, so a pass for
# one key stands for the other. image.test.sh recomputes the key itself before
# trusting an earlier pass.
set -eu
cd "$(dirname "$0")/.."

boundary='^FROM openclaw-source AS openclaw-build$'
grep -q "$boundary" Dockerfile || { echo "source-regression-key: no openclaw-build stage in the Dockerfile" >&2; exit 1; }
stages="$(sed "/$boundary/,\$d" Dockerfile)"

# Local COPY sources: every COPY without --from, minus its destination.
sources="$(printf '%s\n' "$stages" | awk '$1 == "COPY" && $2 !~ /^--from=/ { for (i = 2; i < NF; i++) if ($i !~ /^--/) print $i }' | sort -u)"

build_command="$(grep -F -e '--target openclaw-source-tests' tests/image.test.sh)"
[ -n "$build_command" ] || { echo "source-regression-key: no source regression build in tests/image.test.sh" >&2; exit 1; }

{
  printf 'dockerfile\n%s\n' "$stages"
  for source in $sources; do
    [ -f "$source" ] || { echo "source-regression-key: $source is not a file" >&2; exit 1; }
    printf 'file %s %s\n' "$source" "$(sha256sum "$source" | cut -d' ' -f1)"
  done
  printf 'build\n%s\n' "$build_command"
} | sha256sum | cut -d' ' -f1
