// pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [{
    name: 'uq-api',
    cwd: __dirname + '/../backend',
    script: 'src/server.js',
    instances: 1,            // pembatas login in-memory: tetap 1 instance
    max_memory_restart: '400M',
    env: { NODE_ENV: 'production' },
  }],
};
