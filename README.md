# MiniVault

**Learning project inspired by Infisical. Do not store real secrets in it.**

MiniVault is a small secrets manager. It stores encrypted secrets per project and environment, and puts them into an app when the app starts. It is not connected to or endorsed by Infisical.

- Projects with `dev`, `staging` and `prod`, and nested folders
- AES-256-GCM envelope encryption
- Version history and rollback
- Imports from one folder into another
- A CLI that runs any app with its secrets
- One web page to view and edit secrets

Built with TypeScript, Fastify, Postgres, Knex, Zod and React.

## Try it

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
| [src/server/db/migrations](src/server/db/migrations) | The seven tables |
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

## The import race

Imports in a folder have an order, and new ones go last. This recreates a real bug, [Infisical #9466](https://github.com/Infisical/infisical/issues/9466).

**The simple way** reads the last position and inserts the next one, inside a transaction:

```ts
const last = await importDAL.findLastPosition(destination.id, tx);
return importDAL.create({ ..., position: last + 1 }, tx);
```

**What breaks:** with 20 imports at the same moment, 16 to 19 of them failed in each run. The error was `duplicate key value violates unique constraint "secret_imports_position_unique"`, returned as a 500.

**Why:** the first line is the problem. Two requests can both read "the last position is 3" before either has saved, so both insert 4. The unique rule accepts one and rejects the other.

**Why the transaction doesn't help:** a transaction makes its changes succeed or fail together. It doesn't make others wait. In Postgres's default mode, Read Committed, a plain read takes no lock that stops another transaction from reading the same rows.

**The fix** is to lock the destination folder's row before reading. The second request waits until the first has committed, and then reads the new last position.

`npm run race` compares the options, with 20 imports at once in every round:

| Option | Failed imports | Failed when folders import each other |
| --- | --- | --- |
| No lock | 947 of 1000 | 0 of 200 |
| Advisory lock | 0 of 1000 | 0 of 200 |
| Row lock, `FOR UPDATE` | 0 of 1000 | **100 of 200** |
| Row lock, `FOR NO KEY UPDATE` | 0 of 1000 | 0 of 200 |

**Why `FOR UPDATE` is not enough here:** inserting an import also makes Postgres check that the source folder exists, which takes a small lock on *that* folder's row. `FOR UPDATE` blocks it. If A imports B while B imports A, each holds its own folder and waits for the other: a deadlock. `FOR NO KEY UPDATE` still makes imports into the same folder wait, but lets that check through.

**Why not the advisory lock?** It works too. But it locks a number that only this code knows the meaning of, while the row lock is on the folder itself and also shows whether the folder still exists.

The [race test](test/import-race.test.ts) runs 50 times in a row on every `npm test`. Every import has to succeed, with positions 1 to 20 and no gaps.

## API

Send `Authorization: Bearer <token>`. `POST /projects` needs the admin token, and everything else needs a project token.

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

Bad requests get a 4xx with a clear message. A stored value that fails its integrity check gets a 500 with the code `DECRYPTION_FAILED`, because the request was fine and the data was not.

## Development

```sh
npm run dev        # server, restarts on changes
npm run dev:web    # web page with live reload
npm test           # uses its own database, minivault_test
npm run typecheck
npm run race       # the comparison above, about 20 seconds
```

To see that the database only holds encrypted values:

```sh
docker compose exec db psql -U minivault -c \
  "SELECT key, version, encode(ciphertext, 'hex') AS stored FROM secrets JOIN secret_versions ON secret_id = secrets.id"
```

## Known limits

- No users, roles, audit log, rate limits or key rotation, and the server speaks plain HTTP on localhost only.
- Someone who can write to the database could swap two encrypted values of the same project unnoticed. Binding each value to its secret with GCM's "additional data" would prevent that.
- `minivault login` saves the project token in `~/.minivault/config.json`, readable only by you.
- `secrets set KEY=value` leaves the value in your shell history.
- Removing an import leaves a gap in the positions. The order stays correct.
