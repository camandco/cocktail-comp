# Mystery Ingredient Cocktail Comp

A phone web app for New Year's Eve. Everyone draws a secret ingredient, makes a cocktail with it, then tastes, votes and guesses.

- The app is plain HTML, CSS and JavaScript, hosted on GitHub Pages.
- A Google Apps Script saves the game, copies it to a Google Sheet a few seconds later, and keeps the photos in Google Drive.
- With no address in `config.js` it runs as a demo with made-up players.

## Set up Google (once)

1. Open https://script.new and rename the project to "Cocktail comp".
2. Replace everything in the editor with the contents of `backend/Code.gs` and save.
3. Pick `setup` in the function menu and press Run. Allow access when asked. Google warns that the app is unverified because you wrote it yourself: choose Advanced, then Go to Cocktail comp.
4. Press Deploy, New deployment, and choose type Web app. Set "Execute as" to Me and "Who has access" to Anyone. Press Deploy and copy the address ending in `/exec`.
5. Put that address in `config.js`.

If you change the script later, use Deploy, Manage deployments, Edit, Version: New version. The address stays the same.

## Good to know

- The first person to open the app sets up the party and becomes the host. Do this before you share the link.
- The Sheet is for looking, not editing. It is a copy, so changes there don't reach the app and get overwritten. The last column is a scrambled backup, so it doesn't spoil anyone's ingredient.
- The `/exec` address is public in this repository. Joining needs the party code, which is not stored here.
- "Start over" wipes the game but leaves the photos in Drive.

## Change it

`engine.js` holds the rules and the ingredient list. After changing it or `backend/glue.gs`, run `sh build.sh` and paste the new `backend/Code.gs` into Apps Script.

    node test/server.js            # http://localhost:8350, with stand-ins for Google
    node --test test/game.test.js
