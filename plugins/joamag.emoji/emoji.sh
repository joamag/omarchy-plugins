#!/bin/bash

# Emojis for the widget, as tab-separated lines:
#
#   emoji.sh index          the emojis, from an index built out of the online
#                           data the first time and cached after:
#     state    ok | missing | error
#     missing  command, only with state missing
#     error    message, only with state error
#     emoji    char  name  group  subgroup  aliases  tags  keywords  skins
#   emoji.sh copy EMOJI     puts EMOJI on the clipboard
#   emoji.sh keys on|off    points Super + Ctrl + E at the widget (on), or
#                           gives it back to Omarchy's own picker (off)
#   emoji.sh toggle         opens or closes the widget's popup, or Omarchy's
#                           own picker while the widget is not running
#
# The data is emojibase's (names and tags from Unicode CLDR, groups,
# subgroups and skin tones, GitHub's shortcodes as aliases) and emojilib's
# (keywords people search by, the related words), both MIT, at pinned
# versions from jsDelivr. Each download has to match its pinned SHA-256
# before it is read, and the index is built from them once, with jq, into
# ~/.cache/joamag-emoji, named after the versions so a new pin builds a new
# one. Emojis come in Unicode's order, without the skin tone components; the
# lists are comma separated, and a tab, comma or line break inside a name,
# alias, tag or keyword becomes a space. Skins are the five skin tones of an
# emoji that has them, lightest first.
#
# The copy, keys and toggle actions print "error<TAB>message" when they fail
# and nothing on success.

set -o pipefail

CDN=https://cdn.jsdelivr.net/npm
EMOJIBASE=emojibase-data@18.0.0
EMOJILIB=emojilib@4.0.3
# What the index is built from: each file's address and its SHA-256.
DATA_URL=$CDN/$EMOJIBASE/en/data.json
DATA_SHA=f8c561877ac08c3a33c96d1c02fd064b1dfbe24ddce8b6fd243ecb346ce96913
ALIASES_URL=$CDN/$EMOJIBASE/en/shortcodes/github.json
ALIASES_SHA=d6bb7101e7bab1e52b30f4b3562da2319b484a6266352a1119f0d1ba52db23db
KEYWORDS_URL=$CDN/$EMOJILIB/dist/emoji-en-US.json
KEYWORDS_SHA=7974e9162e1505aa1b02d07a04e4eefa5c51864d6c32e477121c635201e2eca2
# Each download is cut off past this many bytes; the largest is under 1 MB.
MAX_BYTES=4000000
CACHE_DIR=${XDG_CACHE_HOME:-$HOME/.cache}/joamag-emoji
INDEX_FILE=$CACHE_DIR/index-$EMOJIBASE-$EMOJILIB.tsv
# The longest emoji the copy action takes, in bytes: the longest sequences,
# a family or a couple with skin tones, are about 40.
MAX_EMOJI_BYTES=64
# The block of the user's Hyprland bindings that points Super + Ctrl + E at
# the widget.
BINDINGS_FILE=${XDG_CONFIG_HOME:-$HOME/.config}/hypr/bindings.lua
KEYS_BEGIN="-- joamag.emoji: Super + Ctrl + E opens the Emoji widget (its Super + Ctrl + E setting adds and removes these lines)"
KEYS_END="-- joamag.emoji: end"
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ERR_FILE="${TMPDIR:-/tmp}/emoji-widget.$$.err"
work=""

cleanup() {
  rm -f "$ERR_FILE"
  [[ -n $work ]] && rm -rf "$work"
}
trap cleanup EXIT

fail() {
  printf 'error\t%s\n' "$*"
  exit 0
}

# The index action reports its failures as a state, like the missing tools.
index_fail() {
  printf 'state\terror\nerror\t%s\n' "$*"
  exit 0
}

last_error() {
  tr '\n' ' ' <"$ERR_FILE" 2>/dev/null | sed 's/ *$//'
}

