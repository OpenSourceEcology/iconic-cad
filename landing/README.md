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

## Site migration

This copy still serves the public host during the transition. Leave it available until the Good Ancestor deployment is verified. Future updates to the homepage belong in GoodAncestor/iconic-cad-site. House edits and the editable source belong in [GoodAncestor/domus](https://github.com/GoodAncestor/domus). Keep proposals out of the CAD software repository.
