import dotenv from 'dotenv';
import { defineConfig, env } from 'prisma/config';

// Load .env from monorepo root (adjust path if needed)
dotenv.config({ path: '../../.env' });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});

