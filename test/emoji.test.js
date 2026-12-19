// Tests for joamag.emoji: Model.js in declaration order, then emoji.sh.

const { describe, it } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { loadModel, pluginDir, fixturePath, runScript, tmpdir, fakeCommand } = require("./helpers")

const Model = loadModel("joamag.emoji")

const INDEX = [
  "state\tok",
  "emoji\t😀\tgrinning face\t0\t0\tgrinning\tcheerful,face,grin,happy,smile\tjoy,smiley\t",
  "emoji\t🥳\tpartying face\t0\t7\tpartying_face\tbirthday,celebrate,celebration,hat,party\twoohoo\t",
  "emoji\t🙏\tfolded hands\t1\t20\tpray\tappreciate,bow,please,thanks\tthank you,namaste\t🙏🏻,🙏🏼,🙏🏽,🙏🏾,🙏🏿",
  "emoji\t🙇\tperson bowing\t1\t16\tbow\tapology,bow,sorry\tthanks,respect\t🙇🏻,🙇🏼,🙇🏽,🙇🏾,🙇🏿",
  "emoji\t🐛\tbug\t3\t33\tbug\tcaterpillar,insect,worm\tnature\t",
  "emoji\t☕\thot beverage\t4\t47\tcoffee\tbeverage,cafe,drink,tea\tcaffeine,espresso,coffee\t",
  "emoji\t🏖️\tbeach with umbrella\t5\t50\tbeach_umbrella\tbeach,umbrella\tsummer,sand\t",
  "emoji\t🚀\trocket\t5\t56\trocket\tlaunch,space\tdeploy,ship\t",
  "emoji\t🎉\tparty popper\t6\t60\ttada\tbirthday,celebrate,party,popper\tcongratulations\t",
  "emoji\t🇵🇹\tflag: portugal\t9\t98\tportugal\tPT,flag\tnation\t",
].join("\n") + "\n"
const snapshot = Model.parseIndex(INDEX)
const emojis = snapshot.emojis
const index = Model.indexWords(Model.buildIndex(emojis))
const at = Object.fromEntries(emojis.map((e, i) => [e.e, i]))

// The emojis a search finds, best first.
function found(query, recent = []) {
  return Model.search(index, query, recent).list.map((x) => emojis[x.i].e)
}

describe("localPath", () => {
  it("turns a file URL into its path, decoding what the URL keeps encoded", () => {
    assert.equal(Model.localPath("file:///home/me/.config/omarchy/plugins/joamag.emoji/emoji.sh"), "/home/me/.config/omarchy/plugins/joamag.emoji/emoji.sh")
    assert.equal(Model.localPath("file:///tmp/emoji%25demo/emoji.sh"), "/tmp/emoji%demo/emoji.sh")
    assert.equal(Model.localPath("file:///tmp/a%23b%3Fc/emoji.sh"), "/tmp/a#b?c/emoji.sh")
    assert.equal(Model.localPath("file:///tmp/my plugins/emoji.sh"), "/tmp/my plugins/emoji.sh")
    assert.equal(Model.localPath(""), "")
  })
})

describe("has", () => {
  it("sees own entries only, never what every object inherits", () => {
    assert.equal(Model.has({ party: [] }, "party"), true)
    assert.equal(Model.has({}, "constructor"), false)
    assert.equal(Model.has({}, "__proto__"), false)
    assert.equal(Model.has(null, "party"), false)
  })
})

describe("bare", () => {
  it("drops the variation selector apps add or leave out", () => {
    assert.equal(Model.bare("🏖️"), "🏖")
    assert.equal(Model.bare("❤️‍🔥"), "❤‍🔥")
    assert.equal(Model.bare(null), "")
  })
})

describe("splitList", () => {
  it("splits on commas and leaves out empty entries", () => {
    assert.deepEqual(Model.splitList("a,b,,c,"), ["a", "b", "c"])
    assert.deepEqual(Model.splitList(""), [])
    assert.deepEqual(Model.splitList(undefined), [])
  })
})

describe("parseIndex", () => {
  it("reads each emoji with its words and its five skin tones", () => {
    assert.equal(snapshot.state, "ok")
    assert.equal(emojis.length, 10)
    assert.deepEqual(emojis[at["🙏"]], {
      e: "🙏",
      n: "folded hands",
      g: "1",
      sg: 20,
      s: ["pray"],
      t: "appreciate,bow,please,thanks",
      k: "thank you,namaste",
      sk: ["🙏🏻", "🙏🏼", "🙏🏽", "🙏🏾", "🙏🏿"],
    })
    assert.deepEqual(emojis[at["🚀"]].sk, [])
  })

  it("keeps skins only when all five tones are there, and a subgroup that is not a number as none", () => {
    const [e] = Model.parseIndex("emoji\t🤝\thandshake\t1\tx\thandshake\tdeal\t\t🤝🏻,🤝🏼\n").emojis
    assert.equal(e.sg, -1)
    assert.deepEqual(e.sk, [])
  })

  it("skips lines it does not know and emojis it cannot use", () => {
    const parsed = Model.parseIndex([
      "state\tok",
      "emoji\t😀\tgrinning face\t0\t0",
      "emoji\t\tnothing\t0\t0\t\t\t\t",
      "emoji\t😀\tgrinning face\tsmileys\t0\t\t\t\t",
      "flag\t🇵🇹",
      "emoji\t🎉\tparty popper\t6\t60\ttada\tparty\t\t",
    ].join("\n"))
    assert.deepEqual(parsed.emojis.map((e) => e.e), ["🎉"])
  })

  it("reads a missing tool and an error, and falls back to an error with nothing usable", () => {
    assert.deepEqual(Model.parseIndex("state\tmissing\nmissing\tjq\n"), { state: "missing", missing: "jq", error: "", emojis: [] })
    assert.deepEqual(Model.parseIndex("state\terror\nerror\tcould not download\tdata.json\n"), { state: "error", missing: "", error: "could not download data.json", emojis: [] })
    assert.deepEqual(Model.parseIndex(""), { state: "error", missing: "", error: "", emojis: [] })
    assert.equal(Model.parseIndex("state\t\n").state, "error")
    assert.equal(Model.parseIndex("missing\t\n").missing, "")
  })
})

describe("isOk", () => {
  it("requires the ok state", () => {
    assert.equal(Model.isOk(snapshot), true)
    assert.equal(Model.isOk(Model.parseIndex("state\tmissing\nmissing\tcurl")), false)
    assert.equal(Model.isOk(null), false)
  })
})

describe("tokenize", () => {
  it("lower cases, takes accents off and splits on anything but letters and digits", () => {
    assert.deepEqual(Model.tokenize("Piñata"), ["pinata"])
    assert.deepEqual(Model.tokenize(":tada: e-mail  flag: Portugal"), ["tada", "e", "mail", "flag", "portugal"])
    assert.deepEqual(Model.tokenize("+1 100"), ["1", "100"])
    assert.deepEqual(Model.tokenize("100"), ["100"])
    assert.deepEqual(Model.tokenize("constructor"), ["constructor"])
    assert.deepEqual(Model.tokenize("   "), [])
    assert.deepEqual(Model.tokenize(null), [])
  })
})

describe("buildIndex", () => {
  it("finds an emoji by its character with or without the variation selector", () => {
    assert.equal(index.byEmoji["🏖"], at["🏖️"])
    assert.equal(Model.has(index.byEmoji, "🏖️"), false)
    assert.deepEqual(index.byGroup["5"], [at["🏖️"], at["🚀"]])
    assert.equal(index.emojis, emojis)
  })

  it("keeps the first of two emojis that only differ by the variation selector", () => {
    const twins = Model.buildIndex(Model.parseIndex("emoji\t❤️\tred heart\t0\t1\theart\tlove\t\t\nemoji\t❤\tred heart\t0\t1\t\t\t\t\n").emojis)
    assert.equal(twins.byEmoji["❤"], 0)
  })

  it("leaves what only searching takes to the first search", () => {
    const fresh = Model.buildIndex(emojis)
    assert.deepEqual(Object.keys(fresh), ["emojis", "byEmoji", "byGroup"])
    assert.deepEqual(Model.search(fresh, "  ", []).list, [])
    assert.equal(fresh.words, undefined)
    assert.deepEqual(Model.search(fresh, "bow", []), Model.search(index, "bow", []))
    assert.equal(fresh.words.length, index.words.length)
  })
})

