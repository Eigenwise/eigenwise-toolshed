// The lines of a transcript, read in chunks, with a line past the limit dropped as it streams in: a tool result of hundreds
// of megabytes in one line would otherwise sit whole in memory before it could be parsed and thrown away.

function createLineCutter(longestLine) {
  return { longestLine, pending: '', overlong: false, overlongLines: 0 };
}

function finishLine(cutter, part) {
  const line = cutter.overlong ? null : cutter.pending + part;
  const isOverlong = line === null || line.length > cutter.longestLine;
  if (isOverlong) cutter.overlongLines += 1;
  cutter.pending = '';
  cutter.overlong = false;
  return isOverlong ? null : line;
}

function keepUnfinished(cutter, rest) {
  if (cutter.overlong) return;
  cutter.pending += rest;
  if (cutter.pending.length <= cutter.longestLine) return;
  cutter.pending = '';
  cutter.overlong = true;
}

function finishedLinesOf(cutter, chunk) {
  const parts = chunk.split('\n');
  const lines = parts.slice(0, -1).map((part) => finishLine(cutter, part)).filter((line) => line !== null);
  keepUnfinished(cutter, parts.at(-1));
  return lines;
}

/** Each line of a text stream up to `longestLine` characters; `counts.overlongLines` says how many longer ones were dropped. */
export async function* linesWithin(chunks, longestLine, counts) {
  const cutter = createLineCutter(longestLine);
  for await (const chunk of chunks) {
    yield* finishedLinesOf(cutter, chunk);
    counts.overlongLines = cutter.overlongLines;
  }
  const last = cutter.overlong ? null : cutter.pending;
  counts.overlongLines = cutter.overlongLines + (cutter.overlong ? 1 : 0);
  if (last) yield last;
}
