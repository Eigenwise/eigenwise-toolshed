export const ROUND_PAGE_STYLE = `
:root {
  color-scheme: light dark;
  --paper: #fbfaf7;
  --card: #ffffff;
  --ink: #1f2328;
  --quiet: #5c636b;
  --line: #e3e0d8;
  --accent: #2f5d50;
  --accent-ink: #ffffff;
  --field: #ffffff;
  --code: #f1efe9;
  --font: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #16181a;
    --card: #1d2022;
    --ink: #e8e6e1;
    --quiet: #9aa0a6;
    --line: #2f3336;
    --accent: #8fc2b0;
    --accent-ink: #12201b;
    --field: #141617;
    --code: #121415;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font: 1rem/1.6 var(--font);
}
main { max-width: 42rem; margin: 0 auto; padding: 3rem 1.25rem 5rem; }
.kicker { margin: 0 0 .5rem; color: var(--quiet); font-size: .8125rem; letter-spacing: .04em; text-transform: uppercase; }
h1 { margin: 0 0 1rem; font-size: 1.75rem; line-height: 1.25; font-weight: 650; letter-spacing: -.01em; }
.lead { margin: 0 0 .75rem; color: var(--quiet); font-size: 1.0625rem; }
.shown { margin: 0 0 2.5rem; color: var(--quiet); font-size: .8125rem; }
.item { margin: 0 0 1.75rem; padding: 1.5rem 1.5rem 1.25rem; background: var(--card); border: 1px solid var(--line); border-radius: .75rem; }
.item h2 { display: flex; gap: .75rem; margin: 0 0 .75rem; font-size: 1.125rem; line-height: 1.4; font-weight: 650; }
.number { flex: none; min-width: 1.75rem; color: var(--accent); font-variant-numeric: tabular-nums; }
.tags { display: flex; flex-wrap: wrap; gap: .5rem; margin: 0 0 1rem; padding: 0; list-style: none; }
.tag { padding: .125rem .625rem; border: 1px solid var(--line); border-radius: 1rem; color: var(--quiet); font-size: .8125rem; }
.why { margin: 0 0 1rem; }
.facts { margin: 0 0 1.25rem; font-size: .9375rem; }
.facts dt { margin-top: .75rem; color: var(--quiet); font-size: .8125rem; letter-spacing: .03em; text-transform: uppercase; }
.facts dd { margin: .125rem 0 0; }
.facts ul { margin: 0; padding-left: 1.125rem; color: var(--quiet); }
.facts pre { margin: .25rem 0 0; padding: .75rem .875rem; overflow-x: auto; background: var(--code); border-radius: .5rem; font: .8125rem/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
fieldset { margin: 0 0 1rem; padding: 0; border: 0; min-width: 0; }
legend { margin: 0 0 .5rem; padding: 0; font-size: .875rem; font-weight: 600; }
.choices { display: flex; flex-wrap: wrap; gap: .5rem; }
.choice { position: relative; }
.choice input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
.choice > span { display: inline-block; padding: .5rem .875rem; border: 1px solid var(--line); border-radius: .5rem; background: var(--card); }
.choice input:checked + span { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); }
.choice input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 2px; }
.choice small { margin-left: .5rem; font-size: .75rem; opacity: .75; }
label.words { display: block; margin: 0 0 .375rem; color: var(--quiet); font-size: .875rem; }
textarea { width: 100%; padding: .625rem .75rem; border: 1px solid var(--line); border-radius: .5rem; background: var(--field); color: inherit; font: inherit; resize: vertical; }
textarea:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.rest, .result { margin: 2.5rem 0 0; }
.rest h2, .result h2 { margin: 0 0 .5rem; font-size: 1.125rem; font-weight: 650; }
.result p { margin: 0 0 .75rem; color: var(--quiet); }
#block { min-height: 8rem; background: var(--code); font: .875rem/1.6 var(--mono); }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; margin-top: .75rem; }
button { padding: .625rem 1.125rem; border: 1px solid var(--accent); border-radius: .5rem; background: var(--accent); color: var(--accent-ink); font: inherit; font-weight: 600; cursor: pointer; }
button.quiet { background: transparent; color: var(--accent); }
#status { color: var(--quiet); font-size: .875rem; }
@media (max-width: 30rem) {
  main { padding-top: 2rem; }
  .item { padding: 1.125rem 1rem 1rem; }
  h1 { font-size: 1.5rem; }
}
`;
