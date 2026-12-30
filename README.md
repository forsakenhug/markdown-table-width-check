# Markdown Table Width Check

A narrow diagnostic for Markdown validators that split table rows on raw
pipe characters. It uses the actual [Marked](https://github.com/markedjs/marked)
GFM tokenizer to find top-level tables, then contrasts a naive split with a
backslash-aware row width. It helps locate valid escaped-pipe rows that
strict width checks might incorrectly reject.

It is not a new Markdown parser or a replacement for Marked. No HTML is
rendered, no network request is made during analysis, and the JSON output
contains no cell text.

## Usage

Node.js 20 or newer. Dependencies are pinned by lockfile.

```sh
npm ci --ignore-scripts
node table-width-check.mjs report.md
node table-width-check.mjs report.md --include-ragged
npm test
```

Exit status: 0 = no selected findings; 1 = findings; 2 = input or analysis
error. This tool checks widths only, not the correctness, meaning, or
safety of Markdown content.

## Example

This input is a two-column GFM table:

```markdown
| Check | Result |
| --- | --- |
| token \| fallback | passed |
```

Raw splitting reports three columns, while the escape-aware width is two:

```json
[
  {
    "line": 3,
    "section": "body",
    "headerColumns": 2,
    "rawSplitColumns": 3,
    "escapeAwareColumns": 2,
    "kind": "literal-pipe-width-mismatch"
  }
]
```

Odd backslash runs escape a delimiter; even runs do not. Escaped pipes
inside inline code are subject to the same table-level delimiter rule.
With `--include-ragged` a row with a genuine width difference is separately
reported as `gfm-ragged-row`: GFM can pad/truncate it, so that is not by
itself an invalid table. An escaped trailing pipe can also lose content
under careless trimming without changing width; this tool does not report
that separate content mismatch.

Scope: top-level tables only. Blockquotes, nested lists and fenced code
are deliberately not examined. Line locations use LF-normalized source;
if the parser's raw spans cannot be mapped reliably, analysis reports
exit 2 instead of guessing. No claims about a particular application's
admission behavior are made by this diagnostic.

## Evidence

Independent synthetic regression inspired by
[Pivot issue #872](https://github.com/devkade/pivot/issues/872), whose source
trace identified the raw pipe split. The example was executed against
Marked 18.0.11, the same parser version referenced by that project, and
the independent width comparison. The project's source was inspected,
not executed; no upstream build or PR. The plaintext table and its
escaped cell controls are covered, as are odd/even slash runs, inline code,
ragged rows, fenced code, CRLF and CLI exit codes.

This experiment was prepared with AI assistance. See
[GFM tables](https://github.github.com/gfm/#tables-extension-) for the
underlying syntax.
