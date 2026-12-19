# joamag.emoji

Emojis from the Omarchy bar: a smiley that opens a popup to find one by its name, an alias or a word for the occasion (`birthday`, `thanks`, `ship it`), even misspelt. The best match shows large on a card, every emoji sits in one grid with the recently used first and the categories along the bottom, and a click or Enter puts the emoji on the clipboard.

## Interactions

- Left click on the smiley: open the popup with the search field ready. Typing searches; Enter copies the emoji on the card and closes the popup; Esc clears the search, then closes. Arrow keys move over the grid, and the card follows; Tab switches to the neighbouring panel.
- Middle click on the smiley: read the emoji data again.
- An emoji in the grid: the pointer shows it on the card, a click copies it.
- The wheel over the grid: one row per notch, a section's header counting as one, with no glide; a touchpad's movement adds up to whole rows.
- The card: the top hit of a search, or the emoji the cursor or the pointer is on. Under its name it says why it matched (`ALIAS`, `TAG`, `RELATED` or `CLOSE TO` a word) and its alias, `:tada:` for 🎉; when the name itself matched, or nothing is typed, it shows the alias and the category instead. A click copies it.
- Bottom bar: with nothing typed, the categories follow the grid as it scrolls, and a click jumps to one. While searching, each shows how many matches it holds, and a click narrows the matches to that category, again for all of them.
- The hand at the end of the bottom bar: the next skin tone, for every emoji that has them.
- With the `superCtrlE` setting on, Super + Ctrl + E opens this popup instead of Omarchy's emoji picker.

## Search

Each word typed is looked up in the emoji's name, its aliases, its tags and its related words, in that order of weight: a whole word counts most, then a word it starts (`cele` for `celebrate`), then a word one edit away (two for long words, so `brithday` finds the birthday emojis). With several words, the emojis that have all of them come back; when none does, the ones that have some. A name that reads as typed goes to the top, and the recently used go up a little. Little words like `it` and `the` are left out, so `ship it` finds ships rather than the Italian flag.

## States

| State | Bar | Popup |
|---|---|---|
| First time opened, data downloading | smiley | Getting the emoji data |
| curl or jq missing the first time | dimmed smiley | What to install |
| Download failed | dimmed smiley | What went wrong, and Try again |
| Ready | smiley | Search, card, grid with the recently used first, and bottom bar |
| Just copied | a check for a moment | closed |

## Settings

Inline on the widget entry in `~/.config/omarchy/shell.json`:

| Key | Default | Meaning |
|---|---|---|
| `skinTone` | `0` | 0 for the default yellow, 1 light to 5 dark. The hand in the bottom bar changes it. |
| `superCtrlE` | `false` | Super + Ctrl + E opens this widget instead of Omarchy's emoji picker. |
| `recent` | `[]` | The recently used, newest first, at most 24, kept by the widget. |

For example:

```json
{
  "id": "joamag.emoji",
  "skinTone": 3,
  "superCtrlE": true
}
```

Switching `superCtrlE` on adds a marked block of one `o.rebind` line at the end of `~/.config/hypr/bindings.lua`, pointing the keys at `emoji.sh toggle`, which opens Omarchy's own picker instead when the widget is not running. Switching it off takes the block out again and leaves the rest of the file as it was. The setting is applied again at every start, so a `shell.json` edited by hand is followed too, and the block stays where it is among other widgets' blocks. Turn it off before removing the widget.

## IPC

```
omarchy-shell joamag.emoji toggle
omarchy-shell joamag.emoji refresh
omarchy-shell joamag.emoji version
```

## Data source

The first time the popup opens, `emoji.sh index` downloads three files from jsDelivr, at pinned versions: emojibase's English data (names and tags from Unicode CLDR, groups and skin tones) and its GitHub shortcodes (the aliases), and emojilib's keywords (the related words, such as `deploy` for 🚀 or `vacation` for 🌅). Both projects are MIT licensed. Each file must match its pinned SHA-256 or nothing is built from it. They are merged with jq into one index in `~/.cache/joamag-emoji`, named after the versions, about 300 KB, and after that the popup reads the cache, offline, as it first opens after a start. What searching needs, some 30 MB in memory, is only built by the first search. curl and jq are only needed for that first build.

`emoji.sh copy` puts the emoji on the clipboard with `wl-copy`, as plain text.
