/**
 * Splits a translated sentence with link markup ("you can <stories>follow stories</stories>, ...") into
 * plain runs and tagged runs, so each locale keeps its own word order around the links. Tags do not nest.
 * A stray or unclosed tag stays as plain text rather than throwing.
 */
export interface TextRun {
  readonly text: string;
  readonly tag?: string;
}

const TAGGED = /<([a-z][a-zA-Z0-9]*)>(.*?)<\/\1>/g;

export function splitTagged(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let at = 0;
  for (const m of text.matchAll(TAGGED)) {
    if (m.index > at) runs.push({ text: text.slice(at, m.index) });
    runs.push({ text: m[2], tag: m[1] });
    at = m.index + m[0].length;
  }
  if (at < text.length) runs.push({ text: text.slice(at) });
  return runs;
}
