import { Queue } from 'bullmq';
import { redisConnection } from '../config/redis.js';

export const proxySyncQueue = new Queue('proxy-sync', { connection: redisConnection });
export const warmupQueue    = new Queue('warmup',     { connection: redisConnection });
export const scraperQueue   = new Queue('scraper',    { connection: redisConnection });
export const cooldownQueue  = new Queue('cooldown',   { connection: redisConnection });

export async function setupCronJobs() {
    // Cron: proxy-sync run hourly
    await proxySyncQueue.add('hourly-sync', {}, {
      repeat: { pattern: '0 * * * *' },
      jobId: 'hourly-sync-job'  // fixed jobId to avoid duplicates
    });
    console.log('🕒 Cron jobs configured.');
}