# Downloads URL into FILE over HTTPS and checks it against SHA; a download
# that fails or does not match ends the action.
fetch() {
  local url=$1 sha=$2 file=$3 sum
  curl -sSfL --proto '=https' --max-time 30 --max-filesize "$MAX_BYTES" -o "$file" "$url" 2>"$ERR_FILE" ||
    index_fail "could not download ${url#"$CDN"/}: $(last_error)"
  read -r sum _ < <(sha256sum -- "$file" 2>/dev/null)
  [[ $sum == "$sha" ]] || index_fail "${url#"$CDN"/} does not match its pinned checksum"
}

# The three downloads into one line per emoji, built in a folder of its own
# and moved in place at once, so a failed build never leaves half an index.
# Older indexes, from other pinned versions, are removed.
build() {
  local command old
  for command in curl jq; do
    if ! command -v "$command" >/dev/null 2>&1; then
      printf 'state\tmissing\nmissing\t%s\n' "$command"
      exit 0
    fi
  done
  mkdir -p "$CACHE_DIR" 2>/dev/null && work=$(mktemp -d "$CACHE_DIR/build.XXXXXX" 2>/dev/null) ||
    index_fail "cannot write to $CACHE_DIR"
  fetch "$DATA_URL" "$DATA_SHA" "$work/data.json"
  fetch "$ALIASES_URL" "$ALIASES_SHA" "$work/aliases.json"
  fetch "$KEYWORDS_URL" "$KEYWORDS_SHA" "$work/keywords.json"
  jq -r --slurpfile aliases "$work/aliases.json" --slurpfile keywords "$work/keywords.json" '
    def clean: tostring | gsub("[\t\n\r,]"; " ");
    def bare: gsub("️"; "");
    def list: if type == "array" then . elif . == null then [] else [.] end | map(clean) | join(",");
    ($aliases[0]) as $a
    | ($keywords[0] | with_entries(.key |= bare)) as $k
    | map(select(type == "object" and (.emoji | type) == "string" and .emoji != "" and (.group | type) == "number" and .group != 2))
    | sort_by(.order // 1e9)[]
    | [
        "emoji",
        (.emoji | clean),
        (.label // "" | clean | ascii_downcase),
        (.group | tostring),
        (.subgroup // -1 | tostring),
        ($a[.hexcode // ""] | list),
        (.tags | list),
        ($k[.emoji | bare] | list),
        ([.skins[]? | select((.tone | type) == "number") | .emoji | clean] | if length == 5 then join(",") else "" end)
      ]
    | join("\t")
  ' "$work/data.json" >"$work/index.tsv" 2>"$ERR_FILE" || index_fail "could not read the emoji data: $(last_error)"
  [[ -s $work/index.tsv ]] || index_fail "the emoji data has no emojis"
  mv -f "$work/index.tsv" "$INDEX_FILE" 2>/dev/null || index_fail "cannot write $INDEX_FILE"
  for old in "$CACHE_DIR"/index-*.tsv; do
    [[ $old == "$INDEX_FILE" ]] || rm -f "$old"
  done
}

index() {
  [[ -s $INDEX_FILE ]] || build
  printf 'state\tok\n'
  cat "$INDEX_FILE"
}

# One emoji, the way the widget sends it: a short run of characters with no
# control character, so nothing but an emoji ever reaches the clipboard.
copy() {
  local LC_ALL=C emoji=$1
  [[ -n $emoji ]] || fail "emoji required"
  (( ${#emoji} <= MAX_EMOJI_BYTES )) || fail "emoji too long"
  [[ $emoji == *[[:cntrl:]]* ]] && fail "emoji has control characters"
  command -v wl-copy >/dev/null 2>&1 || fail "wl-copy is not installed"
  # wl-copy stays behind to serve the clipboard; with its output elsewhere
  # it never holds the widget's reading of this one.
  printf '%s' "$emoji" | wl-copy --type "text/plain;charset=utf-8" >/dev/null 2>"$ERR_FILE" ||
    fail "could not copy: $(last_error)"
}

# Writes FILE only when it would change; true when it did. The text goes to
# a file of its own next to the one FILE links to, with that one's mode, and
# takes its place at once, so a write that fails halfway never leaves the
# user's bindings cut short and a linked file stays linked. A file that
# cannot be written ends the command with an error.
write_changed() {
  local target tmp mode
  [[ -f $1 && $(cat "$1") == "$2" ]] && return 1
  mkdir -p "$(dirname "$1")" 2>/dev/null && target=$(readlink -f -- "$1") &&
    tmp=$(umask 077 && mktemp "$target.XXXXXX" 2>/dev/null) || fail "cannot write $1"
  if [[ -f $target ]]; then
    mode=$(stat -c %a -- "$target")
  else
    mode=$(printf '%o' $((0666 & ~$(umask))))
  fi
  # The mode goes on once the text is in, so a read-only one still takes it,
  # and the rename replaces the file itself, never puts it in a folder.
  { printf '%s\n' "$2" >"$tmp" && chmod "$mode" "$tmp" && mv -fT -- "$tmp" "$target"; } 2>/dev/null ||
    { rm -f "$tmp"; fail "cannot write $1"; }
}

# FILE without the block between BEGIN and END, nor the blank lines it
# leaves at the end; status 3 when the block has no END, which would take
# every line after it along.
without_block() {
  awk -v begin="$2" -v end="$3" '
    $0 == begin { skip = 1; next }
    skip { if ($0 == end) skip = 0; next }
    /^$/ { blank++; next }
    { while (blank > 0) { print ""; blank-- } print }
    END { if (skip) exit 3 }
  ' "$1"
}

# FILE with the block between BEGIN and END changed to BLOCK where it is, so
# a block another widget added after it stays after it; false when FILE has
# no such block.
with_block() {
  BLOCK=$4 awk -v begin="$2" -v end="$3" '
    $0 == begin { skip = 1; if (!done) print ENVIRON["BLOCK"]; done = 1; next }
    skip { if ($0 == end) skip = 0; next }
    { print }
    END { exit !done }
  ' "$1"
}

# Adds BLOCK to the end of FILE, between BEGIN and END (on), or changes it
# where it is already, or takes it out (off), and has Hyprland read its
# config again when that changed it.
set_block() {
  local file=$1 begin=$2 end=$3 kept="" next
  if [[ -f $file ]]; then
    # A file that cannot be read is never replaced by the block alone, nor
    # are the lines after a block that lost its end line taken out with it.
    kept=$(without_block "$file" "$begin" "$end" 2>/dev/null) || {
      (( $? == 3 )) && fail "$file has the widget's lines without their end line"
      fail "cannot read $file"
    }
  elif [[ $4 == off ]]; then
    return 0
  fi
  next=$kept
  if [[ $4 == on ]]; then
    next=$(with_block "$file" "$begin" "$end" "$5" 2>/dev/null) || next="${kept:+$kept$'\n\n'}$5"
  fi
  write_changed "$file" "$next" || return 0
  hyprctl reload >/dev/null 2>&1 || true
}

# The line of the user's Hyprland bindings that points Super + Ctrl + E at
# this script's toggle, between two markers so it can be taken out again.
keys_block() {
  local cmd
  printf -v cmd '%q' "$HERE/emoji.sh"
  cmd=${cmd//\\/\\\\}
  cmd=${cmd//\"/\\\"}
  printf '%s\n' "$KEYS_BEGIN" \
    "o.rebind(\"SUPER + CTRL + E\", \"Emojis\", \"$cmd toggle\")" \
    "$KEYS_END"
}

keys() {
  [[ $1 == on || $1 == off ]] || fail "keys takes on or off"
  set_block "$BINDINGS_FILE" "$KEYS_BEGIN" "$KEYS_END" "$1" "$(keys_block)"
}

# What Super + Ctrl + E runs while the widget has it, so the keys still open
# a picker when the widget is not in the bar: Omarchy's own.
toggle() {
  omarchy-shell joamag.emoji toggle >/dev/null 2>&1 && return 0
  omarchy-shell shell toggle omarchy.emojis >/dev/null 2>&1 || fail "neither the Emoji widget nor Omarchy's picker answered"
}

case "${1:-}" in
  index)
    index
    ;;
  copy)
    copy "${2:-}"
    ;;
  keys)
    keys "${2:-}"
    ;;
  toggle)
    toggle
    ;;
  *)
    echo "Usage: emoji.sh index | copy EMOJI | keys on|off | toggle" >&2
    exit 1
    ;;
esac
