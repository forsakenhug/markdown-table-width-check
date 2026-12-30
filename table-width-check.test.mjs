import { test } from "node:test";
import assert from "node:assert/strict";
import { marked } from "marked";
import { inspect, naiveWidth, structuralWidth } from "./table-width-check.mjs";
import { mkdtemp, writeFile, rm, rmdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const sample = row => ["| Check | Result |", "| --- | --- |", row].join("\n");
const row = "| token \\| fallback | passed |";

test("the issue's synthetic shape: real parser says two cells, raw split says three", () => {
  const source = sample(row);
  const table = marked.lexer(source, { gfm: true })[0];
  assert.equal(table.type, "table");
  assert.deepEqual(table.rows[0].map(c => c.text), ["token | fallback", "passed"]);
  assert.equal(naiveWidth(row), 3);
  assert.equal(structuralWidth(row), 2);
  assert.deepEqual(inspect(source), [{
    line: 3, section: "body", headerColumns: 2, rawSplitColumns: 3,
    escapeAwareColumns: 2, kind: "literal-pipe-width-mismatch",
  }]);
});

test("plain equal-width table stays clean", () => {
  assert.deepEqual(inspect(sample("| token | passed |")), []);
});

test("an escaped pipe in a heading is found too", () => {
  const src = ["A \\| B | C", "--- | ---", "x | y"].join("\n");
  assert.equal(inspect(src)[0].section, "header");
  assert.equal(inspect(src)[0].line, 1);
});

test("a single escaped pipe right at the end is content", () => {
  const src = sample("x | y\\|");
  const table = marked.lexer(src)[0];
  assert.deepEqual(table.rows[0].map(x => x.text), ["x","y|"]);
  // The naive trailing-pipe trim discards data even when widths happen to agree.
  assert.equal(structuralWidth("x | y\\|"), 2);
  assert.deepEqual(inspect(src), []);
});

test("odd/even backslash runs agree with real GFM cell boundaries", () => {
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const raw = "| a" + "\\".repeat(n) + "|b | end |";
    const table = marked.lexer(sample(raw))[0];
    assert.equal(table.rows[0].at(-1).text, n % 2 ? "end" : "b");
    assert.equal(structuralWidth(raw), n % 2 ? 2 : 3);
    assert.equal(inspect(sample(raw)).length, n % 2);
  }
});

test("escaped pipes inside inline code spans remain content", () => {
  const source = sample("| `a\\|b` | end |");
  assert.equal(marked.lexer(source)[0].rows[0][0].text, "`a|b`");
  assert.equal(inspect(source).length, 1);
});

test("ragged rows distinct from escaped-pipe mismatches", () => {
  const source = sample("| a | b | c |");
  assert.deepEqual(inspect(source), []);
  assert.deepEqual(inspect(source, { includeRagged: true }), [{
    line: 3, section: "body", headerColumns: 2, rawSplitColumns: 3,
    escapeAwareColumns: 3, kind: "gfm-ragged-row",
  }]);
});

test("fenced and blockquoted tables are outside the top-level scope", () => {
  assert.deepEqual(inspect("```md\n" + sample(row) + "\n```"), []);
  assert.deepEqual(inspect(sample(row).split("\n").map(s => "> " + s).join("\n")), []);
});

test("line mapping across previous headings, code, and multiple tables", () => {
  const input = "# Title\n\n```\nx\n```\n\n" + sample(row) + "\n\n" + sample(row);
  assert.deepEqual(inspect(input).map(item => item.line), [9, 13]);
});

test("CRLF and CR normalized locations", () => {
  for (const sep of ["\r\n", "\r"]) {
    assert.equal(inspect(("Prelude\n\n"+sample(row)).replaceAll("\n", sep))[0].line, 5);
  }
});

test("non-table prose and empty input", () => {
  assert.deepEqual(inspect("x | y\nnot a delimiter"), []);
  assert.deepEqual(inspect(""), []);
});

test("empty header-only table cannot generate body finding", () => {
  assert.deepEqual(inspect("| A | B |\n| --- | --- |"), []);
});

test("escaped last cell with leading/trailing true outer markers", () => {
  assert.equal(structuralWidth("| a | b\\||"), 2);
  assert.equal(naiveWidth("| a | b\\||"), 3);
  assert.equal(inspect(sample("| a | b\\||")).length, 1);
});

test("CLI matrix: mismatch, clean, missing, invalid flags", async () => {
  const temp = await mkdtemp(join(dirname(fileURLToPath(import.meta.url)), ".mdwidth-test-"));
  const file = join(temp, "input.md");
  const cli = fileURLToPath(new URL("./table-width-check.mjs", import.meta.url));
  try {
    await writeFile(file, sample(row), "utf8");
    const failure = spawnSync(process.execPath,[cli,file],{encoding:"utf8"});
    assert.equal(failure.status,1);
    assert.equal(JSON.parse(failure.stdout)[0].line,3);
    assert.ok(!failure.stdout.includes("token"));
    await writeFile(file, sample("| clean | row |"), "utf8");
    const success = spawnSync(process.execPath,[cli,file],{encoding:"utf8"});
    assert.equal(success.status,0);
    assert.deepEqual(JSON.parse(success.stdout),[]);
    assert.equal(spawnSync(process.execPath,[cli, join(temp,"absent.md")]).status,2);
    assert.equal(spawnSync(process.execPath,[cli,file,"--bogus"]).status,2);
  } finally { await rm(file,{force:true}); await rmdir(temp); }
});
