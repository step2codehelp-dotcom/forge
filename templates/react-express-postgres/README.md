# My App

Made with Forge.

## What you need

- Node.js LTS (22.13 or newer) from https://nodejs.org
- Docker Desktop from https://www.docker.com (runs the Postgres database)

## Run it on Windows

Open PowerShell in this folder, then:

```
docker compose up -d
npm install
copy .env.example .env
npm run seed
npm run dev
```

## Run it on Mac or Linux

Open a terminal in this folder, then:

```
docker compose up -d
npm install
cp .env.example .env
npm run seed
npm run dev
```

Then open http://localhost:5173. The API runs on http://localhost:3001.

Stop the database with `docker compose down`. Your data stays in a Docker volume.

## Other commands

| Command | What it does |
|---|---|
| `npm test` | Runs the smoke tests |
| `npm run build` | Builds the frontend into `dist/` |
| `npm start` | Serves the built app and the API on http://localhost:3001 |
| `npm run seed` | Adds sample data |
