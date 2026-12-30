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

## Run it with Docker

You run your own copy, so the database and keys stay with you. You need Docker, plus Node 22 or newer for the `minivault` command.

**1. Start the server**

```sh
mkdir minivault && cd minivault
curl -fsSO https://raw.githubusercontent.com/Paribesh01/MiniVault/main/docker/docker-compose.yml

# Creates your own random keys. Does nothing if .env already exists.
[ -f .env ] || printf 'MASTER_KEY=%s\nADMIN_TOKEN=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
chmod 600 .env

docker compose up -d --wait
```

**2. Create a project**

```sh
npm install -g @paribeshn/minivault
minivault projects create "My app"   # asks for the ADMIN_TOKEN from .env
minivault login                      # paste the project token you just got
```

**3. Use it**

```sh
minivault secrets set API_KEY=hello --env dev
minivault run --env dev -- npm start
```

The web page is at http://localhost:4000 and opens with the same project token.

**Keep a copy of `.env`.** Without its master key, your saved secrets can't be read. `docker compose down` stops MiniVault and keeps your data. `docker compose down -v` deletes the data.

**Sharing one server:** it only accepts connections from its own computer. To let others in, put a web server with HTTPS, such as Caddy or nginx, in front of it. Never open it to a network without HTTPS, because secrets would travel unprotected.

## Run it from the code

You need Node 22 or newer and Docker.

```sh
npm install
npm run setup     # writes .env with a new master key and admin token
npm run db:up     # Postgres in Docker, on port 5433
npm run build
npm start         # http://localhost:4000, creates the tables on first start
```

In a second terminal, create a project. The answer contains its token, which is shown only once.

```sh
curl -s localhost:4000/projects \
  -H "Authorization: Bearer $(grep ^ADMIN_TOKEN= .env | cut -d= -f2)" \
  -H "Content-Type: application/json" \
  -d '{"name": "Demo shop"}'
```

Paste the token into the web page at http://localhost:4000, or use the CLI:

```sh
npm link          # makes the "minivault" command available
minivault login   # asks for the token

cd examples/demo-app
npm start         # crashes: DATABASE_URL is missing
minivault secrets set DATABASE_URL=postgres://app:pw@db.internal/shop --env dev
minivault run --env dev -- npm start
```

## Tokens

A project starts with one **owner** token. Use it to make a separate token for each person and app, with only the access they need:

```sh
minivault tokens create "Live app" --env prod                     # can only read prod
minivault tokens create "Ram's laptop" --access write --env dev   # can read and change dev
minivault tokens list
minivault tokens cancel "Ram's laptop"                            # stops working at once
```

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
minivault audit                  # the last 50 events
minivault audit --key API_KEY    # who touched this secret?
```

```
12/30/2026, 2:15:04 PM  Ram's laptop  secret.read  dev:/  API_KEY, DATABASE_URL
```

It holds names, never values. Looking at names only and refused requests are not recorded. If an event can't be saved, the read or change doesn't happen either.

## Backups

Run these on the server, in the folder with `docker-compose.yml`:

```sh
minivault backup                 # saves minivault-<date>.dump
minivault restore <file>         # replaces everything, asks first
docker compose restart minivault # after a restore
```

Secrets stay encrypted in the backup, but names, projects and the record of who did what are readable. **The master key is not in it.** Keep a copy of `.env` somewhere else: without it a backup is useless, and anyone with both can read every secret.

A restore first saves what you had to `before-restore-<date>.dump`. It also brings back tokens that were cancelled after the backup was made, so cancel those again.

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

Bad requests get a 4xx with a clear message. A stored value that fails its integrity check gets a 500 with the code `DECRYPTION_FAILED`, because the request was fine and the data was not.

## Development

```sh
npm run dev        # server, restarts on changes
npm run dev:web    # web page with live reload
npm test           # uses its own database, minivault_test
npm run typecheck
docker build -t minivault .
```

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
