# landing

The project page at https://iconic-cad.goodancestor.com/.

- `index.html` is hand-written except the hero block between
  `<!-- generated: gen_landing_hero -->` markers; CI runs
  `node scripts/gen_landing_hero.mjs --verify` to keep it in sync with its module.
- `img/` holds screenshots of the live tools (village designer, machine
  workbench, wall walkthrough poster), the link-preview image `og.png`, and
  `favicon.svg`. Refresh screenshots by hand when the tools change.
- Publishing: `.github/workflows/publish-app.yml` copies this folder to GitHub
  Pages at `/iconic-cad/about/` on every push to `main` that touches it, and the
  Cloudflare Worker in `deploy/landing-proxy/` serves that path on the domain.
