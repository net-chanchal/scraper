# TikTok Scraper Distributed System

A highly scalable, reliable, and distributed system for scraping TikTok data using Node.js, Express, BullMQ, Redis, and MySQL. This architecture is designed to handle a large pool of proxies and execute high-concurrency requests securely while mimicking genuine browser sessions.

## Features

- **Distributed Queuing (BullMQ & Redis):** Separates concerns into specialized workers (Proxy Sync, Warmup, Scrape, Cooldown) for massive parallel processing.
- **Smart Proxy Management:** Polls Webshare API periodically, maintains state machines for IP addresses (`PENDING`, `ACTIVE`, `COOLDOWN`, `BLOCKED`, `DEAD`), and restricts usage with soft bans/strikes to prevent mass-blocking.
- **Zero Race Condition DB Upserts:** Optimized `mysql2` routines and explicit status checks prevent concurrent workers from utilizing the same idle data simultaneously.
- **Persistent Anti-Bot Profiles:** Every active proxy gets rigidly bound to a fake browser fingerprint (User-Agent, Timezone, Screen Resolution) to evade TikTok's behavioral bot-detection.
- **Automated Health Checks:** Proxies are strictly verified against HTTPBin before ever being allowed to touch a TikTok endpoint.

## Architecture & Workers

* **Express API** (`src/app.js`): Exposes REST endpoints to trigger scrapes manually or observe system health/metrics. Serves as the master Node process booting the Cron schedules.
* **Proxy Sync Worker** (`src/workers/proxySyncWorker.js`): Fetches proxy lists from Webshare API and integrates new proxies into the database. Pushes to `warmup` queue.
* **Warmup Worker** (`src/workers/warmupWorker.js`): Checks proxy viability and generates bound browser properties mapping to the specific IP. Pushes viable IPs to `ACTIVE` state.
* **Scraper Worker** (`src/workers/scraperWorker.js`): Claims the *oldest* `ACTIVE` proxy, spoofs HTTP headers, hits the TikTok target, records the metadata, and routes to cooldown after every 50 successful hits.
* **Cooldown Worker** (`src/workers/cooldownWorker.js`): Enforces rate limits by holding proxies in purgatory for ~15 minutes before re-releasing them into the wild.

## Quick Start Guide

### Prerequisites

Ensure you have the following installed & running on your host machine:
* Node.js (v18+)
* Redis Server (default port: 6379)
* MySQL Server (default port: 3306)

### 1. Installation

Clone the repository and install dependencies:

```bash
npm install
```

### 2. Configuration

Copy the sample environment file to `.env` and fill in your keys and database credentials where required:

```bash
cp .env.example .env
```

Ensure your `WEBSHARE_API_KEY` is fully valid or the initial proxy sync will abort cleanly.

### 3. Database Initialization

Execute the table scaffolding file within your MySQL instance to create the necessary tables, indexes, and relations:

```bash
mysql -u root -p < src/db/schema.sql
```

### 4. Running the System Locally

To fully observe the system in isolated shells, boot the API and the individual workers independently.

**Start the Master API (Handles Cron Jobs & API Routing):**
```bash
npm start
```

**Start the Worker Nodes:**
Open multiple terminal windows and run:
```bash
npm run worker:sync
npm run worker:warmup
npm run worker:scraper
npm run worker:cooldown
```

### 5. Production Scaling (Million-User Capacity)

To scale, deploy the Node servers and queue consumers using `pm2` with cluster mode enabled. 

Example starting 4 concurrent `scraper` processors (effectively pulling 50 concurrent jobs *per* instance):

```bash
pm2 start src/workers/scraperWorker.js -i 4 --name "tiktok-scraper-pool"
```

*Ensure your underlying MySQL host and Redis cache layer are robust enough to handle the sheer volume of indexing operations before initiating massive concurrent syncs.*
