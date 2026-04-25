import { Worker } from 'bullmq';
import axios from 'axios';
import { redisConnection } from '../config/redis.js';
import { db } from '../db/connection.js';
import { warmupQueue } from '../queues/index.js';
import dotenv from 'dotenv';
dotenv.config();

const WEBSHARE_API_KEY = process.env.WEBSHARE_API_KEY;

export const proxySyncWorker = new Worker('proxy-sync', async (job) => {
    console.log('[SYNC] Starting Webshare Proxy Sync...');
    if (!WEBSHARE_API_KEY || WEBSHARE_API_KEY === 'your_webshare_api_key_here') {
      console.error('[SYNC] webshare API Key is missing. Skipping sync.');
      return;
    }

    try {
        const response = await axios.get('https://proxy.webshare.io/api/v2/proxy/list/?mode=direct&page=1&page_size=100', {
            headers: {
                Authorization: `Token ${WEBSHARE_API_KEY}`
            }
        });

        const proxies = response.data.results || [];
        console.log(`[SYNC] Fetched ${proxies.length} proxies from Webshare.`);

        for (const proxy of proxies) {
            await handleProxy(proxy);
        }

        console.log('[SYNC] Proxy Sync Completed.');
    } catch (error) {
        console.error('[SYNC] Error fetching from Webshare:', error?.response?.data || error.message);
        throw error;
    }

}, { connection: redisConnection });

async function handleProxy(proxy) {
    const { proxy_address: host, port, username, password, country_code } = proxy;
  
    // ── একটাই query — নতুন না পুরনো সব বুঝবে ──
    const [rows] = await db.execute(
      'SELECT id, status, strike_count FROM proxies WHERE host = ? AND port = ?',
      [host, port]
    );
    const existing = rows[0];
  
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    // CASE 1: একদম নতুন proxy
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    if (!existing) {
      const [result] = await db.execute(
        `INSERT INTO proxies
         (id, host, port, username, password, status, strike_count, geo_country, source, created_at)
         VALUES (UUID(), ?, ?, ?, ?, 'PENDING', 0, ?, 'webshare', NOW())`,
        [host, port, username, password, country_code]
      );
  
      const [newProxy] = await db.execute(
        'SELECT id FROM proxies WHERE host = ? AND port = ?', [host, port]
      );
      await warmupQueue.add('check', { proxyId: newProxy[0].id });
      console.log(`[NEW] ${host}:${port} → PENDING`);
      return;
    }
  
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    // CASE 2: আগে DEAD ছিল → reset
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    if (existing.status === 'DEAD') {
      await db.execute(
        `UPDATE proxies
         SET status = 'PENDING', strike_count = 0,
             cooldown_until = NULL, request_count = 0,
             updated_at = NOW()
         WHERE id = ?`,
        [existing.id]
      );
  
      await warmupQueue.add('check', { proxyId: existing.id });
      console.log(`[RESET] ${host}:${port} DEAD → PENDING`);
      return;
    }
  
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    // CASE 3: BLOCKED → strike check
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    if (existing.status === 'BLOCKED') {
      if (existing.strike_count >= 3) {
        await db.execute(
          "UPDATE proxies SET status = 'DEAD', updated_at = NOW() WHERE id = ?",
          [existing.id]
        );
        console.log(`[DEAD] ${host}:${port} strike=${existing.strike_count} → DEAD`);
      } else {
        console.log(`[BLOCKED] ${host}:${port} strike=${existing.strike_count} → skip`);
      }
      return;
    }
  
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    // CASE 4: ACTIVE / WARMUP / COOLDOWN → ছুঁয়ো না
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━
    console.log(`[SKIP] ${host}:${port} status=${existing.status}`);
  }
  
proxySyncWorker.on('failed', (job, err) => {
    console.error(`[SYNC] Job Failed: ${err.message}`);
});
