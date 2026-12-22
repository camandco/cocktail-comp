# Mystery Ingredient Cocktail Comp

A phone web app for New Year's Eve. Everyone draws a secret ingredient, makes a cocktail with it, then tastes, votes and guesses.

- The app is plain HTML, CSS and JavaScript, hosted on GitHub Pages.
- The backend is a Cloudflare Worker with a D1 database, on the free plan. The game and the photos are stored there.
- With no address in `config.js` it runs as a demo with made-up players.

## Good to know

- The first person to open the app sets up the party and becomes the host. Do this before you share the link.
- The backend address in `config.js` is public. Joining needs the party code, which is not stored here.
- "Start over" wipes everything, photos included.

## Change it

`engine.js` holds the rules and the ingredient list. `worker/glue.js` is the Cloudflare side. `build.sh` joins them into `worker/worker.js`.

    npm install
    npm test
    npm run dev      # http://localhost:8350

After changing the rules, deploy the backend with `npx wrangler deploy`, or paste `worker/worker.js` into the Worker's editor in the Cloudflare dashboard. After changing the app, raise the `?v=` numbers in `index.html` so phones pick up the update.
