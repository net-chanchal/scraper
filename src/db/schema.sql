-- Create the database if it doesn't exist
CREATE DATABASE IF NOT EXISTS tiktok_scraper;
USE tiktok_scraper;

-- Proxies Table
CREATE TABLE IF NOT EXISTS proxies (
    id CHAR(36) PRIMARY KEY,
    host VARCHAR(255) NOT NULL,
    port INT NOT NULL,
    username VARCHAR(255),
    password VARCHAR(255),
    status VARCHAR(50) DEFAULT 'PENDING',
    request_count INT DEFAULT 0,
    strike_count INT DEFAULT 0,
    cooldown_until TIMESTAMP NULL,
    last_used TIMESTAMP NULL,
    geo_country VARCHAR(10) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    source VARCHAR(50) DEFAULT 'webshare',
    warmup_done BOOLEAN DEFAULT FALSE,
    UNIQUE KEY uk_host_port (host, port)
);

-- Indexes for performance
CREATE INDEX idx_status ON proxies (status);
CREATE INDEX idx_last_used ON proxies (last_used);

-- Scraper Profiles Table (1:1 with Proxies)
CREATE TABLE IF NOT EXISTS scraper_profiles (
    id CHAR(36) PRIMARY KEY,
    proxy_id CHAR(36) NOT NULL,
    user_agent TEXT NOT NULL,
    tls_fingerprint VARCHAR(255) NOT NULL,
    timezone VARCHAR(50) NOT NULL,
    language VARCHAR(50) DEFAULT 'en-US',
    screen_res VARCHAR(50) NOT NULL,
    status VARCHAR(50) DEFAULT 'ACTIVE',
    warmup_done BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (proxy_id) REFERENCES proxies(id) ON DELETE CASCADE
);

-- Request Logs Table (1:N with Proxies)
CREATE TABLE IF NOT EXISTS request_logs (
    id CHAR(36) PRIMARY KEY,
    proxy_id CHAR(36) NOT NULL,
    profile_id CHAR(36) NOT NULL,
    url TEXT NOT NULL,
    status_code INT NULL,
    response_time_ms INT NULL,
    error_type VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (proxy_id) REFERENCES proxies(id) ON DELETE CASCADE,
    FOREIGN KEY (profile_id) REFERENCES scraper_profiles(id) ON DELETE CASCADE
);

-- Indexes for time range queries
CREATE INDEX idx_proxy_created ON request_logs (proxy_id, created_at);
