import { env } from 'cloudflare:workers';
import { httpServerHandler } from 'cloudflare:node';
import pg from 'pg';
import { createApp } from './server.js';

const { Client } = pg;
const PORT = 8787;

function createHyperdrivePool(connectionString) {
  if (!connectionString) throw new Error('HYPERDRIVE binding is required');

  async function openClient() {
    const client = new Client({ connectionString });
    await client.connect();
    return client;
  }

  return {
    async query(...args) {
      const client = await openClient();
      try {
        return await client.query(...args);
      } finally {
        await client.end();
      }
    },
    async connect() {
      const client = await openClient();
      let released = false;
      return {
        query: (...args) => client.query(...args),
        release() {
          if (released) return;
          released = true;
          client.end().catch(error => {
            console.error(JSON.stringify({
              event: 'hyperdrive_client_close_failed',
              error_name: typeof error?.name === 'string' ? error.name : 'Error'
            }));
          });
        }
      };
    }
  };
}

const databaseUrl = env.HYPERDRIVE?.connectionString;
const pool = createHyperdrivePool(databaseUrl);
const appEnv = {
  DATABASE_URL: databaseUrl,
  ADMIN_USERNAME: env.ADMIN_USERNAME,
  ADMIN_PASSWORD: env.ADMIN_PASSWORD,
  JWT_SECRET: env.JWT_SECRET,
  APP_ORIGIN: env.APP_ORIGIN || 'https://bakry-erp.github.io',
  BACKUP_ENCRYPTION_KEY: env.BACKUP_ENCRYPTION_KEY || env.JWT_SECRET,
  BAKRY_BACKUPS: env.BAKRY_BACKUPS,
  NODE_ENV: 'production'
};

const app = createApp({ pool, env: appEnv });
app.listen(PORT);

export default httpServerHandler({ port: PORT });
