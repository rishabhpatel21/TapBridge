# TapBridge website

Marketing site for TapBridge. Next.js (App Router), React, strict TypeScript, CSS Modules.
Design source: the Mint website frames in Figma (dark and light).

## Commands

```bash
npm install
npm run dev          # http://localhost:3000
npm run lint
npm run typecheck
npm test
npm run build && npm start
```

## Structure

```
src/
  app/            routes, root layout, fonts
  components/
    layout/       nav, footer, page loader, theme toggle
    sections/     one folder per page section
    ui/           small shared pieces (button, badge, reveal)
  config/         site constants (name, links, contact email)
  content/        copy and data as typed modules
  lib/            pure helpers with unit tests
  styles/         tokens.css (Mint themes) and globals.css
  assets/fonts/   bundled Geist (OFL licences alongside)
```

## Configuration

- `NEXT_PUBLIC_SITE_URL` (optional): absolute site URL for metadata. Falls back to localhost.
- `CONTACT_EMAIL` in `src/config/site.ts` is a placeholder until the real address is set.

## Not live yet

- Downloads and store listings are disabled and labelled "Coming soon" (`src/content/download.ts`).
- Early-feedback quotes are built but hidden: set `FEATURE_FLAGS.showFeedback` in `src/config/site.ts` once real quotes exist.
- Analytics and a contact form are intentionally not wired. `layout.tsx` has a marked spot for an analytics script.
- Privacy, Terms and store links point to `/coming-soon`.

## Deploy

Vercel: import the repo and set the root directory to `website`. No environment variables are required.
