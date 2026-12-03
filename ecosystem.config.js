// pm2 process definition. Start with: pm2 start ecosystem.config.js
// The app listens on port 3000 unless PORT is set when pm2 starts it: PORT=3010 pm2 start ecosystem.config.js
const port = process.env.PORT || 3000;

module.exports = {
  apps: [
    {
      name: "lbi-vehicle-sim",
      script: "node_modules/next/dist/bin/next",
      args: `start -p ${port} -H 127.0.0.1`,
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      max_memory_restart: "600M",
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
