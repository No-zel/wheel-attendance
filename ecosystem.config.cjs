module.exports = {
  apps: [
    {
      name: 'wheel-attendance',
      cwd: __dirname,
      script: 'apps/server/dist/index.js',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '512M',
      kill_timeout: 10000,
      time: true,
    },
  ],
};
