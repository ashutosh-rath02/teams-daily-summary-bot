import { Pool, QueryResult } from 'pg';
import { config } from './config';
import logger from './logger';

export interface DailyData {
  date: string;
  meetings: any[];
  chats: any[];
  messages: any[];
  tasks: any[];
  files: any[];
  calendar: any[];
  summary?: string;
}

class Database {
  private pool: Pool;

  constructor() {
    if (config.database.url) {
      logger.info(`Connecting to database using DATABASE_URL`);
      this.pool = new Pool({
        connectionString: config.database.url,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
        ssl: {
          rejectUnauthorized: false, // For Neon and other cloud providers
        },
      });
    } else {
      logger.info(`Connecting to database: ${config.database.host}:${config.database.port}/${config.database.name} as ${config.database.user}`);
      this.pool = new Pool({
        host: config.database.host,
        port: config.database.port,
        database: config.database.name,
        user: config.database.user,
        password: config.database.password,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      });
    }

    this.pool.on('error', (err) => {
      logger.error('Unexpected error on idle client', err);
    });
  }

  async initialize(): Promise<void> {
    let retries = 5;
    let delay = 1000;
    
    while (retries > 0) {
      try {
        // Test connection
        await this.pool.query('SELECT NOW()');
        logger.info('Database connection established');

        // Create tables
        await this.createTables();
        return;
      } catch (error: any) {
        retries--;
        const errorMsg = error.message || error.toString();
        logger.warn(`Database connection failed: ${errorMsg}, retrying in ${delay}ms... (${retries} retries left)`);
        if (retries === 0) {
          logger.error('Failed to initialize database after retries', error);
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2; // Exponential backoff
      }
    }
  }

  private async createTables(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS daily_data (
          date VARCHAR(10) PRIMARY KEY,
          meetings JSONB,
          chats JSONB,
          messages JSONB,
          tasks JSONB,
          files JSONB,
          calendar JSONB,
          summary TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS collected_data (
          id SERIAL PRIMARY KEY,
          date VARCHAR(10),
          data_type VARCHAR(50),
          data JSONB,
          collected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_collected_data_date ON collected_data(date)
      `);

      logger.info('Database tables created');
    } finally {
      client.release();
    }
  }

  async saveDailyData(data: DailyData): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(
        `INSERT INTO daily_data 
         (date, meetings, chats, messages, tasks, files, calendar, summary, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
         ON CONFLICT (date) 
         DO UPDATE SET 
           meetings = EXCLUDED.meetings,
           chats = EXCLUDED.chats,
           messages = EXCLUDED.messages,
           tasks = EXCLUDED.tasks,
           files = EXCLUDED.files,
           calendar = EXCLUDED.calendar,
           summary = EXCLUDED.summary,
           updated_at = CURRENT_TIMESTAMP`,
        [
          data.date,
          JSON.stringify(data.meetings),
          JSON.stringify(data.chats),
          JSON.stringify(data.messages),
          JSON.stringify(data.tasks),
          JSON.stringify(data.files),
          JSON.stringify(data.calendar),
          data.summary || null,
        ]
      );

      logger.info(`Saved daily data for ${data.date}`);
    } finally {
      client.release();
    }
  }

  async getDailyData(date: string): Promise<DailyData | null> {
    const client = await this.pool.connect();
    try {
      const result = await client.query('SELECT * FROM daily_data WHERE date = $1', [date]);

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      return {
        date: row.date,
        meetings: row.meetings || [],
        chats: row.chats || [],
        messages: row.messages || [],
        tasks: row.tasks || [],
        files: row.files || [],
        calendar: row.calendar || [],
        summary: row.summary || undefined,
      };
    } finally {
      client.release();
    }
  }

  async saveCollectedData(date: string, dataType: string, data: any): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(
        `INSERT INTO collected_data (date, data_type, data)
         VALUES ($1, $2, $3)`,
        [date, dataType, JSON.stringify(data)]
      );
    } finally {
      client.release();
    }
  }

  async getTodayData(): Promise<DailyData | null> {
    const today = new Date().toISOString().split('T')[0];
    return this.getDailyData(today);
  }

  async close(): Promise<void> {
    await this.pool.end();
    logger.info('Database connection pool closed');
  }
}

export const database = new Database();
