import { ConversationReference } from 'botbuilder';
import { Pool } from 'pg';
import { config } from './config';
import logger from './logger';

class ConversationStore {
  private pool: Pool;

  constructor() {
    if (config.database.url) {
      logger.info(`Connecting conversation store using DATABASE_URL`);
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
      logger.info(`Connecting conversation store to database: ${config.database.host}:${config.database.port}/${config.database.name}`);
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
      logger.error('Unexpected error on idle client in conversation store', err);
    });
  }

  async initialize(): Promise<void> {
    let retries = 5;
    let delay = 1000;
    
    while (retries > 0) {
      try {
        await this.createTable();
        logger.info('Conversation store initialized');
        return;
      } catch (error: any) {
        retries--;
        const errorMsg = error.message || error.toString();
        logger.warn(`Conversation store connection failed: ${errorMsg}, retrying in ${delay}ms... (${retries} retries left)`);
        if (retries === 0) {
          logger.error('Failed to initialize conversation store after retries', error);
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2; // Exponential backoff
      }
    }
  }

  private async createTable(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS conversation_references (
          user_id VARCHAR(255) PRIMARY KEY,
          conversation_reference JSONB,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      logger.info('Conversation references table created');
    } finally {
      client.release();
    }
  }

  async saveConversationReference(userId: string, reference: ConversationReference): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(
        `INSERT INTO conversation_references 
         (user_id, conversation_reference, updated_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id) 
         DO UPDATE SET 
           conversation_reference = EXCLUDED.conversation_reference,
           updated_at = CURRENT_TIMESTAMP`,
        [userId, JSON.stringify(reference)]
      );

      logger.info(`Saved conversation reference for user ${userId}`);
    } finally {
      client.release();
    }
  }

  async getConversationReference(userId: string): Promise<ConversationReference | null> {
    const client = await this.pool.connect();
    try {
      const result = await client.query(
        'SELECT conversation_reference FROM conversation_references WHERE user_id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0].conversation_reference as ConversationReference;
    } finally {
      client.release();
    }
  }

  async getAllConversationReferences(): Promise<Map<string, ConversationReference>> {
    const client = await this.pool.connect();
    try {
      const result = await client.query('SELECT user_id, conversation_reference FROM conversation_references');

      const references = new Map<string, ConversationReference>();
      for (const row of result.rows) {
        references.set(row.user_id, row.conversation_reference as ConversationReference);
      }

      return references;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
    logger.info('Conversation store connection pool closed');
  }
}

export const conversationStore = new ConversationStore();
