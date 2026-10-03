import { createApp } from './app.js';
import { startBillingJobs } from './billing/jobs.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { startNotificationJob } from './notify/index.js';
import { attachRealtime } from './realtime/index.js';

const server = createApp().listen(config.PORT, () => {
  console.log(`POS backend chạy tại http://localhost:${config.PORT}`);
});
const realtime = attachRealtime(server);
startBillingJobs();
startNotificationJob();

function shutdown() {
  void realtime.close().then(() => server.close(() => void pool.end().then(() => process.exit(0))));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
