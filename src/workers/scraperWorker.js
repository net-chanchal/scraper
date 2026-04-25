import { Worker } from 'bullmq';
import axios from 'axios';
import { redisConnection } from '../config/redis.js';
import { db } from '../db/connection.js';
import { cooldownQueue } from '../queues/index.js';

async function getActiveProxy() {
  const [rows] = await db.execute(
    `SELECT p.id as proxy_id, p.host, p.port, p.username, p.password, p.request_count,
            sp.id as profile_id, sp.user_agent
     FROM proxies p
     JOIN scraper_profiles sp ON p.id = sp.proxy_id
     WHERE p.status = 'ACTIVE'
     ORDER BY p.last_used ASC
     LIMIT 1`
  );
  return rows[0]; // Can be undefined if no active proxies
}

export const scraperWorker = new Worker('scraper', async (job) => {
  const { targetUrl } = job.data;
  const proxy = await getActiveProxy();

  if (!proxy) {
    console.log('[SCRAPER] No ACTIVE proxies available. Delaying job.');
    throw new Error('No ACTIVE proxies available'); // Will retry according to bullmq settings
  }

  // Update last_used immediately so it goes to back of the line
  await db.execute('UPDATE proxies SET last_used = NOW() WHERE id = ?', [proxy.proxy_id]);

  const proxyConfig = {
      protocol: 'http',
      host: proxy.host,
      port: proxy.port,
      auth: { username: proxy.username, password: proxy.password }
  };

  const startTime = Date.now();
  let resultStatus = null;
  let errorType = null;

  try {
    const res = await axios.get(targetUrl || 'https://www.tiktok.com/@tiktok', {
        headers: {
            'User-Agent': proxy.user_agent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
            'Connection': 'keep-alive'
        },
        proxy: proxyConfig,
        timeout: 15_000,
        validateStatus: () => true // Resolve on all statuses to handle 403s manually
    });

    resultStatus = res.status;
    console.log(`[SCRAPER] Fetched ${targetUrl} via ${proxy.host}:${proxy.port} -> Status: ${res.status}`);

    if (res.status === 403) {
       // Mark blocked
       await db.execute("UPDATE proxies SET status = 'BLOCKED', updated_at = NOW() WHERE id = ?", [proxy.proxy_id]);
       // Will need proxy-sync to handle its strike increment on next pass or explicitly do it here. Let's do it here:
       await db.execute("UPDATE proxies SET strike_count = strike_count + 1 WHERE id = ?", [proxy.proxy_id]);
    } else {
        // Increment request count
        const newCount = proxy.request_count + 1;
        await db.execute('UPDATE proxies SET request_count = ? WHERE id = ?', [newCount, proxy.proxy_id]);

        if (newCount % 50 === 0) {
            // Push to cooldown queue
            await db.execute("UPDATE proxies SET status = 'COOLDOWN', cooldown_until = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id = ?", [proxy.proxy_id]);
            await cooldownQueue.add('cooldown', { proxyId: proxy.proxy_id }, { delay: 15 * 60 * 1000 });
            console.log(`[SCRAPER] Proxy ${proxy.host}:${proxy.port} entering COOLDOWN`);
        }
    }

  } catch (err) {
      resultStatus = 0;
      errorType = err.message;
      console.log(`[SCRAPER] Request failed: ${err.message}`);
      // Could arguably strike or block on absolute timeout failures too.
  }

  const responseTime = Date.now() - startTime;

  // Log Request
  await db.execute(
      `INSERT INTO request_logs (id, proxy_id, profile_id, url, status_code, response_time_ms, error_type)
       VALUES (UUID(), ?, ?, ?, ?, ?, ?)`,
      [proxy.proxy_id, proxy.profile_id, targetUrl || 'https://www.tiktok.com/@tiktok', resultStatus, responseTime, errorType]
  );

}, { connection: redisConnection, concurrency: 50 });

scraperWorker.on('failed', (job, err) => {
    // If it failed because no proxy, that's expected
});
