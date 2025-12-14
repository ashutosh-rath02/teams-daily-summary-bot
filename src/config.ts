import * as dotenv from 'dotenv';

dotenv.config();

export interface Config {
  bot: {
    id: string;
    password: string;
    endpoint: string;
  };
  graph: {
    tenantId: string;
    clientId: string;
    clientSecret: string;
    scope: string;
  };
  oauth: {
    connectionName?: string;
  };
  ai: {
    openaiApiKey: string;
    openaiModel: string;
  };
  database: {
    url?: string;
    host: string;
    port: number;
    name: string;
    user: string;
    password: string;
  };
  schedule: {
    endOfDayHour: number;
    endOfDayMinute: number;
    collectionIntervalMinutes: number;
  };
  logging: {
    level: string;
  };
}

export const config: Config = {
  bot: {
    id: process.env.BOT_ID || '',
    password: process.env.BOT_PASSWORD || '',
    endpoint: process.env.BOT_ENDPOINT || '',
  },
  graph: {
    tenantId: process.env.TENANT_ID || '',
    clientId: process.env.CLIENT_ID || '',
    clientSecret: process.env.CLIENT_SECRET || '',
    scope: process.env.GRAPH_API_SCOPE || 'https://graph.microsoft.com/.default',
  },
  oauth: {
    connectionName: process.env.OAUTH_CONNECTION_NAME,
  },
  ai: {
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4',
  },
  database: {
    url: process.env.DATABASE_URL,
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    name: process.env.DB_NAME || 'teams_summary',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
  },
  schedule: {
    endOfDayHour: parseInt(process.env.END_OF_DAY_HOUR || '17', 10),
    endOfDayMinute: parseInt(process.env.END_OF_DAY_MINUTE || '0', 10),
    collectionIntervalMinutes: parseInt(process.env.COLLECTION_INTERVAL_MINUTES || '60', 10),
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info',
  },
};

// Validate required configuration
export function validateConfig(): void {
  const required = [
    'bot.id',
    'bot.password',
    'graph.tenantId',
    'graph.clientId',
    'graph.clientSecret',
  ];

  const missing: string[] = [];

  if (!config.bot.id) missing.push('BOT_ID');
  if (!config.bot.password) missing.push('BOT_PASSWORD');
  if (!config.graph.tenantId) missing.push('TENANT_ID');
  if (!config.graph.clientId) missing.push('CLIENT_ID');
  if (!config.graph.clientSecret) missing.push('CLIENT_SECRET');

  if (!config.ai.openaiApiKey) missing.push('OPENAI_API_KEY');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

