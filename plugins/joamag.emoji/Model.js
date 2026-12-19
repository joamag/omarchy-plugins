.pragma library

// Pure helpers for the Emoji widget: what emoji.sh reports, the search over
// names, aliases, tags and related words, the grid's sections and rows with
// the keyboard cursor over them, the recently used emojis, and the strings
// the bar, the card and the popup share.

var ICON = "󰇵"
// The bar icon for a moment after a copy.
var COPIED_ICON = "󰄬"

// The bottom bar, left to right: the recently used, then Unicode's groups
// but the skin tone components, which are no emojis to pick.
var CATEGORIES = [
  { key: "recent", icon: "󰅐", label: "Recently used" },
  { key: "0", icon: "󰇵", label: "Smileys & emotion" },
  { key: "1", icon: "󰀄", label: "People & body" },
  { key: "3", icon: "󰌪", label: "Animals & nature" },
  { key: "4", icon: "󰉚", label: "Food & drink" },
  { key: "5", icon: "󰄋", label: "Travel & places" },
  { key: "6", icon: "󰒸", label: "Activities" },
  { key: "7", icon: "󰌶", label: "Objects" },
  { key: "8", icon: "󰋕", label: "Symbols" },
  { key: "9", icon: "󰈻", label: "Flags" }
]

// The skin tone button: the default yellow, then light to dark.
var TONE_HANDS = ["✋", "✋🏻", "✋🏼", "✋🏽", "✋🏾", "✋🏿"]
var TONE_NAMES = ["Default", "Light", "Medium-light", "Medium", "Medium-dark", "Dark"]

var RECENT_MAX = 24

// The search reads this much of what is typed, and this many words of it,
// so no paste makes a keystroke slow.
var QUERY_MAX = 64
var TOKENS_MAX = 6
var RESULTS_MAX = 300

// How much a word counts by where it was found, and the bonus for the whole
// word over the start of one.
var WEIGHTS = { n: 100, s: 85, t: 60, k: 40 }
var EXACT_BONUS = 100
var TIERS = { n: "NAME", s: "ALIAS", t: "TAG", k: "RELATED" }

// Left out of a search unless nothing else is typed, so "ship it" finds
// ships and not Italy's :it: flag.
var STOP_WORDS = ["a", "an", "and", "at", "for", "in", "is", "it", "my", "of", "on", "the", "to", "with"]