describe("indexWords", () => {
  it("maps each word to its emojis by field, and keeps the words sorted", () => {
    assert.deepEqual(index.vocab.bow, [[at["🙏"], "t", "bow"], [at["🙇"], "s", "bow"], [at["🙇"], "t", "bow"]])
    // The text each came from is the one tag or keyword, not the whole line.
    assert.deepEqual(index.vocab.thank, [[at["🙏"], "k", "thank you"]])
    assert.deepEqual(index.words, [...index.words].sort())
    assert.ok(index.words.includes("pt"))
  })

  it("groups the words by length, each with the letters it holds", () => {
    assert.deepEqual(index.byLength[3], index.words.filter((w) => w.length === 3))
    assert.ok(index.byLength[3].includes("bow"))
    assert.equal(index.masks.bow, Model.letterMask("bow"))
    assert.equal(Object.values(index.byLength).flat().length, index.words.length)
  })

  it("does it once", () => {
    const { vocab, words } = index
    assert.equal(Model.indexWords(index), index)
    assert.equal(index.vocab, vocab)
    assert.equal(index.words, words)
  })

  it("takes words named like what every object inherits as plain words", () => {
    const odd = Model.buildIndex(Model.parseIndex("emoji\t🧱\tbrick\t5\t1\t\tconstructor,__proto__,hasOwnProperty\t\t\n").emojis)
    Model.indexWords(odd)
    assert.deepEqual(odd.vocab.constructor, [[0, "t", "constructor"]])
    assert.deepEqual(odd.vocab.proto, [[0, "t", "__proto__"]])
    assert.deepEqual(Model.search(odd, "constructor", []).list.map((x) => x.i), [0])
    assert.deepEqual(Model.search(odd, "hasownproperty", []).list.map((x) => x.i), [0])
    assert.deepEqual(Model.search(index, "constructor", []).list, [])
  })
})

describe("addWords", () => {
  it("adds a word once per emoji and field", () => {
    const vocab = Object.create(null)
    Model.addWords(vocab, 0, "t", ["party", "party popper", "PARTY"])
    Model.addWords(vocab, 0, "k", ["party"])
    Model.addWords(vocab, 1, "t", ["party"])
    assert.deepEqual(vocab.party, [[0, "t", "party"], [0, "k", "party"], [1, "t", "party"]])
    assert.deepEqual(vocab.popper, [[0, "t", "party popper"]])
  })
})

describe("lowerBound", () => {
  it("returns the first word that does not come before the text", () => {
    const words = ["bow", "bug", "cafe", "party"]
    assert.equal(Model.lowerBound(words, "bu"), 1)
    assert.equal(Model.lowerBound(words, "cafe"), 2)
    assert.equal(Model.lowerBound(words, "a"), 0)
    assert.equal(Model.lowerBound(words, "zebra"), 4)
    assert.equal(Model.lowerBound([], "a"), 0)
  })
})

describe("editDistance", () => {
  it("counts edits, a swap of neighbours as one", () => {
    assert.equal(Model.editDistance("brithday", "birthday", 2), 1)
    assert.equal(Model.editDistance("cofee", "coffee", 1), 1)
    assert.equal(Model.editDistance("rocket", "pocket", 1), 1)
    assert.equal(Model.editDistance("party", "party", 1), 0)
  })

  it("gives up past the maximum", () => {
    assert.equal(Model.editDistance("party", "pretty", 1), 2)
    assert.equal(Model.editDistance("bug", "caterpillar", 2), 3)
    assert.equal(Model.editDistance("abcdef", "badcfe", 1), 2)
  })
})

describe("letterMask", () => {
  it("sets a bit per letter held, once however often it comes", () => {
    assert.equal(Model.letterMask("a"), 1)
    assert.equal(Model.letterMask("abba"), 3)
    assert.equal(Model.letterMask("z"), 1 << 25)
    assert.equal(Model.letterMask("party"), Model.letterMask("tyrap"))
    assert.equal(Model.letterMask(""), 0)
  })

  it("lets digits share bits past the letters", () => {
    assert.equal(Model.letterMask("0"), 1 << 26)
    assert.equal(Model.letterMask("6"), Model.letterMask("0"))
    assert.equal(Model.letterMask("5"), 1 << 31)
    assert.equal(Model.letterMask("100") & ((1 << 26) - 1), 0)
  })
})

describe("bitCount", () => {
  it("counts the bits set, the sign bit too", () => {
    assert.equal(Model.bitCount(0), 0)
    assert.equal(Model.bitCount(0b1011), 3)
    assert.equal(Model.bitCount(Model.letterMask("abcdefghijklmnopqrstuvwxyz")), 26)
    assert.equal(Model.bitCount(1 << 31), 1)
    assert.equal(Model.bitCount(-1), 32)
  })
})

describe("matchToken", () => {
  it("weighs a whole word by where it was found, the name first", () => {
    const party = Model.matchToken(index, "party")
    assert.deepEqual(party[at["🎉"]], { sc: 200, f: "n", word: "party", src: "party popper", kind: "exact" })
    assert.deepEqual(party[at["🥳"]], { sc: 160, f: "t", word: "party", src: "party", kind: "exact" })
  })

  it("reads a plural as its word, a little lower", () => {
    const bugs = Model.matchToken(index, "bugs")
    assert.equal(bugs[at["🐛"]].kind, "exact")
    assert.equal(bugs[at["🐛"]].sc, 195)
    assert.deepEqual(Object.keys(Model.matchToken(index, "bus")), [])
  })

  it("finds the words a token starts, fewer letters left counting more", () => {
    const cele = Model.matchToken(index, "cele")
    assert.equal(cele[at["🥳"]].kind, "prefix")
    assert.equal(cele[at["🥳"]].word, "celebrate")
    assert.ok(Math.abs(cele[at["🥳"]].sc - 42) < 1e-9)
    assert.deepEqual(Object.keys(Model.matchToken(index, "z")), [])
  })

  it("finds close spellings of longer words only", () => {
    const typo = Model.matchToken(index, "brithday")
    assert.equal(typo[at["🎉"]].kind, "close")
    assert.equal(typo[at["🎉"]].word, "birthday")
    assert.equal(typo[at["🎉"]].sc, 60 * 0.5)
    assert.deepEqual(Object.keys(Model.matchToken(index, "bgu")), [])
  })

  it("names the first word in sorted order when close spellings tie", () => {
    // Both one edit from "parti", in the same field: the shorter is looked
    // at first, the sorted first is the one named.
    const tied = Model.indexWords(Model.buildIndex(Model.parseIndex("emoji\t🎈\tballoon\t6\t1\t\tpart,pardi\t\t\n").emojis))
    const [hit] = Object.values(Model.matchToken(tied, "parti"))
    assert.equal(hit.kind, "close")
    assert.equal(hit.word, "pardi")
    // A better match still wins over the sorted first.
    const better = Model.indexWords(Model.buildIndex(Model.parseIndex("emoji\t🎈\tballoon\t6\t1\t\tparty,pardi\t\t\n").emojis))
    assert.equal(Object.values(Model.matchToken(better, "partys"))[0].word, "party")
  })

  it("scores every close spelling as comparing each word would", () => {
    // Every word of the index and three typos of each, against a pass over
    // all the words with the edit count alone: each emoji it reaches is
    // found, at no lower a score.
    const tokens = index.words.filter((w) => w.length >= 4).flatMap((w) => [w, w[1] + w[0] + w.slice(2), w.slice(0, -1), w.slice(0, 2) + "z" + w.slice(3)])
    assert.ok(tokens.length > 100)
    for (const token of tokens) {
      const max = token.length >= 8 ? 2 : 1
      const found = Model.matchToken(index, token)
      for (const w of index.words) {
        if (w.length < 4 || w === token || w.indexOf(token) === 0) continue
        const d = Model.editDistance(token, w, max)
        if (d > max) continue
        for (const [i, f] of index.vocab[w]) {
          assert.ok(Model.has(found, i), `${token} misses ${w}`)
          assert.ok(found[i].sc >= Model.WEIGHTS[f] * (0.5 - 0.1 * (d - 1)) - 1e-9, `${token} scores ${w} lower`)
        }
      }
    }
  })
})

