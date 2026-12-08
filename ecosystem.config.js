// pm2 process definition. Start with: pm2 start ecosystem.config.js
//
// The port is taken, in this order, from: PORT given on the command line
// (PORT=3110 pm2 start ecosystem.config.js), a PORT line in .env, or 3000.
// It has to be worked out here: Next.js chooses its port before it reads .env.
const fs = require("fs");
const path = require("path");

function portFromEnvFile() {
  try {
    const line = fs
      .readFileSync(path.join(__dirname, ".env"), "utf8")
      .split(/\r?\n/)
      .find((l) => /^\s*PORT\s*=/.test(l));
    const value = line ? line.split("=")[1].trim().replace(/^["']|["']$/g, "") : "";
    return /^\d+$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

const port = process.env.PORT || portFromEnvFile() || 3000;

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
