# SpaceEdu Earth recreation

A local recreation of the SpaceEdu planet explorer. The hero uses a Three.js sphere with a separately animated cloud shell and atmospheric rim. The globe is fully visible and scales down for tablet and mobile layouts.

## Run locally

```sh
pnpm install
pnpm dev
```

Create a production build with `pnpm build`.

All page images, planet textures and fonts are stored under `public/`; the page does not load those assets from external hosts at runtime. Asset attribution and licensing notes are in [`public/credits.txt`](public/credits.txt).
