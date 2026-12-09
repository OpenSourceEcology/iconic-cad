# landing-proxy

`iconic-cad.goodancestor.com` is this Cloudflare Worker. It serves the page that
`.github/workflows/publish-app.yml` copies from `landing/` to GitHub Pages at
`https://opensourceecology.github.io/iconic-cad/about/`, so a push to `main` that
touches `landing/` updates the site. Edge cache is 5 minutes.

Deploy (goodancestor Cloudflare account): `npx wrangler deploy` from this folder.

Roll back to the old origin: `npx wrangler delete iconic-cad-landing`. The DNS
record still points at the cloudflared tunnel to nimo-blk-ose:8091
(`iconic-cad-site.service`, serving `/opt/iconic-cad-site`), which answers again
as soon as the route is gone.