describe("queryTokens", () => {
  it("leaves out the stop words unless nothing else was typed", () => {
    assert.deepEqual(Model.queryTokens("ship it"), ["ship"])
    assert.deepEqual(Model.queryTokens("to the"), ["to", "the"])
  })

  it("reads at most so many characters and words", () => {
    assert.deepEqual(Model.queryTokens("x".repeat(500)), ["x".repeat(Model.QUERY_MAX)])
    assert.deepEqual(Model.queryTokens("a1 b2 c3 d4 e5 f6 g7 h8"), ["a1", "b2", "c3", "d4", "e5", "f6"])
    assert.deepEqual(Model.queryTokens(null), [])
  })
})

describe("search", () => {
  it("puts the name as typed first, then names, aliases, tags and related words", () => {
    assert.deepEqual(found("party"), ["🎉", "🥳"])
    assert.deepEqual(found("rocket"), ["🚀"])
    assert.deepEqual(found("thanks"), ["🙏", "🙇"])
    assert.deepEqual(found("coffee"), ["☕"])
  })

  it("needs every word, and falls back to some of them when none has all", () => {
    assert.deepEqual(found("party face"), ["🥳"])
    const some = Model.search(index, "coffee rocket", [])
    assert.equal(some.partial, true)
    assert.deepEqual(some.list.map((x) => emojis[x.i].e), ["🚀", "☕"])
    const none = Model.search(index, "zzzz qqqq", [])
    assert.equal(none.partial, false)
    assert.deepEqual(none.list, [])
  })

  it("forgives a typo and finds the start of a word", () => {
    assert.deepEqual(found("brithday"), ["🥳", "🎉"])
    assert.deepEqual(found("cel"), ["🥳", "🎉"])
    assert.deepEqual(found("ship it"), ["🚀"])
  })

  it("moves the recently used up among equals, and counts the matches by group", () => {
    assert.deepEqual(found("birthday"), ["🥳", "🎉"])
    assert.deepEqual(found("birthday", ["🎉"]), ["🎉", "🥳"])
    assert.deepEqual(Model.search(index, "bow", []).counts, { 1: 2 })
    assert.deepEqual(Model.search(index, "party", []).counts, { 0: 1, 6: 1 })
  })

  it("explains the match of each emoji with its best word", () => {
    const [top] = Model.search(index, "celebrate", []).list
    assert.equal(emojis[top.i].e, "🥳")
    assert.equal(top.why.f, "t")
    assert.equal(top.why.src, "celebrate")
  })

  it("finds nothing without an index or a query, and at most so many", () => {
    assert.deepEqual(Model.search(null, "party", []).list, [])
    assert.deepEqual(Model.search(index, "   ", []), { list: [], tokens: [], partial: false, counts: {} })
    const many = Model.buildIndex(Array.from({ length: 400 }, (_, i) => ({ e: "x" + i, n: "thing " + i, g: "7", sg: 1, s: [], t: ["same"], k: [], sk: [] })))
    const result = Model.search(many, "same", [])
    assert.equal(result.list.length, Model.RESULTS_MAX)
    assert.deepEqual(result.list.slice(0, 3).map((x) => x.i), [0, 1, 2])
  })
})

describe("whyParts", () => {
  it("names the field the emoji matched in and the word", () => {
    assert.deepEqual(Model.whyParts(null), { tier: "", text: "" })
    assert.deepEqual(Model.whyParts({ f: "n", src: "party popper", word: "party", kind: "exact" }), { tier: "NAME", text: "" })
    assert.deepEqual(Model.whyParts({ f: "s", src: "tada", word: "tada", kind: "exact" }), { tier: "ALIAS", text: ":tada:" })
    assert.deepEqual(Model.whyParts({ f: "t", src: "celebrate", word: "celebrate", kind: "exact" }), { tier: "TAG", text: "celebrate" })
    assert.deepEqual(Model.whyParts({ f: "k", src: "thank you", word: "thank", kind: "prefix" }), { tier: "RELATED", text: "thank you" })
    assert.deepEqual(Model.whyParts({ f: "t", src: "birthday", word: "birthday", kind: "close" }), { tier: "CLOSE TO", text: "birthday" })
  })
})

describe("display", () => {
  it("shows the chosen skin tone only on emojis that have them", () => {
    assert.equal(Model.display(emojis[at["🙏"]], 0), "🙏")
    assert.equal(Model.display(emojis[at["🙏"]], 1), "🙏🏻")
    assert.equal(Model.display(emojis[at["🙏"]], 5), "🙏🏿")
    assert.equal(Model.display(emojis[at["🙏"]], 6), "🙏")
    assert.equal(Model.display(emojis[at["🚀"]], 3), "🚀")
    assert.equal(Model.display(null, 1), "")
  })
})

describe("aliasText", () => {
  it("writes the first alias between colons", () => {
    assert.equal(Model.aliasText(emojis[at["🎉"]]), ":tada:")
    assert.equal(Model.aliasText({ s: [] }), "")
    assert.equal(Model.aliasText(null), "")
  })
})

describe("categoryFor", () => {
  it("finds a category by its key, as text or a number", () => {
    assert.equal(Model.categoryFor("recent").label, "Recently used")
    assert.equal(Model.categoryFor(4).label, "Food & drink")
    assert.equal(Model.categoryFor("2"), null)
  })

  it("lists recently used and every group but the skin tone components", () => {
    assert.deepEqual(Model.CATEGORIES.map((c) => c.key), ["recent", "0", "1", "3", "4", "5", "6", "7", "8", "9"])
  })
})

describe("groupName", () => {
  it("names a group, nothing for one the bar does not show", () => {
    assert.equal(Model.groupName("6"), "Activities")
    assert.equal(Model.groupName("2"), "")
  })
})

describe("parseRecent", () => {
  it("keeps the emojis the index knows, each once, as the index writes them", () => {
    assert.deepEqual(Model.parseRecent(["🚀", "🏖", "👽", 42, null, "🚀", "🎉"], index), ["🚀", "🏖️", "🎉"])
  })

  it("keeps at most so many, and nothing from a setting that is not a list", () => {
    const many = Model.buildIndex(Array.from({ length: 40 }, (_, i) => ({ e: "e" + i, n: "n", g: "0", sg: 0, s: [], t: [], k: [], sk: [] })))
    assert.equal(Model.parseRecent(many.emojis.map((e) => e.e), many).length, Model.RECENT_MAX)
    assert.deepEqual(Model.parseRecent("🚀", index), [])
    assert.deepEqual(Model.parseRecent(null, null), [])
  })

  it("keeps what is stored while there is no index, so a copy then loses none of it", () => {
    assert.deepEqual(Model.parseRecent(["🚀", 42, "", "🏖️", "🏖", "👽", "🚀"], null), ["🚀", "🏖️", "👽"])
    // The copy the popup saves on top of it.
    assert.deepEqual(Model.addRecent(Model.parseRecent(["🚀", "👽"], null), "🎉", Model.RECENT_MAX), ["🎉", "🚀", "👽"])
    assert.equal(Model.parseRecent(Array.from({ length: 40 }, (_, i) => "e" + i), null).length, Model.RECENT_MAX)
  })
})

describe("addRecent", () => {
  it("puts the emoji first once and cuts the list", () => {
    assert.deepEqual(Model.addRecent(["🚀", "🏖️", "🎉"], "🎉", 24), ["🎉", "🚀", "🏖️"])
    assert.deepEqual(Model.addRecent(["🚀", "🏖️"], "🏖", 24), ["🏖", "🚀"])
    assert.deepEqual(Model.addRecent(["🚀", "🏖️", "🎉"], "☕", 2), ["☕", "🚀"])
    assert.deepEqual(Model.addRecent([], "☕", 24), ["☕"])
  })
})

describe("recentIndexes", () => {
  it("returns where each known emoji is, newest first", () => {
    assert.deepEqual(Model.recentIndexes(["🎉", "👽", "🏖"], index), [at["🎉"], at["🏖️"]])
    assert.deepEqual(Model.recentIndexes(["🎉"], null), [])
  })
})

