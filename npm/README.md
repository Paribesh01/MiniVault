# MiniVault CLI

Runs your app with its secrets from a [MiniVault](https://github.com/Paribesh01/MiniVault) server.

**This is a learning project. Do not store real secrets in it.**

You need a running MiniVault server. The [main README](https://github.com/Paribesh01/MiniVault#quick-start) shows how to start one with Docker.

```sh
npm install -g @paribeshn/minivault
```

Create a project. It asks for the server's admin token, which is `ADMIN_TOKEN` in the server's `.env`:

```sh
minivault projects create "My app"
```

It shows a project token that starts with `mv_`. Log in with that one:

```sh
minivault login
```

Then add a secret and start your app with it:

```sh
minivault secrets set API_KEY=hello --env dev
minivault run --env dev -- npm start
```

If the server is not at `http://localhost:4000`, add `--server <url>` to `projects create` and `login`.

## All commands

| Command | What it does |
| --- | --- |
| `minivault projects create <name>` | Create a project and show its token. Asks for the admin token |
| `minivault login` | Save the server address and a project token |
| `minivault secrets set KEY=value --env dev` | Create or update a secret |
| `minivault secrets list --env dev` | Show the names, with values hidden |
| `minivault run --env dev -- <command>` | Start an app with its secrets |
| `minivault tokens create <name>` | Create a token. Read-only, unless you add `--access` |
| `minivault tokens list` | Show all tokens and what they can do |
| `minivault tokens cancel <name>` | Stop a token from working |
| `minivault audit` | Show who did what |
| `minivault backup [file]` | Save the database to a file |
| `minivault restore <file>` | Replace everything with a backup |
| `minivault --help` | Show help. Also works after a command, as in `minivault run --help` |

| Option | Works with | Meaning |
| --- | --- | --- |
| `--env <env>` | `secrets`, `run` | `dev`, `staging` or `prod`. Always needed |
| `--path <path>` | `secrets`, `run` | Folder, such as `/api`. Default: `/` |
| `--server <url>` | `login`, `projects create` | Server address. Default: `http://localhost:4000` |
| `--access <level>` | `tokens create` | `read`, `write` or `owner`. Default: `read` |
| `--env <env>` | `tokens create` | Limit the token to one environment |
| `--key <KEY>` | `audit` | Only events about this secret |
| `--limit <number>` | `audit` | How many events, up to 200. Default: 50 |
| `--yes` | `restore` | Don't ask first |

Run `backup` and `restore` on the server, in the folder with its `docker-compose.yml`.