// The file path of a file:// URL such as Qt.resolvedUrl gives, with the
// characters it keeps encoded (%, # and ?) decoded, so a plugin folder
// named with one still finds emoji.sh.
function localPath(url) {
  return decodeURIComponent(String(url || "").replace(/^file:\/\//, ""))
}

// An own entry of a map keyed by words someone typed, so a search for
// "constructor" is never mistaken for what every object inherits.
function has(map, key) {
  return !!map && Object.prototype.hasOwnProperty.call(map, key)
}

// The emoji without the variation selector apps add or leave out, so 🏖️
// and 🏖 are one.
function bare(text) {
  return String(text || "").replace(/️/g, "")
}

function splitList(text) {
  return String(text || "").split(",").filter(function(s) { return s !== "" })
}

// emoji.sh index emits "state<TAB>ok|missing|error", "missing<TAB>command"
// or "error<TAB>message" when the data cannot be had, then one "emoji<TAB>
// char<TAB>name<TAB>group<TAB>subgroup<TAB>aliases<TAB>tags<TAB>keywords<TAB>
// skins" per emoji, the lists comma separated. The tags and the keywords
// stay so, as only the search reads them and there are tens of thousands.
function parseIndex(raw) {
  var out = { state: "error", missing: "", error: "", emojis: [] }
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    if (line === "") continue
    var parts = line.split("\t")
    if (parts[0] === "emoji") {
      if (parts.length < 9 || parts[1] === "" || !/^\d+$/.test(parts[3])) continue
      var skins = splitList(parts[8])
      out.emojis.push({
        e: parts[1],
        n: parts[2],
        g: parts[3],
        sg: /^\d+$/.test(parts[4]) ? Number(parts[4]) : -1,
        s: splitList(parts[5]),
        t: parts[6],
        k: parts[7],
        sk: skins.length === 5 ? skins : []
      })
    } else if (parts[0] === "state") {
      out.state = parts[1] || "error"
    } else if (parts[0] === "missing") {
      out.missing = parts[1] || ""
    } else if (parts[0] === "error") {
      out.error = parts.slice(1).join(" ")
    }
  }
  return out
}

function isOk(snapshot) {
  return !!snapshot && snapshot.state === "ok"
}

// Lower case words of letters and digits, accents taken off, so "Piñata"
// and "pinata" are one word.
function tokenize(text) {
  var plain = String(text || "")
  // Most are one word already, and there are tens of thousands to index.
  if (/^[a-z0-9]+$/.test(plain)) return [plain]
  return plain.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter(function(w) { return w !== "" })
}

// The emojis with each one's position by its bare character, and the
// positions in each group: all it takes to show them.
function buildIndex(emojis) {
  var byEmoji = Object.create(null)
  var byGroup = {}
  for (var i = 0; i < emojis.length; i++) {
    var e = emojis[i]
    if (!has(byEmoji, bare(e.e))) byEmoji[bare(e.e)] = i
    if (!has(byGroup, e.g)) byGroup[e.g] = []
    byGroup[e.g].push(i)
  }
  return { emojis: emojis, byEmoji: byEmoji, byGroup: byGroup }
}

// The index with what it takes to search it, most of its memory, which the
// first search adds and the next ones use: every word of the emojis' names,
// aliases, tags and related words mapped to [emoji, field, the text it came
// from], once per emoji and field; and the words sorted, for finding them by
// their start, and by length with the letters each holds, for finding close
// spellings.
function indexWords(index) {
  if (index.words) return index
  var vocab = Object.create(null)
  for (var i = 0; i < index.emojis.length; i++) {
    var e = index.emojis[i]
    addWords(vocab, i, "n", [e.n])
    addWords(vocab, i, "s", e.s)
    addWords(vocab, i, "t", splitList(e.t))
    addWords(vocab, i, "k", splitList(e.k))
  }
  var words = Object.keys(vocab).sort()
  var byLength = {}
  var masks = Object.create(null)
  for (var w = 0; w < words.length; w++) {
    if (!has(byLength, words[w].length)) byLength[words[w].length] = []
    byLength[words[w].length].push(words[w])
    masks[words[w]] = letterMask(words[w])
  }
  index.vocab = vocab
  index.byLength = byLength
  index.masks = masks
  index.words = words
  return index
}

// The fields of one emoji go in one after the other, so a word already
// there for this emoji and field is the last entry of its list.
function addWords(vocab, i, field, texts) {
  for (var j = 0; j < texts.length; j++) {
    var words = tokenize(texts[j])
    for (var w = 0; w < words.length; w++) {
      if (!has(vocab, words[w])) vocab[words[w]] = []
      var list = vocab[words[w]]
      var last = list[list.length - 1]
      if (last && last[0] === i && last[1] === field) continue
      list.push([i, field, texts[j]])
    }
  }
}

// The first of the sorted words that does not come before `text`.
function lowerBound(words, text) {
  var lo = 0
  var hi = words.length
  while (lo < hi) {
    var mid = (lo + hi) >> 1
    if (words[mid] < text) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Edits between two words, a swap of neighbours counting as one; anything
// past `max` is max + 1, given up on as soon as no row can come back under.
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  var before = null
  var prev = []
  for (var j = 0; j <= b.length; j++) prev.push(j)
  for (var i = 1; i <= a.length; i++) {
    var row = [i]
    var best = i
    for (var k = 1; k <= b.length; k++) {
      var v = Math.min(prev[k] + 1, row[k - 1] + 1, prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1))
      if (i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) v = Math.min(v, before[k - 2] + 1)
      row.push(v)
      if (v < best) best = v
    }
    if (best > max) return max + 1
    before = prev
    prev = row
  }
  return prev[b.length]
}

// The letters a word holds, a bit each; the digits share six bits, which
// only lets more words through to the edit count.
function letterMask(word) {
  var mask = 0
  for (var i = 0; i < word.length; i++) {
    var c = word.charCodeAt(i)
    mask |= 1 << (c >= 97 && c <= 122 ? c - 97 : 26 + c % 6)
  }
  return mask
}

function bitCount(x) {
  x = x - ((x >>> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

// The emojis one typed word finds, each with its best match: { sc, f, word,
// src, kind }. The whole word, or the word without a plural s, counts most,
// then words it starts (fewer letters left, more), then words one edit away
// (two for long words), the field's weight on top of each. Close spellings
// that tie are told apart by the word, first in sorted order, whatever order
// they were looked at in.
function matchToken(index, token) {
  var out = {}
  function put(word, mult, kind, bonus) {
    var list = index.vocab[word]
    for (var j = 0; j < list.length; j++) {
      var i = list[j][0]
      var f = list[j][1]
      var sc = WEIGHTS[f] * mult + bonus
      var tie = out[i] && sc === out[i].sc && kind === "close" && out[i].kind === "close" && word < out[i].word
      if (!out[i] || sc > out[i].sc || tie) out[i] = { sc: sc, f: f, word: word, src: list[j][2], kind: kind }
    }
  }
  if (has(index.vocab, token)) put(token, 1, "exact", EXACT_BONUS)
  var single = token.slice(0, -1)
  if (token.length > 3 && token.charAt(token.length - 1) === "s" && has(index.vocab, single)) put(single, 0.95, "exact", EXACT_BONUS)
  var words = index.words
  if (token.length >= 2) {
    for (var p = lowerBound(words, token); p < words.length && words[p].indexOf(token) === 0; p++) {
      if (words[p] !== token) put(words[p], 0.8 - Math.min(0.2, (words[p].length - token.length) * 0.02), "prefix", 0)
    }
  }
  if (token.length >= 4) {
    var max = token.length >= 8 ? 2 : 1
    var mask = letterMask(token)
    for (var len = Math.max(4, token.length - max); len <= token.length + max; len++) {
      var bucket = has(index.byLength, len) ? index.byLength[len] : []
      for (var c = 0; c < bucket.length; c++) {
        var w = bucket[c]
        if (w === token || w.indexOf(token) === 0) continue
        // An edit brings in or takes away one letter at most, so a word
        // missing more of the token's letters, or holding more letters the
        // token has not, than the edits allowed is never close.
        if (bitCount(mask & ~index.masks[w]) > max || bitCount(index.masks[w] & ~mask) > max) continue
        var d = editDistance(token, w, max)
        if (d <= max) put(w, 0.5 - 0.1 * (d - 1), "close", 0)
      }
    }
  }
  return out
}

// The words of a search: at most TOKENS_MAX of the first QUERY_MAX
// characters, the stop words left out unless they are all there is.
function queryTokens(query) {
  var tokens = tokenize(String(query || "").slice(0, QUERY_MAX))
  var kept = tokens.filter(function(t) { return STOP_WORDS.indexOf(t) < 0 })
  return (kept.length > 0 ? kept : tokens).slice(0, TOKENS_MAX)
}

// The emojis that match every word of the query, or, when none does, the
// ones that match some (partial), best first: { list: [{ i, sc, why }],
// tokens, partial, counts by group }. A name that reads as typed goes to
// the top, one that starts so goes up, and the recently used go up a little;
// ties keep Unicode's order.
function search(index, query, recent) {
  var tokens = queryTokens(query)
  var out = { list: [], tokens: tokens, partial: false, counts: {} }
  if (!index || tokens.length === 0) return out
  indexWords(index)
  var maps = tokens.map(function(t) { return matchToken(index, t) })
  var keys = Object.keys(maps[0]).filter(function(k) {
    return maps.every(function(m) { return has(m, k) })
  })
  if (keys.length === 0 && tokens.length > 1) {
    var any = {}
    maps.forEach(function(m) { for (var k in m) any[k] = true })
    keys = Object.keys(any)
    out.partial = keys.length > 0
  }
  var typed = tokens.join(" ")
  var used = {}
  for (var r = 0; r < (recent || []).length; r++) used[bare(recent[r])] = true
  var list = keys.map(function(k) {
    var sc = 0
    var why = null
    maps.forEach(function(m) {
      if (!has(m, k)) return
      sc += m[k].sc
      if (!why || m[k].sc > why.sc) why = m[k]
    })
    return { i: Number(k), sc: sc, why: why }
  })
  list.forEach(function(x) {
    var e = index.emojis[x.i]
    if (e.n === typed) x.sc += 200
    else if (e.n.indexOf(typed) === 0) x.sc += 30
    if (has(used, bare(e.e))) x.sc += 8
  })
  list.sort(function(a, b) { return b.sc - a.sc || a.i - b.i })
  out.list = list.slice(0, RESULTS_MAX)
  for (var j = 0; j < out.list.length; j++) {
    var g = index.emojis[out.list[j].i].g
    out.counts[g] = (out.counts[g] || 0) + 1
  }
  return out
}

// What the card says about why an emoji matched: { tier, text }.
function whyParts(why) {
  if (!why) return { tier: "", text: "" }
  if (why.kind === "close") return { tier: "CLOSE TO", text: why.word }
  if (why.f === "s") return { tier: TIERS.s, text: ":" + why.src + ":" }
  return { tier: TIERS[why.f], text: why.f === "n" ? "" : why.src }
}

// The emoji in the chosen skin tone (1 light to 5 dark), when it has them.
function display(emoji, tone) {
  if (!emoji) return ""
  return tone >= 1 && tone <= 5 && emoji.sk.length === 5 ? emoji.sk[tone - 1] : emoji.e
}

function aliasText(emoji) {
  return emoji && emoji.s.length > 0 ? ":" + emoji.s[0] + ":" : ""
}

function categoryFor(key) {
  for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].key === String(key)) return CATEGORIES[i]
  return null
}

function groupName(key) {
  var category = categoryFor(key)
  return category ? category.label : ""
}

// The recently used setting: emojis the index knows, each once, as the
// index writes them, newest first, at most RECENT_MAX. Without an index, the
// emojis stored, each once, so a copy made while the data is not there
// keeps the ones it cannot check.
function parseRecent(value, index) {
  var out = []
  if (!Array.isArray(value)) return out
  for (var i = 0; i < value.length && out.length < RECENT_MAX; i++) {
    if (typeof value[i] !== "string" || value[i] === "") continue
    if (index && !has(index.byEmoji, bare(value[i]))) continue
    var e = index ? index.emojis[index.byEmoji[bare(value[i])]].e : value[i]
    if (!out.some(function(x) { return bare(x) === bare(e) })) out.push(e)
  }
  return out
}

// The list with `emoji` first, once, cut to `max`.
function addRecent(list, emoji, max) {
  var out = [emoji]
  for (var i = 0; i < list.length && out.length < max; i++) if (bare(list[i]) !== bare(emoji)) out.push(list[i])
  return out
}

function recentIndexes(recent, index) {
  var out = []
  if (!index) return out
  for (var i = 0; i < recent.length; i++) if (has(index.byEmoji, bare(recent[i]))) out.push(index.byEmoji[bare(recent[i])])
  return out
}

// The grid while nothing is typed: the recently used, then every group,
// each a section { key, title, items }. Recently used shows only when there
// are some.
function browseSections(index, recent) {
  var out = []
  if (!index) return out
  var used = recentIndexes(recent, index)
  if (used.length > 0) out.push({ key: "recent", title: CATEGORIES[0].label, items: used })
  for (var i = 1; i < CATEGORIES.length; i++) {
    var key = CATEGORIES[i].key
    if (has(index.byGroup, key)) out.push({ key: key, title: CATEGORIES[i].label, items: index.byGroup[key] })
  }
  return out
}

// The grid while searching: one section of the matches, or of those in the
// group the bottom bar narrowed to.
function searchSections(result, index, scope) {
  var list = result ? result.list : []
  var items = []
  for (var i = 0; i < list.length; i++) {
    if (scope !== "" && index.emojis[list[i].i].g !== scope) continue
    items.push(list[i].i)
  }
  return [{ key: scope !== "" ? scope : "all", title: scope !== "" ? groupName(scope) : (result && result.partial ? "Matches for some of the words" : "Matches"), items: items }]
}

// The rows the grid draws: a header per section, then its emojis `columns`
// at a time, each row with the cursor position of its first emoji. Also the
// emojis in cursor order, the row of each, and the header row and the first
// position of each section.
function layoutRows(sections, columns) {
  var out = { rows: [], items: [], rowOf: [], headerRow: {}, sectionStart: {} }
  var cols = Math.max(1, columns)
  for (var s = 0; s < sections.length; s++) {
    var section = sections[s]
    out.headerRow[section.key] = out.rows.length
    out.sectionStart[section.key] = out.items.length
    out.rows.push({ kind: "header", key: section.key, title: section.title, count: section.items.length, start: out.items.length, items: [] })
    for (var i = 0; i < section.items.length; i += cols) {
      var chunk = section.items.slice(i, i + cols)
      var row = out.rows.length
      out.rows.push({ kind: "cells", key: section.key, title: section.title, count: 0, start: out.items.length, items: chunk })
      for (var c = 0; c < chunk.length; c++) {
        out.items.push(chunk[c])
        out.rowOf.push(row)
      }
    }
  }
  return out
}

// Where an arrow key takes the cursor: left and right walk the emojis in
// order, up and down go to the same column of the next row of emojis, over
// any section header between, or to the last emoji of a shorter row.
function moveCursor(layout, position, dx, dy) {
  var n = layout.items.length
  if (n === 0) return 0
  if (position < 0 || position >= n) return 0
  if (dx !== 0) return Math.max(0, Math.min(n - 1, position + dx))
  if (dy === 0) return position
  var row = layout.rowOf[position]
  var column = position - layout.rows[row].start
  for (var r = row + dy; r >= 0 && r < layout.rows.length; r += dy) {
    var next = layout.rows[r]
    if (next.kind !== "cells") continue
    return next.start + Math.min(column, next.items.length - 1)
  }
  return position
}

// The section of the row at the top of the grid, for the bottom bar to
// follow the scroll.
function sectionAt(layout, row) {
  if (layout.rows.length === 0) return ""
  return layout.rows[Math.max(0, Math.min(layout.rows.length - 1, row))].key
}

// Wheel turns into whole rows: a notch (120) is PER rows, and a touchpad's
// small deltas add up until they make one. Rows toward the top are
// positive, the way the wheel reports them; what is left waits for the
// next event.
function wheelRows(carry, delta, per) {
  var unit = 120 / Math.max(1, per)
  var total = (Number(carry) || 0) + (Number(delta) || 0)
  // || 0 turns the -0 a small upward remainder rounds to into 0.
  var rows = (total > 0 ? Math.floor(total / unit) : Math.ceil(total / unit)) || 0
  return { rows: rows, carry: total - rows * unit }
}

// The row the grid starts at ROWS rows further down (negative goes up) from
// TOP, the row at its top now, of which HIDDEN of its HEIGHT is scrolled
// out, more than half counting as passed; inside the grid, so the wheel
// lands on a row edge, headers and emojis alike, never between rows. -1 for
// a grid with no rows.
function steppedRow(layout, top, hidden, height, rows) {
  if (layout.rows.length === 0) return -1
  var from = Math.max(0, top) + (height > 0 && hidden * 2 > height ? 1 : 0)
  return Math.max(0, Math.min(layout.rows.length - 1, from + rows))
}

// The card's small heading for the emoji at `position`: the top hit of a
// search, the last copied at the start of the recently used, or the one
// the cursor or the pointer is on.
function cardLabel(searching, position, sectionKey) {
  if (position === 0 && searching) return "TOP HIT"
  if (position === 0 && sectionKey === "recent") return "LAST COPIED"
  return "SELECTED"
}

// The card's line under the name, { tier, text }: why the emoji matched and
// its alias, or its alias and its group when the name itself matched or
// nothing was typed.
function cardDetail(emoji, why) {
  var parts = whyParts(why)
  var alias = aliasText(emoji)
  var filled = function(s) { return s !== "" }
  if (parts.tier === "" || parts.tier === TIERS.n) return { tier: "", text: [alias, groupName(emoji.g)].filter(filled).join(" · ") }
  if (parts.tier === TIERS.s) return parts
  return { tier: parts.tier, text: [parts.text, alias].filter(filled).join(" · ") }
}

// Headline for the popup when the emojis cannot be shown.
function stateTitle(snapshot, loading) {
  if (!snapshot || loading) return "Getting the emoji data"
  if (snapshot.state === "missing") return snapshot.missing === "jq" ? "jq is not installed" : "curl is not installed"
  return "Emoji data unavailable"
}

function stateDetail(snapshot, loading) {
  if (!snapshot || loading) return "The first time, the names and keywords are downloaded once and kept in ~/.cache/joamag-emoji."
  if (snapshot.state === "missing") return "Install " + snapshot.missing + " to build the emoji index the first time."
  return snapshot.error !== "" ? snapshot.error + ". Press r to try again." : "emoji.sh returned no data. Press r to try again."
}

function emptyText(query) {
  return "Nothing matches “" + String(query || "").trim() + "”. Try a word for the occasion, like thanks, coffee or launch."
}

function tooltip(takesKeys) {
  return takesKeys ? "Emojis · Super + Ctrl + E" : "Emojis"
}

function toneTooltip(tone) {
  return "Skin tone: " + (TONE_NAMES[tone] || TONE_NAMES[0]) + ". Click for the next."
}

// QProcess::CrashExit, the exit status of a run that was killed.
var CRASH_EXIT = 1

// The copy, keys and toggle actions print "error<TAB>message" on failure
// and nothing on success; a run that was killed, or ended with a status of
// its own, failed too, whatever it printed.
function actionError(raw, exitCode, exitStatus) {
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var parts = lines[i].split("\t")
    if (parts[0] === "error") return parts.slice(1).join(" ") || "emoji.sh failed"
  }
  if (exitStatus === CRASH_EXIT) return "emoji.sh stopped before it was done"
  if (typeof exitCode === "number" && exitCode !== 0) return "emoji.sh failed with status " + exitCode
  return ""
}
