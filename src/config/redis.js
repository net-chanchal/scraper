import { Redis } from 'ioredis';
import dotenv from 'dotenv';
dotenv.config();

export const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
  maxRetriesPerRequest: null, // Required by BullMQ
};

// Also export a raw ioredis instance if we need general caching later
export const redisClient = new Redis(redisConnection);

redisClient.on('connect', () => {
    console.log('✅ Connected to Redis');
});

redisClient.on('error', (err) => {
    console.error('❌ Redis Connection Error:', err.message);
});