describe("browseSections", () => {
  it("puts the recently used first, then each group in the bar's order", () => {
    const sections = Model.browseSections(index, ["🎉", "☕"])
    assert.deepEqual(sections.map((s) => s.key), ["recent", "0", "1", "3", "4", "5", "6", "9"])
    assert.deepEqual(sections[0], { key: "recent", title: "Recently used", items: [at["🎉"], at["☕"]] })
    assert.deepEqual(sections[1].items, [at["😀"], at["🥳"]])
  })

  it("leaves the recently used out until there are some, and has nothing without an index", () => {
    assert.equal(Model.browseSections(index, [])[0].key, "0")
    assert.deepEqual(Model.browseSections(null, ["🎉"]), [])
  })
})

describe("searchSections", () => {
  const party = Model.search(index, "party", [])

  it("lists every match, or those of the group narrowed to", () => {
    assert.deepEqual(Model.searchSections(party, index, ""), [{ key: "all", title: "Matches", items: [at["🎉"], at["🥳"]] }])
    assert.deepEqual(Model.searchSections(party, index, "6"), [{ key: "6", title: "Activities", items: [at["🎉"]] }])
    assert.deepEqual(Model.searchSections(party, index, "9")[0].items, [])
  })

  it("says when the matches only have some of the words", () => {
    assert.equal(Model.searchSections(Model.search(index, "coffee rocket", []), index, "")[0].title, "Matches for some of the words")
    assert.deepEqual(Model.searchSections(null, index, ""), [{ key: "all", title: "Matches", items: [] }])
  })
})

describe("layoutRows", () => {
  const layout = Model.layoutRows([
    { key: "recent", title: "Recently used", items: [10, 11, 12] },
    { key: "0", title: "Smileys & emotion", items: [0, 1, 2, 3, 4] },
  ], 2)

  it("puts a header over each section and its emojis so many to a row", () => {
    assert.deepEqual(layout.rows.map((r) => [r.kind, r.key, r.start, r.items]), [
      ["header", "recent", 0, []],
      ["cells", "recent", 0, [10, 11]],
      ["cells", "recent", 2, [12]],
      ["header", "0", 3, []],
      ["cells", "0", 3, [0, 1]],
      ["cells", "0", 5, [2, 3]],
      ["cells", "0", 7, [4]],
    ])
    assert.equal(layout.rows[3].count, 5)
    assert.equal(layout.rows[3].title, "Smileys & emotion")
  })

  it("lists the emojis in cursor order, the row of each, and where each section starts", () => {
    assert.deepEqual(layout.items, [10, 11, 12, 0, 1, 2, 3, 4])
    assert.deepEqual(layout.rowOf, [1, 1, 2, 4, 4, 5, 5, 6])
    assert.deepEqual(layout.headerRow, { recent: 0, 0: 3 })
    assert.deepEqual(layout.sectionStart, { recent: 0, 0: 3 })
  })

  it("takes at least one column, and draws nothing for no sections", () => {
    assert.equal(Model.layoutRows([{ key: "a", title: "A", items: [1, 2] }], 0).rows.length, 3)
    assert.deepEqual(Model.layoutRows([], 8), { rows: [], items: [], rowOf: [], headerRow: {}, sectionStart: {} })
  })
})

describe("moveCursor", () => {
  const layout = Model.layoutRows([
    { key: "recent", title: "Recently used", items: [10, 11, 12] },
    { key: "0", title: "Smileys & emotion", items: [0, 1, 2, 3, 4] },
  ], 2)

  it("walks left and right in order, stopping at the ends", () => {
    assert.equal(Model.moveCursor(layout, 1, 1, 0), 2)
    assert.equal(Model.moveCursor(layout, 2, 1, 0), 3)
    assert.equal(Model.moveCursor(layout, 0, -1, 0), 0)
    assert.equal(Model.moveCursor(layout, 7, 1, 0), 7)
  })

  it("goes up and down a column over the section headers, to the end of a shorter row", () => {
    assert.equal(Model.moveCursor(layout, 1, 0, 1), 2)
    assert.equal(Model.moveCursor(layout, 2, 0, 1), 3)
    assert.equal(Model.moveCursor(layout, 4, 0, -1), 2)
    assert.equal(Model.moveCursor(layout, 6, 0, 1), 7)
    assert.equal(Model.moveCursor(layout, 3, 0, -1), 2)
  })

  it("stays at the first and last rows, and starts over from a position it does not know", () => {
    assert.equal(Model.moveCursor(layout, 0, 0, -1), 0)
    assert.equal(Model.moveCursor(layout, 7, 0, 1), 7)
    assert.equal(Model.moveCursor(layout, 4, 0, 0), 4)
    assert.equal(Model.moveCursor(layout, -1, 1, 0), 0)
    assert.equal(Model.moveCursor(layout, 99, 0, 1), 0)
    assert.equal(Model.moveCursor(Model.layoutRows([], 2), 0, 1, 0), 0)
  })
})

describe("sectionAt", () => {
  const layout = Model.layoutRows([{ key: "recent", title: "R", items: [1] }, { key: "5", title: "T", items: [2, 3] }], 1)

  it("names the section of a row, keeping inside the grid", () => {
    assert.equal(Model.sectionAt(layout, 0), "recent")
    assert.equal(Model.sectionAt(layout, 3), "5")
    assert.equal(Model.sectionAt(layout, 40), "5")
    assert.equal(Model.sectionAt(layout, -3), "recent")
    assert.equal(Model.sectionAt(Model.layoutRows([], 1), 0), "")
  })
})

describe("wheelRows", () => {
  it("turns a notch into the wheel step, up positive", () => {
    assert.deepEqual(Model.wheelRows(0, 120, 1), { rows: 1, carry: 0 })
    assert.deepEqual(Model.wheelRows(0, -240, 1), { rows: -2, carry: 0 })
    assert.deepEqual(Model.wheelRows(0, 120, 3), { rows: 3, carry: 0 })
  })

  it("adds a touchpad's small deltas up to whole rows", () => {
    let step = Model.wheelRows(0, -50, 1)
    assert.deepEqual(step, { rows: 0, carry: -50 })
    step = Model.wheelRows(step.carry, -80, 1)
    assert.deepEqual(step, { rows: -1, carry: -10 })
    // Turning back spends what was carried first.
    assert.deepEqual(Model.wheelRows(-10, 20, 1), { rows: 0, carry: 10 })
  })

  it("treats a missing step or delta as nothing", () => {
    assert.deepEqual(Model.wheelRows(undefined, null, 0), { rows: 0, carry: 0 })
    assert.deepEqual(Model.wheelRows(0, 120, 0), { rows: 1, carry: 0 })
  })
})

describe("steppedRow", () => {
  // Rows: 0 header, 1 to 2 emojis, 3 header, 4 to 6 emojis.
  const layout = Model.layoutRows([{ key: "recent", title: "R", items: [1, 2, 3] }, { key: "5", title: "T", items: [4, 5, 6, 7, 8] }], 2)

  it("moves by whole rows from the row on top, headers counting as rows", () => {
    assert.equal(Model.steppedRow(layout, 0, 0, 24, 1), 1)
    assert.equal(Model.steppedRow(layout, 2, 0, 46, 1), 3)
    assert.equal(Model.steppedRow(layout, 4, 0, 46, -2), 2)
  })

  it("counts a row more than half scrolled out as passed", () => {
    assert.equal(Model.steppedRow(layout, 1, 40, 46, 1), 3)
    assert.equal(Model.steppedRow(layout, 1, 40, 46, -1), 1)
    assert.equal(Model.steppedRow(layout, 1, 23, 46, 1), 2)
    assert.equal(Model.steppedRow(layout, 1, 23, 46, -1), 0)
  })

  it("stays inside the grid", () => {
    assert.equal(Model.steppedRow(layout, 5, 0, 46, 10), 6)
    assert.equal(Model.steppedRow(layout, 6, 40, 46, 1), 6)
    assert.equal(Model.steppedRow(layout, 1, 0, 46, -5), 0)
    assert.equal(Model.steppedRow(layout, -1, 0, 0, 1), 1)
  })

  it("leaves a row without a height on top as it is", () => {
    assert.equal(Model.steppedRow(layout, 2, 30, 0, 1), 3)
  })

  it("has no row for an empty grid", () => {
    assert.equal(Model.steppedRow(Model.layoutRows([], 2), 0, 0, 0, 1), -1)
  })
})

