# MiniVault

**This is a learning project. Do not store real secrets in it.**

MiniVault is a small secrets manager. It stores encrypted secrets per project and environment, and puts them into an app when the app starts.

- Projects with `dev`, `staging` and `prod`, and nested folders
- AES-256-GCM envelope encryption
- Version history and rollback
- Imports from one folder into another
- A CLI that runs any app with its secrets
- One web page to view and edit secrets

Built with TypeScript, Fastify, Postgres, Knex, Zod and React.

## Quick start

You need [Docker](https://docs.docker.com/get-started/get-docker/), running, and Node 22 or newer.

### 1. Start the server

Give MiniVault its own folder, separate from your apps:

```sh
mkdir -p ~/minivault-server
cd ~/minivault-server
curl -fsSO https://raw.githubusercontent.com/Paribesh01/MiniVault/main/docker/docker-compose.yml
```

Create your own random keys. This does nothing if you already have a `.env` there:

```sh
[ -f .env ] || printf 'MASTER_KEY=%s\nADMIN_TOKEN=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
chmod 600 .env
```

Download the image and start it together with its database:

```sh
docker compose up -d --wait
```

**Keep a copy of `.env` somewhere safe.** Without its master key, your saved secrets can't be read.

### 2. Install the command

```sh
npm install -g @paribeshn/minivault
```

### 3. Create a project and log in

There are two kinds of token:

| Token | What it is for | Where you get it |
| --- | --- | --- |
| **Admin token** | Only for creating projects | `ADMIN_TOKEN` in `~/minivault-server/.env` |
| **Project token** | Everything else. Starts with `mv_` | Shown once, when you create a project |

Show your admin token, and copy the part after the `=`:

```sh
grep ADMIN_TOKEN ~/minivault-server/.env
```

Create a project, and paste the **admin token** when it asks. You won't see it as you paste:

```sh
minivault projects create "My app"
```

Copy the `mv_...` token from the answer. Then log in, and paste that **project token**:

```sh
minivault login
```

### 4. Check that it works

```sh
minivault secrets set API_KEY=hello --env dev
minivault run --env dev -- printenv API_KEY
```

It prints `hello`.

The web page is at http://localhost:4000. Open it with the same project token.

## Use it in your app

Go to your app's folder, and put `minivault run --env dev --` in front of the command that starts it:

```sh
minivault run --env dev -- npm start
```

To do this every time, put it in your app's `package.json`:

```json
"scripts": {
  "dev": "minivault run --env dev -- next dev"
}
```

Your code reads secrets as usual, for example `process.env.API_KEY`. After changing a secret, restart the app.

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

If a value has spaces or special characters, put quotes around it: `minivault secrets set 'PASSWORD=a b$c' --env dev`.

Some things have no command yet:

| To do this | Use |
| --- | --- |
| Show one value, see old versions, roll back | The web page |
| Delete a secret, create folders, add imports | The [API](#api) |

## Manage the server

Run these in `~/minivault-server`.

| Command | What it does |
| --- | --- |
| `docker compose ps` | Is it running? |
| `docker compose logs minivault` | Show what the server says |
| `docker compose down` | Stop it. Your data is kept |
| `docker compose up -d --wait` | Start it again |
| `docker compose pull` | Download the newest version. Start it again afterwards |
| `docker compose down -v` | Stop it and **delete all data** |

**Sharing one server:** it only accepts connections from its own computer. To let others in, put a web server with HTTPS, such as Caddy or nginx, in front of it. Never open it to a network without HTTPS, because secrets would travel unprotected.

## If something goes wrong

| Message | What to do |
| --- | --- |
| `Unknown or cancelled project token` | This server doesn't know the token you logged in with. It may be from another server or an old database. Create a project on this server and run `minivault login` again |
| `This call needs the admin token` | Paste the `ADMIN_TOKEN` value from `.env` here, not an `mv_...` token |
| `Could not reach the server` | Start Docker, then run `docker compose up -d --wait` in `~/minivault-server` |
| `Not logged in` | Run `minivault login` |
| `A project with the slug ... already exists` | Choose another name |
| `port is already allocated` or `address already in use` | Something else uses port 4000. Add `MINIVAULT_PORT=4001` to `.env`, start again, and use `--server http://localhost:4001` with `projects create` and `login` |
| `ADMIN_TOKEN is missing a value` | Create `.env` first, or go to the folder that has it |
| `EEXIST` when installing the command | You used `npm link` before. Run `npm rm -g minivault`, then install again |

## Tokens

A project starts with one **owner** token. Use it to make a separate token for each person and app, with only the access they need:

```sh
minivault tokens create "Live app" --env prod
minivault tokens create "Ram's laptop" --access write --env dev
minivault tokens list
minivault tokens cancel "Ram's laptop"
```

The first one can only read `prod`. The second can read and change `dev`. A cancelled token stops working at once.

| Access | Can do |
| --- | --- |
| `read` (default) | See secrets |
| `write` | Also create, change and delete them |
| `owner` | Also create and cancel tokens. Always works in every environment |

A token for one environment never sees another one's secrets. If `dev` imports from `prod`, a `dev` token gets everything except the `prod` secrets, and a message saying they were left out.

Cancelling a token doesn't take back what it already read. If it leaked, change those secrets too.

## Who did what

Every change is recorded, and so is every time someone reads a value. Owners can see the list:

```sh
minivault audit
minivault audit --key API_KEY
```

The first shows the last 50 events, and the second only those about `API_KEY`:

```
12/30/2026, 2:15:04 PM  Ram's laptop  secret.read  dev:/  API_KEY, DATABASE_URL
```

It holds names, never values. Looking at names only and refused requests are not recorded. If an event can't be saved, the read or change doesn't happen either.

## Backups

Run these on the server, in the folder with `docker-compose.yml`:

```sh
minivault backup my-backup.dump
```

To bring it back, restore the file and restart the server. It replaces everything, so it asks first:

```sh
minivault restore my-backup.dump
docker compose restart minivault
```

Secrets stay encrypted in the backup, but names, projects and the record of who did what are readable. **The master key is not in it.** Keep a copy of `.env` somewhere else: without it a backup is useless, and anyone with both can read every secret.

A restore first saves what you had to `before-restore-<date>.dump`. It also brings back tokens that were cancelled after the backup was made, so cancel those again.

## Run it from the code

Do this if you want to change MiniVault itself. You need Node 22 or newer and Docker.

If you also run it with Docker as above, stop that one first, because both use port 4000.

```sh
git clone https://github.com/Paribesh01/MiniVault.git
cd MiniVault
npm install
npm run setup
npm run db:up
npm run build
npm start
```

`npm run setup` writes a `.env` with new keys, and `npm run db:up` starts Postgres in Docker on port 5433. The server creates its tables on the first start.

In a second terminal, in the same folder, make the `minivault` command available. Skip this if you installed it from npm:

```sh
npm link
```

Create a project and log in, as in [step 3](#3-create-a-project-and-log-in). The admin token is in this folder's `.env`. Then try the demo app, which can't start without its secret:

```sh
cd examples/demo-app
npm start
```

It stops with `DATABASE_URL is missing`. Add the secret and start it through MiniVault:

```sh
minivault secrets set DATABASE_URL=postgres://app:pw@db.internal/shop --env dev
minivault run --env dev -- npm start
```

## How it fits together

```mermaid
flowchart LR
  CLI[CLI] --> Route
  Web[Web page] --> Route
  subgraph Server
    Route["Route<br/>checks input with Zod"] --> Service["Service<br/>rules, encryption, transactions"]
    Service --> DAL["DAL<br/>database queries"]
  end
  DAL --> DB[(Postgres)]
  CLI -->|environment variables| App[Your app]
```

| Folder | What is in it |
| --- | --- |
| [src/server/routes](src/server/routes) | HTTP and input checks |
| [src/server/services](src/server/services) | The rules |
| [src/server/dal](src/server/dal) | Every database query |
| [src/server/db/migrations](src/server/db/migrations) | The tables |
| [src/cli](src/cli) | The `minivault` command |
| [web](web) | The web page |

## How encryption works

```mermaid
flowchart LR
  M["Master key<br/>environment variable"] -->|encrypts| P["Project key<br/>stored encrypted"]
  P -->|encrypts| V["Secret values<br/>stored encrypted"]
```

1. The master key is 32 random bytes in an environment variable. It is never in the database.
2. Each project gets its own random 32-byte key, stored encrypted with the master key.
3. Saving a secret decrypts the project key in memory and encrypts the value with it.
4. Every encryption uses a new random 12-byte IV. The IV, ciphertext and auth tag are stored together.
5. Reading does the reverse. If one byte was changed, the auth tag doesn't match and the read fails.

**Why not encrypt everything with the master key?** Each project's data has its own key, so one leaked project key exposes one project. The master key also encrypts only a few small values, which keeps it far from the limit on how often one key can safely be used with random IVs.

**What if the master key has to change?** Decrypt each project key with the old master key and encrypt it with the new one. That is one small row per project, and no secret has to be touched. If the old key *leaked* and someone also has the database, they can already read the project keys, so those and the secrets themselves need replacing too. MiniVault has no command for this. Losing the master key means losing every secret.

## API

Send `Authorization: Bearer <token>`. `POST /projects` needs the admin token, and everything else needs a project token. A token without enough access gets a 403.

| Method | Path | Input |
| --- | --- | --- |
| POST | `/projects` | `name`, optional `slug` |
| GET | `/projects/current` | |
| GET | `/projects/:id/environments` | |
| POST | `/folders` | `env`, `path` of the parent, `name` |
| GET | `/secrets?env=dev&path=/` | add `&values=true` to include values |
| POST | `/secrets` | `env`, `path`, `key`, `value` |
| GET, PATCH, DELETE | `/secrets/:id` | PATCH takes `value` |
| GET | `/secrets/:id/versions` | `?values=true` to include values |
| POST | `/secrets/:id/rollback` | `version` |
| POST | `/imports` | `env`, `path`, `sourceEnv`, `sourcePath` |
| DELETE | `/imports/:id` | |
| GET | `/tokens` | owner only |
| POST | `/tokens` | owner only: `name`, `access`, optional `env` |
| DELETE | `/tokens/:id` | owner only |
| GET | `/audit` | owner only: optional `limit`, `before` (an event id) and `key` |

For example, this creates a folder. `TOKEN` is your project token:

```sh
curl -s localhost:4000/folders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"env": "dev", "path": "/", "name": "api"}'
```

Bad requests get a 4xx with a clear message. A stored value that fails its integrity check gets a 500 with the code `DECRYPTION_FAILED`, because the request was fine and the data was not.

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Server that restarts when you change code |
| `npm run dev:web` | Web page that updates when you change code |
| `npm test` | Run the tests, in their own database |
| `npm run typecheck` | Check the types |
| `npm run build` | Build the server, CLI and web page |
| `npm run migrate` | Update the database tables without starting the server |
| `npm run db:down` | Stop the database. Your data is kept |
| `docker build -t minivault .` | Build the Docker image |

To see that the database only holds encrypted values:

```sh
docker compose exec db psql -U minivault -c \
  "SELECT key, version, encode(ciphertext, 'hex') AS stored FROM secrets JOIN secret_versions ON secret_id = secrets.id"
```

## Known limits

- No security expert has checked this code.
- Whoever controls the database can change the record of who did what, and nothing removes old events.
- No user accounts, rate limits or key rotation, and the server speaks plain HTTP on localhost only.
- Someone who can write to the database could swap two encrypted values of the same project unnoticed. Binding each value to its secret with GCM's "additional data" would prevent that.
- `minivault login` saves the project token in `~/.minivault/config.json`, readable only by you.
- `secrets set KEY=value` leaves the value in your shell history.
- Removing an import leaves a gap in the positions. The order stays correct.

## License

[MIT](LICENSE)
