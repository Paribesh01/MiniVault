# MiniVault CLI

Runs your app with its secrets from a [MiniVault](https://github.com/Paribesh01/MiniVault) server.

**This is a learning project. Do not store real secrets in it.**

You need a running MiniVault server. The [main README](https://github.com/Paribesh01/MiniVault#run-it-with-docker) shows how to start one with Docker.

```sh
npm install -g @paribesh01/minivault

minivault projects create "My app"   # shows the project's token once
minivault login                      # paste the token
minivault secrets set API_KEY=hello --env dev
minivault secrets list --env dev
minivault run --env dev -- npm start
```

Give each person and app its own limited token:

```sh
minivault tokens create "Live app" --env prod   # read-only unless you add --access write
minivault tokens list
minivault tokens cancel "Live app"
```

See who did what with `minivault audit`. On the server itself, `minivault backup` and `minivault restore <file>` save and bring back the database.

If the server is not at `http://localhost:4000`, add `--server <url>` to `projects create` and `login`.