describe("cardLabel", () => {
  it("names the top hit, the last copied and anything else", () => {
    assert.equal(Model.cardLabel(true, 0, "all"), "TOP HIT")
    assert.equal(Model.cardLabel(true, 3, "all"), "SELECTED")
    assert.equal(Model.cardLabel(false, 0, "recent"), "LAST COPIED")
    assert.equal(Model.cardLabel(false, 0, "0"), "SELECTED")
    assert.equal(Model.cardLabel(false, 2, "recent"), "SELECTED")
  })
})

describe("cardDetail", () => {
  it("says why the emoji matched, then its alias", () => {
    const [top] = Model.search(index, "celebrate", []).list
    assert.deepEqual(Model.cardDetail(emojis[top.i], top.why), { tier: "TAG", text: "celebrate · :partying_face:" })
    const [typo] = Model.search(index, "brithday", []).list
    assert.deepEqual(Model.cardDetail(emojis[typo.i], typo.why), { tier: "CLOSE TO", text: "birthday · :partying_face:" })
  })

  it("shows an alias match once", () => {
    const [top] = Model.search(index, "tada", []).list
    assert.deepEqual(Model.cardDetail(emojis[top.i], top.why), { tier: "ALIAS", text: ":tada:" })
  })

  it("shows the alias and the group when the name matched or nothing was typed", () => {
    const [top] = Model.search(index, "rocket", []).list
    assert.deepEqual(Model.cardDetail(emojis[top.i], top.why), { tier: "", text: ":rocket: · Travel & places" })
    assert.deepEqual(Model.cardDetail(emojis[at["☕"]], null), { tier: "", text: ":coffee: · Food & drink" })
    assert.deepEqual(Model.cardDetail({ e: "🫠", n: "melting face", g: "0", s: [], t: [], k: [], sk: [] }, null), { tier: "", text: "Smileys & emotion" })
    assert.deepEqual(Model.cardDetail({ e: "🫠", n: "melting face", g: "0", s: [], t: ["melt"], k: [], sk: [] }, { f: "t", src: "melt", word: "melt", kind: "exact" }), { tier: "TAG", text: "melt" })
  })
})

describe("stateTitle", () => {
  it("names the download, the missing tool or the failure", () => {
    assert.equal(Model.stateTitle(null, false), "Getting the emoji data")
    assert.equal(Model.stateTitle(snapshot, true), "Getting the emoji data")
    assert.equal(Model.stateTitle(Model.parseIndex("state\tmissing\nmissing\tjq"), false), "jq is not installed")
    assert.equal(Model.stateTitle(Model.parseIndex("state\tmissing\nmissing\tcurl"), false), "curl is not installed")
    assert.equal(Model.stateTitle(Model.parseIndex("state\terror\nerror\tno"), false), "Emoji data unavailable")
  })
})

describe("stateDetail", () => {
  it("says where the data goes, what to install, or what went wrong", () => {
    assert.match(Model.stateDetail(null, false), /~\/\.cache\/joamag-emoji/)
    assert.equal(Model.stateDetail(Model.parseIndex("state\tmissing\nmissing\tjq"), false), "Install jq to build the emoji index the first time.")
    assert.equal(Model.stateDetail(Model.parseIndex("state\terror\nerror\tcould not download data.json"), false), "could not download data.json. Press r to try again.")
    assert.equal(Model.stateDetail(Model.parseIndex(""), false), "emoji.sh returned no data. Press r to try again.")
  })
})

describe("emptyText", () => {
  it("quotes what was typed and suggests words for an occasion", () => {
    assert.equal(Model.emptyText("  zzz "), "Nothing matches “zzz”. Try a word for the occasion, like thanks, coffee or launch.")
  })
})

describe("tooltip", () => {
  it("adds the keys while the widget has them", () => {
    assert.equal(Model.tooltip(true), "Emojis · Super + Ctrl + E")
    assert.equal(Model.tooltip(false), "Emojis")
  })
})

describe("toneTooltip", () => {
  it("names the tone, the default for one it does not know", () => {
    assert.equal(Model.toneTooltip(3), "Skin tone: Medium. Click for the next.")
    assert.equal(Model.toneTooltip(9), "Skin tone: Default. Click for the next.")
    assert.equal(Model.TONE_HANDS.length, Model.TONE_NAMES.length)
  })
})

describe("actionError", () => {
  it("returns the message of the first error line, nothing on success", () => {
    assert.equal(Model.actionError(""), "")
    assert.equal(Model.actionError("error\twl-copy is not installed\n"), "wl-copy is not installed")
    assert.equal(Model.actionError("error\n"), "emoji.sh failed")
    assert.equal(Model.actionError(null), "")
  })

  it("fails a run that was killed or ended with a status of its own, whatever it printed", () => {
    assert.equal(Model.actionError("", 0, 0), "")
    assert.equal(Model.actionError("", 0, Model.CRASH_EXIT), "emoji.sh stopped before it was done")
    assert.equal(Model.actionError("", 1, 0), "emoji.sh failed with status 1")
    assert.equal(Model.actionError("", 137, 0), "emoji.sh failed with status 137")
    // The script's own message says more.
    assert.equal(Model.actionError("error\tcannot write x\n", 1, Model.CRASH_EXIT), "cannot write x")
  })
})

