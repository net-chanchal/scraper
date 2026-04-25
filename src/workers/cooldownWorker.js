import { Worker } from 'bullmq';
import { redisConnection } from '../config/redis.js';
import { db } from '../db/connection.js';

export const cooldownWorker = new Worker('cooldown', async (job) => {
    const { proxyId } = job.data;
    
    console.log(`[COOLDOWN] Restoring proxy ${proxyId} to ACTIVE state`);

    await db.execute(
        `UPDATE proxies 
         SET status = 'ACTIVE', cooldown_until = NULL, updated_at = NOW() 
         WHERE id = ?`,
        [proxyId]
    );

}, { connection: redisConnection });

cooldownWorker.on('failed', (job, err) => {
    console.error(`[COOLDOWN] Job Failed: ${err.message}`);
});
