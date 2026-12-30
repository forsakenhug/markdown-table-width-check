import { marked } from "marked";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// This baseline models a common strict width check with a raw split.
export function naiveWidth(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").length;
}

// Table delimiters preceded by an odd backslash run are literal pipes.
// Backtick spans do not exempt a pipe from GFM's table delimiter rules.
export function structuralWidth(line) {
  const text = line.trim();
  const delimiters = [];
  let slashes = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "|") {
      if (slashes % 2 === 0) delimiters.push(i);
    }
    slashes = ch === "\\" ? slashes + 1 : 0;
  }
  const left = delimiters[0] === 0;
  const right = delimiters.at(-1) === text.length - 1 &&
      (!left || delimiters.length > 1);
  return delimiters.length + 1 - Number(left) - Number(right);
}

// Let the real parser identify top-level tables, rather than trying to parse
// all Markdown syntax with the row splitter. No HTML render or eval.
export function inspect(markdown, { includeRagged = false } = {}) {
  const source = markdown.replace(/\r\n?/g, "\n");
  const tokens = marked.lexer(source, { gfm: true });
  const findings = [];
  let offset = 0;
  let lineNumber = 1;
  for (const token of tokens) {
    if (typeof token.raw !== "string" || !source.startsWith(token.raw, offset)) {
      throw new Error("Parser raw spans do not match normalized input; no reliable locations");
    }
    if (token.type === "table") {
      const lines = token.raw.trimEnd().split("\n");
      const columns = token.header.length;
      // Restrict to directly mapped top-level table lines.
      if (lines.length !== token.rows.length + 2) {
        throw new Error("Parser table rows do not map one-to-one to source lines");
      }
      for (let i = 0; i < lines.length; i++) {
        if (i === 1) continue; // The alignment row is not content.
        const raw = lines[i];
        const naive = naiveWidth(raw);
        const structural = structuralWidth(raw);
        const base = {
          line: lineNumber + i,
          section: i === 0 ? "header" : "body",
          headerColumns: columns,
          rawSplitColumns: naive,
          escapeAwareColumns: structural,
        };
        if (structural === columns && naive !== columns) {
          findings.push({ ...base, kind: "literal-pipe-width-mismatch" });
        } else if (i > 1 && includeRagged && structural !== columns) {
          findings.push({ ...base, kind: "gfm-ragged-row" });
        }
      }
    }
    lineNumber += token.raw.split("\n").length - 1;
    offset += token.raw.length;
  }
  if (offset !== source.length) {
    throw new Error("Parser omitted a raw input span; no reliable locations");
  }
  return findings;
}

async function cli(args) {
  const flags = new Set(args.filter(arg => arg.startsWith("--")));
  const files = args.filter(arg => !arg.startsWith("--"));
  if (files.length !== 1 || [...flags].some(arg => arg !== "--include-ragged")) {
    console.error("Usage: node table-width-check.mjs FILE.md [--include-ragged]");
    return 2;
  }
  try {
    const source = await readFile(files[0], "utf8");
    const findings = inspect(source, { includeRagged: flags.has("--include-ragged") });
    // No cell values are included in output.
    console.log(JSON.stringify(findings, null, 2));
    return Number(findings.length > 0);
  } catch (error) {
    console.error(String(error.message));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await cli(process.argv.slice(2));
}