describe("emoji.sh", () => {
  const SCRIPT = fs.readFileSync(path.join(pluginDir("joamag.emoji"), "emoji.sh"), "utf8")
  const pinned = (name) => SCRIPT.match(new RegExp(`^${name}=(\\S+)$`, "m"))[1]
  const INDEX_NAME = `index-${pinned("EMOJIBASE")}-${pinned("EMOJILIB")}.tsv`

  // A stand-in for curl that serves the fixtures at the pinned addresses,
  // logging each address and its options, and stand-ins for sha256sum that
  // answer each download's pinned sum, as the real files would.
  function fakes(t, { curl = null } = {}) {
    const dir = tmpdir(t)
    const cache = path.join(dir, "cache")
    fakeCommand(dir, "curl", curl || `
printf '%s\\n' "$*" >> "$FAKE_LOG"
out=""
while (( $# )); do
  [[ $1 == -o ]] && { out=$2; shift; }
  url=$1
  shift
done
case "$url" in
  */en/data.json) cp "${fixturePath("emojibase-data.json")}" "$out" ;;
  */en/shortcodes/github.json) cp "${fixturePath("emojibase-github.json")}" "$out" ;;
  */dist/emoji-en-US.json) cp "${fixturePath("emojilib.json")}" "$out" ;;
  *) exit 22 ;;
esac`)
    fakeCommand(dir, "sha256sum", `
case "$2" in
  */data.json) printf '%s  %s\\n' "${pinned("DATA_SHA")}" "$2" ;;
  */aliases.json) printf '%s  %s\\n' "${pinned("ALIASES_SHA")}" "$2" ;;
  */keywords.json) printf '%s  %s\\n' "${pinned("KEYWORDS_SHA")}" "$2" ;;
esac`)
    const env = { FAKE_LOG: path.join(dir, "log"), XDG_CACHE_HOME: cache }
    const log = () => (fs.existsSync(env.FAKE_LOG) ? fs.readFileSync(env.FAKE_LOG, "utf8").trim().split("\n") : [])
    const cached = () => (fs.existsSync(path.join(cache, "joamag-emoji")) ? fs.readdirSync(path.join(cache, "joamag-emoji")).sort() : [])
    return { dir, cache, env, log, cached }
  }

  // A PATH holding nothing but what the script needs, plus the given fakes,
  // so a tool can be left out whatever the machine has installed.
  function hermeticBin(t, tools) {
    const dir = tmpdir(t)
    for (const tool of ["cat", "cp", "dirname", "mkdir", "mktemp", "mv", "rm", "sed", "tr"].concat(tools)) {
      const real = process.env.PATH.split(":").map((d) => path.join(d, tool)).find((f) => fs.existsSync(f))
      fs.symlinkSync(real, path.join(dir, tool))
    }
    return dir
  }

  it("prints its usage and fails for an unknown action", () => {
    const result = runScript("joamag.emoji", "emoji.sh", ["paste"])
    assert.equal(result.status, 1)
    assert.match(result.stderr, /^Usage: emoji\.sh index/)
    assert.equal(result.stdout, "")
  })

  describe("index", () => {
    it("builds the index from the pinned downloads, in Unicode's order", (t) => {
      const f = fakes(t)
      const result = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env })
      assert.equal(result.status, 0)
      assert.equal(result.stderr, "")
      // Every line ends with its skins, empty for most, so only the last line break goes.
      const lines = result.stdout.replace(/\n$/, "").split("\n")
      assert.equal(lines[0], "state\tok")
      assert.deepEqual(lines.slice(1).map((l) => l.split("\t")[1]), ["😀", "🤝", "🙏", "☕", "🏖️", "🎉", "🇵🇹", "🚀"])
      assert.equal(lines[3], "emoji\t🙏\tfolded hands\t1\t20\tpray\tappreciate,ask,beg,blessed,bow,cmon,five,folded,gesture,hand,high,please,pray,thanks,thx\tfolded_hands,please,hope,wish,namaste,highfive,pray,thank you,thanks,appreciate,ask,body,bow,five,gesture,hand,high,person,prayer,pressed,together\t🙏🏻,🙏🏼,🙏🏽,🙏🏾,🙏🏿")
      assert.ok(lines.every((l, i) => i === 0 || l.split("\t").length === 9))
      // What the widget reads of it.
      const parsed = Model.parseIndex(result.stdout)
      assert.equal(parsed.state, "ok")
      assert.equal(parsed.emojis.length, 8)
    })

    it("cleans the separators out of every word and keeps the five single skin tones only", (t) => {
      const f = fakes(t)
      const lines = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env }).stdout.replace(/\n$/, "").split("\n")
      const rocket = lines.find((l) => l.startsWith("emoji\t🚀")).split("\t")
      assert.equal(rocket[2], "rocket  ship")
      assert.equal(rocket[6], "launch,space ship,line break")
      // emojilib keys 🏖 without the selector the data has.
      assert.match(lines.find((l) => l.startsWith("emoji\t🏖️")).split("\t")[7], /^beach_with_umbrella,/)
      assert.equal(lines.find((l) => l.startsWith("emoji\t🤝")).split("\t")[8], "🤝🏻,🤝🏼,🤝🏽,🤝🏾,🤝🏿")
      assert.equal(lines.find((l) => l.startsWith("emoji\t🇵🇹")).split("\t")[8], "")
    })

    it("downloads over HTTPS only, from the pinned addresses, a bounded size each", (t) => {
      const f = fakes(t)
      runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env })
      const calls = f.log()
      assert.equal(calls.length, 3)
      assert.ok(calls.every((c) => c.includes("--proto =https") && c.includes("--max-filesize 4000000")))
      assert.deepEqual(calls.map((c) => c.split(" ").pop()), [pinned("DATA_URL"), pinned("ALIASES_URL"), pinned("KEYWORDS_URL")].map((u) => u.replace("$CDN", pinned("CDN")).replace("$EMOJIBASE", pinned("EMOJIBASE")).replace("$EMOJILIB", pinned("EMOJILIB"))))
    })

    it("builds once, then reads the cache, and drops the index of older pins", (t) => {
      const f = fakes(t)
      fs.mkdirSync(path.join(f.cache, "joamag-emoji"), { recursive: true })
      fs.writeFileSync(path.join(f.cache, "joamag-emoji", "index-emojibase-data@17.0.0-emojilib@4.0.3.tsv"), "emoji\t🦖\told\t3\t1\t\t\t\t\n")
      const first = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env })
      assert.deepEqual(f.cached(), [INDEX_NAME])
      const second = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env })
      assert.equal(second.stdout, first.stdout)
      assert.equal(f.log().length, 3)
    })

    it("refuses a download that does not match its pinned checksum, and keeps nothing", (t) => {
      const f = fakes(t)
      fs.rmSync(path.join(f.dir, "sha256sum"))
      const result = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env })
      assert.equal(result.stdout, `state\terror\nerror\t${pinned("EMOJIBASE")}/en/data.json does not match its pinned checksum\n`)
      assert.deepEqual(f.cached(), [])
    })

    it("reports a download that fails, with what curl said", (t) => {
      const f = fakes(t, { curl: "echo 'curl: (6) Could not resolve host: cdn.jsdelivr.net' >&2; exit 6" })
      const result = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env })
      assert.equal(result.stdout, `state\terror\nerror\tcould not download ${pinned("EMOJIBASE")}/en/data.json: curl: (6) Could not resolve host: cdn.jsdelivr.net\n`)
      assert.deepEqual(f.cached(), [])
    })

    it("reports data it cannot read, and data with no emojis", (t) => {
      const garbled = fakes(t, { curl: `while (( $# )); do [[ $1 == -o ]] && { out=$2; shift; }; shift; done; printf '{"not": "a list"' >"$out"` })
      const result = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: garbled.dir, env: garbled.env })
      assert.match(result.stdout, /^state\terror\nerror\tcould not read the emoji data: jq: /)
      assert.deepEqual(garbled.cached(), [])

      const empty = fakes(t, { curl: `while (( $# )); do [[ $1 == -o ]] && { out=$2; shift; }; shift; done; printf '[]' >"$out"` })
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["index"], { bin: empty.dir, env: empty.env }).stdout, "state\terror\nerror\tthe emoji data has no emojis\n")
    })

    it("reports a cache it cannot write to", (t) => {
      const f = fakes(t)
      fs.writeFileSync(f.cache, "a file where the cache folder goes")
      const result = runScript("joamag.emoji", "emoji.sh", ["index"], { bin: f.dir, env: f.env })
      assert.equal(result.stdout, `state\terror\nerror\tcannot write to ${f.cache}/joamag-emoji\n`)
    })

    it("names the tool that is missing to build the index", (t) => {
      const noCurl = runScript("joamag.emoji", "emoji.sh", ["index"], { path: hermeticBin(t, ["jq"]), env: { XDG_CACHE_HOME: tmpdir(t) } })
      assert.equal(noCurl.stdout, "state\tmissing\nmissing\tcurl\n")
      const bin = hermeticBin(t, [])
      fakeCommand(bin, "curl", "exit 0")
      const noJq = runScript("joamag.emoji", "emoji.sh", ["index"], { path: bin, env: { XDG_CACHE_HOME: tmpdir(t) } })
      assert.equal(noJq.stdout, "state\tmissing\nmissing\tjq\n")
    })

    it("needs no tool once the index is cached", (t) => {
      const cache = tmpdir(t)
      fs.mkdirSync(path.join(cache, "joamag-emoji"))
      fs.writeFileSync(path.join(cache, "joamag-emoji", INDEX_NAME), "emoji\t🎉\tparty popper\t6\t60\ttada\tparty\t\t\n")
      const result = runScript("joamag.emoji", "emoji.sh", ["index"], { path: hermeticBin(t, []), env: { XDG_CACHE_HOME: cache } })
      assert.equal(result.stdout, "state\tok\nemoji\t🎉\tparty popper\t6\t60\ttada\tparty\t\t\n")
    })
  })

  describe("copy", () => {
    function fakeWlCopy(t, body = 'printf \'%s|%s\\n\' "$*" "$(cat)" >> "$FAKE_LOG"') {
      const dir = tmpdir(t)
      fakeCommand(dir, "wl-copy", body)
      return { dir, env: { FAKE_LOG: path.join(dir, "log") } }
    }

    it("puts the emoji on the clipboard as plain text", (t) => {
      const f = fakeWlCopy(t)
      for (const emoji of ["🎉", "🙏🏽", "👩🏻‍❤️‍💋‍👨🏿", "🏖️"]) {
        const result = runScript("joamag.emoji", "emoji.sh", ["copy", emoji], { bin: f.dir, env: f.env })
        assert.equal(result.status, 0)
        assert.equal(result.stdout, "")
      }
      assert.deepEqual(fs.readFileSync(f.env.FAKE_LOG, "utf8").trim().split("\n"), [
        "--type text/plain;charset=utf-8|🎉",
        "--type text/plain;charset=utf-8|🙏🏽",
        "--type text/plain;charset=utf-8|👩🏻‍❤️‍💋‍👨🏿",
        "--type text/plain;charset=utf-8|🏖️",
      ])
    })

    it("refuses anything that is not one short run of characters", (t) => {
      const f = fakeWlCopy(t)
      const copy = (text) => runScript("joamag.emoji", "emoji.sh", ["copy", text], { bin: f.dir, env: f.env }).stdout
      assert.equal(copy(""), "error\temoji required\n")
      assert.equal(copy("🎉\n$(id)"), "error\temoji has control characters\n")
      assert.equal(copy("🎉\t"), "error\temoji has control characters\n")
      assert.equal(copy("🎉".repeat(17)), "error\temoji too long\n")
      assert.equal(copy("🎉".repeat(16)), "")
      assert.equal(fs.readFileSync(f.env.FAKE_LOG, "utf8").trim().split("\n").length, 1)
    })

    it("reports wl-copy missing or failing", (t) => {
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["copy", "🎉"], { path: hermeticBin(t, []) }).stdout, "error\twl-copy is not installed\n")
      const f = fakeWlCopy(t, "echo 'Failed to connect to a Wayland server' >&2; exit 1")
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["copy", "🎉"], { bin: f.dir, env: f.env }).stdout, "error\tcould not copy: Failed to connect to a Wayland server\n")
    })
  })

  describe("keys", () => {
    const BEGIN = "-- joamag.emoji: Super + Ctrl + E opens the Emoji widget (its Super + Ctrl + E setting adds and removes these lines)"

    function setup(t) {
      const dir = tmpdir(t)
      const config = path.join(dir, "config")
      fakeCommand(dir, "hyprctl", 'printf \'%s\\n\' "$*" >> "$FAKE_LOG"')
      const env = { FAKE_LOG: path.join(dir, "log"), XDG_CONFIG_HOME: config }
      const bindings = path.join(config, "hypr", "bindings.lua")
      const reloads = () => (fs.existsSync(env.FAKE_LOG) ? fs.readFileSync(env.FAKE_LOG, "utf8").trim().split("\n").length : 0)
      return { dir, env, bindings, reloads }
    }

    // A Lua to read the bindings with, as Hyprland does; the tests that need
    // one are skipped without it.
    const lua = ["lua", "lua5.4", "luajit"].find((command) => spawnSync("sh", ["-c", `command -v ${command}`]).status === 0)

    // What Hyprland would bind: the file run under a stand-in for o.rebind.
    function rebinds(file) {
      const code = `o = {}; function o.rebind(k, d, c) print(k .. "|" .. d .. "|" .. c) end; dofile(${JSON.stringify(file)})`
      return spawnSync(lua, ["-e", code], { encoding: "utf8" }).stdout.trim().split("\n")
    }

    // This checkout's emoji.sh as the command names it, quoted for bash the
    // way %q quotes it, so a checkout path with spaces reads right too; and
    // that again inside a Lua string.
    const script = path.join(pluginDir("joamag.emoji"), "emoji.sh")
    // In the locale the script runs in, which spells other characters its own way.
    const shellQuoted = spawnSync("bash", ["-c", 'printf %q "$1"', "_", script], { encoding: "utf8", env: { PATH: process.env.PATH, LANG: "C" } }).stdout
    const luaQuoted = shellQuoted.replace(/\\/g, "\\\\").replace(/"/g, '\\"')

    it("adds the block after the user's own lines and has Hyprland read it", (t) => {
      const s = setup(t)
      const mine = '-- my bindings\no.rebind("SUPER + W", "Close", "close-window")\n'
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      fs.writeFileSync(s.bindings, mine)
      const result = runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.equal(result.stdout, "")
      assert.equal(fs.readFileSync(s.bindings, "utf8"), mine + "\n" + [BEGIN, `o.rebind("SUPER + CTRL + E", "Emojis", "${luaQuoted} toggle")`, "-- joamag.emoji: end", ""].join("\n"))
      assert.equal(s.reloads(), 1)
    })

    it("reads as Lua that rebinds the keys to this script's toggle", (t) => {
      if (!lua) {
        t.skip("needs lua")
        return
      }
      const s = setup(t)
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      fs.writeFileSync(s.bindings, 'o.rebind("SUPER + W", "Close", "close-window")\n')
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.deepEqual(rebinds(s.bindings), ["SUPER + W|Close|close-window", `SUPER + CTRL + E|Emojis|${shellQuoted} toggle`])
    })

    it("writes through a linked bindings file, keeping the link and the file's mode", (t) => {
      const s = setup(t)
      const real = path.join(tmpdir(t), "dotfiles", "bindings.lua")
      fs.mkdirSync(path.dirname(real), { recursive: true })
      fs.writeFileSync(real, "-- mine\n", { mode: 0o640 })
      fs.chmodSync(real, 0o640)
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      fs.symlinkSync(real, s.bindings)
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.equal(fs.lstatSync(s.bindings).isSymbolicLink(), true)
      assert.match(fs.readFileSync(real, "utf8"), /^-- mine\n\n-- joamag\.emoji: Super/)
      assert.equal(fs.statSync(real).mode & 0o777, 0o640)
      // Nothing left beside it.
      assert.deepEqual(fs.readdirSync(path.dirname(real)), ["bindings.lua"])
    })

    it("gives a new bindings file the mode the umask leaves, a read-only one too", (t) => {
      const s = setup(t)
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.equal(fs.statSync(s.bindings).mode & 0o777, 0o666 & ~process.umask())
      // With a umask that leaves no write bit, the text still goes in; the
      // folder is there already, as a umask like that would make it read-only.
      const r = setup(t)
      fs.mkdirSync(path.dirname(r.bindings), { recursive: true })
      const result = spawnSync("bash", ["-c", 'umask 0222; exec "$0" keys on', script], { encoding: "utf8", env: { HOME: process.env.HOME, PATH: `${r.dir}:/usr/bin:/bin`, LANG: "C", ...r.env } })
      assert.equal(result.stdout, "")
      assert.equal(fs.statSync(r.bindings).mode & 0o777, 0o444)
      assert.match(fs.readFileSync(r.bindings, "utf8"), /^-- joamag\.emoji: Super/)
    })

    it("never replaces bindings it cannot read", (t) => {
      const s = setup(t)
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      fs.writeFileSync(s.bindings, "-- my bindings\n")
      fs.chmodSync(s.bindings, 0o000)
      try {
        for (const state of ["on", "off"]) {
          assert.equal(runScript("joamag.emoji", "emoji.sh", ["keys", state], { bin: s.dir, env: s.env }).stdout, `error\tcannot read ${s.bindings}\n`)
        }
      } finally {
        fs.chmodSync(s.bindings, 0o644)
      }
      assert.equal(fs.readFileSync(s.bindings, "utf8"), "-- my bindings\n")
      assert.deepEqual(fs.readdirSync(path.dirname(s.bindings)), ["bindings.lua"])
      assert.equal(s.reloads(), 0)
    })

    it("never takes out the lines after a block that lost its end line", (t) => {
      const s = setup(t)
      // The end line deleted by hand, the user's own lines after it.
      const broken = ["-- my bindings", BEGIN, 'o.rebind("SUPER + CTRL + E", "Emojis", "/old/emoji.sh toggle")', 'o.bind("SUPER + K", "Keep me", "keep")', ""].join("\n")
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      fs.writeFileSync(s.bindings, broken)
      for (const state of ["on", "off"]) {
        assert.equal(runScript("joamag.emoji", "emoji.sh", ["keys", state], { bin: s.dir, env: s.env }).stdout, `error\t${s.bindings} has the widget's lines without their end line\n`)
      }
      assert.equal(fs.readFileSync(s.bindings, "utf8"), broken)
      assert.equal(s.reloads(), 0)
    })

    it("reports a folder where the bindings file should be, and puts nothing in it", (t) => {
      const s = setup(t)
      fs.mkdirSync(s.bindings, { recursive: true })
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env }).stdout, `error\tcannot write ${s.bindings}\n`)
      assert.deepEqual(fs.readdirSync(s.bindings), [])
      assert.deepEqual(fs.readdirSync(path.dirname(s.bindings)), ["bindings.lua"])
      assert.equal(s.reloads(), 0)
    })

    it("leaves the bindings as they were when the new ones cannot be written", (t) => {
      const s = setup(t)
      const mine = "-- my bindings\n"
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      fs.writeFileSync(s.bindings, mine)
      // The file can be written, its folder cannot: the old way would have
      // cut it open in place.
      fs.chmodSync(path.dirname(s.bindings), 0o555)
      try {
        const result = runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
        assert.equal(result.stdout, `error\tcannot write ${s.bindings}\n`)
        assert.equal(fs.readFileSync(s.bindings, "utf8"), mine)
        assert.deepEqual(fs.readdirSync(path.dirname(s.bindings)), ["bindings.lua"])
        assert.equal(s.reloads(), 0)
      } finally {
        fs.chmodSync(path.dirname(s.bindings), 0o755)
      }
    })

    it("changes nothing when the block is already there", (t) => {
      const s = setup(t)
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      const before = fs.readFileSync(s.bindings, "utf8")
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.equal(fs.readFileSync(s.bindings, "utf8"), before)
      assert.equal(s.reloads(), 1)
    })

    it("changes the block where it is, above another widget's", (t) => {
      const s = setup(t)
      const mine = "-- my bindings\n"
      // The Files widget's block, added after this one.
      const theirs = ["-- joamag.files: the file manager keys open the Files widget", 'o.rebind("SUPER + SHIFT + F", "File manager", "files.sh open")', "-- joamag.files: end", ""].join("\n")
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      // This widget's block, from a folder it was in before.
      fs.writeFileSync(s.bindings, mine + "\n" + [BEGIN, 'o.rebind("SUPER + CTRL + E", "Emojis", "/old/emoji.sh toggle")', "-- joamag.emoji: end", ""].join("\n") + "\n" + theirs)
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.equal(fs.readFileSync(s.bindings, "utf8"), mine + "\n" + [BEGIN, `o.rebind("SUPER + CTRL + E", "Emojis", "${luaQuoted} toggle")`, "-- joamag.emoji: end", ""].join("\n") + "\n" + theirs)
      // At the next start it stays where it is, the file as it was.
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.equal(s.reloads(), 1)
    })

    it("folds a block that is there twice into the first one", (t) => {
      const s = setup(t)
      const block = (command) => [BEGIN, `o.rebind("SUPER + CTRL + E", "Emojis", "${command} toggle")`, "-- joamag.emoji: end"].join("\n")
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      // Pasted in again further down.
      fs.writeFileSync(s.bindings, ["-- my bindings", block("/old/emoji.sh"), "-- more of mine", block("/old/emoji.sh"), ""].join("\n"))
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      assert.equal(fs.readFileSync(s.bindings, "utf8"), ["-- my bindings", block(luaQuoted), "-- more of mine", ""].join("\n"))
    })

    it("keeps the backslashes of an odd plugin folder's block where it is", (t) => {
      const s = setup(t)
      const odd = path.join(tmpdir(t), 'my "emoji" $widget')
      fs.mkdirSync(odd)
      fs.copyFileSync(path.join(pluginDir("joamag.emoji"), "emoji.sh"), path.join(odd, "emoji.sh"))
      fs.chmodSync(path.join(odd, "emoji.sh"), 0o755)
      const run = () => spawnSync(path.join(odd, "emoji.sh"), ["keys", "on"], { env: { HOME: process.env.HOME, PATH: `${s.dir}:/usr/bin:/bin`, ...s.env } })
      run()
      fs.appendFileSync(s.bindings, "\n-- joamag.files: begin\n-- joamag.files: end\n")
      const before = fs.readFileSync(s.bindings, "utf8")
      assert.match(before, /\\\\/)
      run()
      assert.equal(fs.readFileSync(s.bindings, "utf8"), before)
      assert.equal(s.reloads(), 1)
    })

    it("takes the block out and leaves the user's lines as they were, the blank line before it too", (t) => {
      const s = setup(t)
      const mine = "-- my bindings\n"
      fs.mkdirSync(path.dirname(s.bindings), { recursive: true })
      fs.writeFileSync(s.bindings, mine)
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      fs.appendFileSync(s.bindings, "-- added later\n")
      runScript("joamag.emoji", "emoji.sh", ["keys", "off"], { bin: s.dir, env: s.env })
      // The blank line that went in with the block stays once lines follow it.
      assert.equal(fs.readFileSync(s.bindings, "utf8"), mine + "\n-- added later\n")
      runScript("joamag.emoji", "emoji.sh", ["keys", "off"], { bin: s.dir, env: s.env })
      assert.equal(s.reloads(), 2)
      // At the end of the file, the blank line goes with the block.
      fs.writeFileSync(s.bindings, mine)
      runScript("joamag.emoji", "emoji.sh", ["keys", "on"], { bin: s.dir, env: s.env })
      runScript("joamag.emoji", "emoji.sh", ["keys", "off"], { bin: s.dir, env: s.env })
      assert.equal(fs.readFileSync(s.bindings, "utf8"), mine)
    })

    it("writes no bindings file just to leave the keys alone", (t) => {
      const s = setup(t)
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["keys", "off"], { bin: s.dir, env: s.env }).stdout, "")
      assert.equal(fs.existsSync(s.bindings), false)
      assert.equal(s.reloads(), 0)
    })

    it("quotes a plugin folder with spaces and quotes for both bash and Lua", (t) => {
      if (!lua) {
        t.skip("needs lua")
        return
      }
      const s = setup(t)
      const odd = path.join(tmpdir(t), 'my "emoji" $widget')
      fs.mkdirSync(odd)
      fs.copyFileSync(path.join(pluginDir("joamag.emoji"), "emoji.sh"), path.join(odd, "emoji.sh"))
      fs.chmodSync(path.join(odd, "emoji.sh"), 0o755)
      spawnSync(path.join(odd, "emoji.sh"), ["keys", "on"], { env: { HOME: process.env.HOME, PATH: `${s.dir}:/usr/bin:/bin`, ...s.env } })
      const [, , command] = rebinds(s.bindings)[0].split("|")
      // Hyprland runs the command through a shell: it has to name the script.
      const log = path.join(s.dir, "toggled")
      fakeCommand(s.dir, "omarchy-shell", `printf '%s\\n' "$*" >> "${log}"`)
      spawnSync("bash", ["-c", command], { env: { PATH: `${s.dir}:/usr/bin:/bin` } })
      assert.equal(fs.readFileSync(log, "utf8"), "joamag.emoji toggle\n")
    })

    it("takes on or off only", (t) => {
      const s = setup(t)
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["keys", "maybe"], { bin: s.dir, env: s.env }).stdout, "error\tkeys takes on or off\n")
      assert.equal(fs.existsSync(s.bindings), false)
    })
  })

  describe("toggle", () => {
    // omarchy-shell logs each call and fails for the targets in FAKE_SILENT,
    // the way it does when the shell has no such target.
    function shell(t) {
      const dir = tmpdir(t)
      fakeCommand(dir, "omarchy-shell", `
printf '%s\\n' "$*" >> "$FAKE_LOG"
for target in $FAKE_SILENT; do
  [[ $1 == "$target" || \${3:-} == "$target" ]] && { echo "Target not found." >&2; exit 1; }
done
exit 0`)
      const env = { FAKE_LOG: path.join(dir, "log") }
      const log = () => fs.readFileSync(env.FAKE_LOG, "utf8").trim().split("\n")
      return { dir, env, log }
    }

    it("opens the widget's popup when the widget answers", (t) => {
      const s = shell(t)
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["toggle"], { bin: s.dir, env: s.env }).stdout, "")
      assert.deepEqual(s.log(), ["joamag.emoji toggle"])
    })

    it("falls back to Omarchy's own picker while the widget is not running", (t) => {
      const s = shell(t)
      assert.equal(runScript("joamag.emoji", "emoji.sh", ["toggle"], { bin: s.dir, env: { ...s.env, FAKE_SILENT: "joamag.emoji" } }).stdout, "")
      assert.deepEqual(s.log(), ["joamag.emoji toggle", "shell toggle omarchy.emojis"])
    })

    it("reports when neither answers", (t) => {
      const s = shell(t)
      const result = runScript("joamag.emoji", "emoji.sh", ["toggle"], { bin: s.dir, env: { ...s.env, FAKE_SILENT: "joamag.emoji omarchy.emojis" } })
      assert.equal(result.stdout, "error\tneither the Emoji widget nor Omarchy's picker answered\n")
    })
  })
})
