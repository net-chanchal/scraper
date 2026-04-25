import { Worker } from 'bullmq';
import axios from 'axios';
import { redisConnection } from '../config/redis.js';
import { db } from '../db/connection.js';
import { warmupQueue } from '../queues/index.js';

export const warmupWorker = new Worker('warmup', async (job) => {
  const { proxyId } = job.data;

  // ── Step 1: DB থেকে proxy আনো ──
  const [rows] = await db.execute(
    `SELECT id, host, port, username, password, strike_count
     FROM proxies WHERE id = ? AND status = 'PENDING'`,
    [proxyId]
  );

  if (!rows.length) {
    console.log(`[WARMUP] Proxy ${proxyId} আর PENDING নেই — skip`);
    return;
  }

  const proxy = rows[0];

  // ── Step 2: Health check ──
  let success = false;
  try {
    const res = await axios.get('https://httpbin.org/ip', {
      proxy: {
        protocol: 'http',
        host: proxy.host,
        port: proxy.port,
        auth: { username: proxy.username, password: proxy.password }
      },
      timeout: 10_000  // 10 সেকেন্ড
    });

    // IP response আসছে কিনা confirm করো
    success = res.status === 200 && !!res.data?.origin;

  } catch (err) {
    success = false;
    console.log(`[WARMUP] ${proxy.host}:${proxy.port} → fail: ${err.message}`);
  }

  // ── Step 3: Result handle ──
  if (success) {
    // ACTIVE করো + scraper profile তৈরি করো
    await db.execute(
      `UPDATE proxies
       SET status = 'ACTIVE', warmup_done = true,
           last_used = NOW(), updated_at = NOW()
       WHERE id = ?`,
      [proxy.id]
    );

    await createScraperProfile(proxy.id);
    console.log(`[WARMUP] ${proxy.host}:${proxy.port} → ACTIVE`);

  } else {
    const newStrike = proxy.strike_count + 1;

    if (newStrike >= 3) {
      // ৩ বার fail → DEAD
      await db.execute(
        `UPDATE proxies SET status = 'DEAD', strike_count = ?
         WHERE id = ?`,
        [newStrike, proxy.id]
      );
      console.log(`[WARMUP] ${proxy.host}:${proxy.port} → DEAD (strike=${newStrike})`);

    } else {
      // আরো সুযোগ আছে → strike বাড়িয়ে 5 মিনিট পর retry
      await db.execute(
        `UPDATE proxies SET strike_count = ? WHERE id = ?`,
        [newStrike, proxy.id]
      );

      await warmupQueue.add(
        'check',
        { proxyId: proxy.id },
        { delay: 5 * 60 * 1000 }  // 5 মিনিট পর আবার চেষ্টা
      );
      console.log(`[WARMUP] ${proxy.host}:${proxy.port} → retry (strike=${newStrike})`);
    }
  }

}, {
  connection: redisConnection,
  concurrency: 10  // ১০টা proxy একসাথে warmup হবে
});

async function createScraperProfile(proxyId) {
    const userAgents = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/119.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
    ];
  
    const timezones = ['America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Tokyo'];
    const resolutions = ['1920x1080', '1366x768', '1440x900', '2560x1440'];
  
    await db.execute(
      `INSERT INTO scraper_profiles
       (id, proxy_id, user_agent, tls_fingerprint, timezone, language, screen_res, status, warmup_done)
       VALUES (UUID(), ?, ?, 'chrome_120', ?, 'en-US', ?, 'ACTIVE', true)`,
      [
        proxyId,
        userAgents[Math.floor(Math.random() * userAgents.length)],
        timezones[Math.floor(Math.random() * timezones.length)],
        resolutions[Math.floor(Math.random() * resolutions.length)],
      ]
    );
  }

warmupWorker.on('failed', (job, err) => {
    console.error(`[WARMUP] Job Failed: ${err.message}`);
});
