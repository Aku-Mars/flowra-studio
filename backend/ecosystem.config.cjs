module.exports = {
  apps: [
    {
      name: 'flowra-studio',
      script: 'server.js',
      cwd: __dirname,
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_restarts: 10,
      min_uptime: 10000,
      restart_delay: 3000,
      exp_backoff_restart_delay: 100,
      watch: false,
      max_memory_restart: '500M',
      kill_timeout: 15000,
      listen_timeout: 10000,
      time: true,
      merge_logs: true,
      out_file: '/var/log/flowra/flowra-out.log',
      error_file: '/var/log/flowra/flowra-error.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      env: {
        NODE_ENV: 'production',
        PORT: 3100,
        FLOWRA_TRUST_PROXY: '1',
        FLOWRA_DB_PATH: './db/database.sqlite',
        FLOWRA_DATA_DIR: '../data',
        FLOWRA_ALLOWED_ORIGINS: 'https://app.example.com,https://example.com,http://localhost:3000,http://localhost:3100,http://127.0.0.1:3000',
        FLOWRA_TELEGRAM_BOT_TOKEN: 'YOUR_TELEGRAM_BOT_TOKEN',
        TELEGRAM_BOT_TOKEN: 'YOUR_TELEGRAM_BOT_TOKEN'
      }
    }
  ]
};
