---
paths:
  - "docs/**"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Docs site

An Astro/Starlight site with its own package.json. It deploys to GitHub Pages through .github/workflows/docs.yml.

- Entry points: docs/package.json (build, check, links, screens scripts); docs/README.md; docs/scripts/check-screen-types.mjs.
- Touches: docs/screens/usage-page.mts imports observability's ledger.ts, ledger-files.ts and board-page.mjs. docs/scripts/reference-notes.json names the observability ledger and page paths and codebase-mapper paths.
- Watch out: a fresh checkout has no node_modules, so run npm install in docs/ first. docs.yml does not run npm run check.
