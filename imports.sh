#!/usr/bin/env bash
# Imports all regions of a list one after another into the OSM tile cache:
#   ./imports.sh [list]      (default: imports.txt next to this script, not under version control)
# The list holds one Geofabrik region per line (europe/romania). Lines starting with * are done and skipped, empty lines
# and lines starting with # are ignored. After an import its line gets a * and its .osm.pbf and .poly are deleted. A
# failed import stays unmarked, keeps its download and does not stop the others. The list may be edited while the script
# runs.
set -uo pipefail

# regions whose download is never deleted
keep=(europe/alps)

root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
list=${1:-$root/imports.txt}
extracts=$root/apps/backend/.osm-extracts
export OSM_EXTRACT_DIR=$extracts

[[ -f $list ]] || { echo "No such list: $list (one Geofabrik region per line, e.g. europe/austria)" >&2; exit 1; }
list=$(realpath "$list")
command -v osmium >/dev/null || { echo 'osmium is missing: sudo apt install osmium-tool' >&2; exit 1; }
mkdir -p "$extracts"
exec 9>"$extracts/.imports.lock"
flock -n 9 || { echo 'This script is already running.' >&2; exit 1; }
trap 'echo; echo "Cancelled, the current region stays unmarked."; exit 130' INT TERM

cd "$root" || exit 1

declare -A failed=()

# first region of the list that is neither done nor failed in this run
next_region() {
    local line
    while read -r line || [[ -n $line ]]; do
        line=${line%$'\r'}
        [[ -z $line || $line == [*#]* || -n ${failed[$line]:-} ]] && continue
        echo "$line"
        return
    done <"$list"
}

mark_done() {
    local marked
    marked=$(awk -v region="$1" '{ line = $0; gsub(/^[ \t]+|[ \t\r]+$/, "", line); print (line == region ? "* " line : $0) }' "$list") &&
        printf '%s\n' "$marked" >"$list"
}

# the .poly goes with its .osm.pbf: an old boundary must not be combined with a newer extract
delete_download() {
    local name
    name=$(basename "$1")
    rm -f -- "$extracts/$name-latest.osm.pbf" "$extracts/$name.poly"
}

count=0
while region=$(next_region) && [[ -n $region ]]; do
    echo
    echo "=== $(date +%T) $region"
    if npm run import:osm -w apps/backend -- "$region" </dev/null 9>&-; then
        mark_done "$region"
        count=$((count + 1))
        [[ " ${keep[*]} " == *" $region "* ]] || delete_download "$region"
    else
        echo "!!! $region failed" >&2
        failed[$region]=1
    fi
done

echo
echo "=== $(date +%T) $count imported, ${#failed[@]} failed${failed[*]:+: ${!failed[*]}}"
[[ ${#failed[@]} -eq 0 ]]
