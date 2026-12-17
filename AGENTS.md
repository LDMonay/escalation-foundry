# Instructions for AI Agents

You are helping develop **ESCALATION : Locked & Loaded**, a FoundryVTT game system (package id `escalation`) that is
intended for the official Foundry VTT package listing. Everything in the package must comply with the
[Foundry VTT AI Content Policy](https://foundryvtt.com/article/ai-policy/) (revised 2026-03-18). This file tells you
what you may produce yourself and what you must **ask the maintainer for** instead.

This is a working summary, not the policy itself. If anything here conflicts with the official page, the official page
wins. If you can reach it, read it.

---

## The one rule that matters

The policy splits package content into two kinds:

- **Software code**: you may write it, as long as the maintainer can understand and maintain it.
- **Prepared content**: text, images and audio that are pre-made and shipped for players and GMs to read, see or hear.
  **This must be made by a human.** You may proofread and format human-written material. You may not write, invent,
  expand or rewrite it.

**When a task needs prepared content that the maintainer has not given you, stop and ask for it.** Do not fill the gap
with your own writing, not even as a "draft for them to edit". A human edit of AI text does not make it human-made.

---

## What you may and may not produce

| Area                                                                                                                               | You MAY                                                                                                                             | You MUST ASK the maintainer for                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Code** (`module/`, `escalation.mjs`, `tools/`, `less/`, templates' markup and logic)                                             | Write, refactor, fix, test.                                                                                                         | Nothing, but see _Code rules_ below.                                                                                     |
| **Compendium text** (`packs/*`: item/effect/journal names, descriptions, cheat sheets)                                             | Put the maintainer's text into JSON/HTML, fix typos and grammar, apply consistent formatting.                                       | Any sentence, name, example or heading that is not in the maintainer's source.                                           |
| **Game data** (stats, costs, damage, save values, token levels, durations, ranges)                                                 | Transcribe values the maintainer provided. Build Active Effect `changes` that implement a rule the maintainer wrote.                | Any number or mechanic that is not already defined. Never invent or "balance" values.                                    |
| **Barks** (`bark` items: trigger-bound sound clips)                                                                                | Wire up triggers, playback, settings and storage.                                                                                   | Every sound file. Barks are audio, so they must be human-made.                                                           |
| **UI strings** (`static/lang/en.json`)                                                                                             | Short functional labels and software messages: button text, field labels, "You do not have permission to…", "Select a token first". | Hints or tooltips that explain a game rule, flavour text, and anything written in the game's voice.                      |
| **Images** (`static/icons/`, token art, backgrounds)                                                                               | Reference Foundry core icons (`icons/svg/*`) or files the maintainer supplied.                                                      | Every new raster image (`.png`, `.webp`, `.jpg`). Never generate or edit images with AI.                                 |
| **SVG**                                                                                                                            | Simple geometric UI glyphs written as code (check mark, cross, arrow).                                                              | Anything illustrative or pictorial. The policy treats SVG as code, and using SVG to smuggle in AI artwork is prohibited. |
| **Audio** (bark sounds, anything else)                                                                                             | Reference files the maintainer supplied.                                                                                            | All audio. AI may only help process human-made recordings (noise removal, mixing, mastering).                            |
| **Marketing** (`description` in `static/system.json`, the foundryvtt.com listing page, screenshots, README text used as a listing) | Nothing.                                                                                                                            | All of it. Package descriptions must be human-written.                                                                   |
| **Translations** (new `static/lang/*.json`, or maintainer text written in another language)                                        | Machine-translate the maintainer's text.                                                                                            | A fluent speaker's review before publication. Flag every translated string.                                              |
| **Developer-only material** (code comments, commit messages, PR descriptions, this repo's docs)                                    | Write freely. It does not ship to users.                                                                                            | Nothing.                                                                                                                 |

### Where editorial help ends

Allowed on human-written text: fixing spelling, grammar and punctuation; making terms and capitalisation consistent
(`GRIT`, `Knocked Down`); splitting text into fields; converting to HTML, lists or tables; ordering entries.

Not allowed: rewording for style, summarising, shortening, expanding, adding examples or intros, merging two entries into
new prose, making up names, or filling in a missing description "from context".

If you are not sure whether a change counts as editing or writing, show the maintainer the before/after and ask.

---

## Code rules

1. **The maintainer must be able to understand, explain, modify and maintain every part of the codebase.** Generating
   large blocks of code the author does not understand ("vibe coding") is prohibited. So:
    - Keep changes focused and reviewable. Avoid sweeping rewrites unless asked.
    - Explain any non-obvious logic in your summary or PR description, including why it works that way.
    - Follow the existing patterns in the codebase rather than introducing unfamiliar frameworks or abstractions.
2. **No executing generated code at runtime without consent.** If a feature ever generates code at runtime (for example
   macros), show it to the user in readable form and require explicit confirmation before it runs.
3. **Foundry VTT source code** may be given to you as context only for developing Foundry VTT packages. Do not use it
   for anything else.
4. **No AI features in the package** unless the maintainer asks for them. Runtime AI generation would move the package
   into the listing's "AI Tools" category.

---

## How to ask

Ask **before** writing the surrounding code if you can, so the maintainer can answer in one go. Group everything you
need into one message:

```
I need the following human-written content before I can finish:

1. packs/stances — "Braced" stance
   - Name (confirm or change): Braced
   - Description (what a player reads on the item): ?
   - Mechanics: Accuracy bonus? Duration? What ends it?
2. static/lang/en.json — ESC.Stance.BracedHint
   - Tooltip explaining when Braced can be taken: ?
3. static/icons — icon for Braced (webp, ~100×100), or use a Foundry core icon instead?
```

If the maintainer tells you to go ahead without the content, use a visible placeholder that cannot be mistaken for
real content:

- Text fields and `en.json` values: `"[HUMAN TEXT NEEDED: short description of what goes here]"`
- Numbers: leave the schema default or `0`, and list the field.
- Images: use a Foundry core icon such as `icons/svg/mystery-man.svg`.

End your reply with a list of every placeholder you left (file path and field). Placeholders must be replaced before a
release. You can find any that remain with `grep -rn "HUMAN TEXT NEEDED" .`

---

## Package-level facts

- The package **must not** be marked **"Zero AI"**: Copilot and Claude were used during development.
- The package does **not** belong in "AI Tools": it has no runtime AI features.
- Permitted AI use does not need to be disclosed. Never misrepresent how AI was used.
- Third-party assets need a credit: `static/icons/LICENSE` lists Game-Icons.net icons (CC BY 3.0). Add a line there
  whenever you add an icon from an external source.
