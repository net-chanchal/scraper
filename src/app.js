import express from 'express';
import dotenv from 'dotenv';
import { db } from './db/connection.js';
import { setupCronJobs, scraperQueue } from './queues/index.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// API: Health endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'OK', message: 'TikTok Scraper API is running.' });
});

// API: Manually trigger a scrape task
app.post('/api/scrape', async (req, res) => {
    const { targetUrl } = req.body;
    
    try {
        const job = await scraperQueue.add('on-demand-scrape', {
            targetUrl: targetUrl || 'https://www.tiktok.com/@tiktok'
        });
        
        res.json({ success: true, jobId: job.id, message: `Scrape job added to queue` });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// API: Stats endpoint
app.get('/api/stats', async (req, res) => {
    try {
        const [proxyStats] = await db.execute(`
            SELECT status, COUNT(*) as count 
            FROM proxies 
            GROUP BY status
        `);
        
        const [logStats] = await db.execute(`
            SELECT COUNT(*) as total_requests,
                   SUM(CASE WHEN status_code = 403 THEN 1 ELSE 0 END) as blocks
            FROM request_logs
        `);
        
        res.json({ success: true, proxyStats, logStats: logStats[0] });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.listen(PORT, async () => {
    console.log(`🚀 API Server running on port ${PORT}`);
    
    // Initialize standard cron schedules on boot (e.g., proxy-sync hourly)
    await setupCronJobs();
});
