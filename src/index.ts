import { BotFrameworkAdapter } from 'botbuilder';
import { SimpleCredentialProvider } from 'botframework-connector';
import { config, validateConfig } from './config';
import { DailySummaryBot } from './bot';
import { database } from './database';
import { conversationStore } from './conversationStore';
import { scheduler } from './scheduler';
import logger from './logger';

// Validate configuration on startup
try {
  validateConfig();
} catch (error: any) {
  logger.error('Configuration validation failed', error);
  process.exit(1);
}

// Create adapter
// For local development with Bot Framework Emulator, allow empty credentials
const adapterConfig: any = {
  appId: config.bot.id || process.env.MICROSOFT_APP_ID,
  appPassword: config.bot.password || process.env.MICROSOFT_APP_PASSWORD,
};

// Add tenant ID if provided (for Single Tenant apps)
if (config.graph.tenantId) {
  adapterConfig.channelAuthTenant = config.graph.tenantId;
}

// For local emulator, allow bypassing authentication
if (process.env.NODE_ENV === 'development' || !adapterConfig.appId) {
  adapterConfig.credentialProvider = {
    isValidAppId: () => Promise.resolve(true),
    getAppPassword: () => Promise.resolve(adapterConfig.appPassword || ''),
  };
}

const adapter = new BotFrameworkAdapter(adapterConfig);

// Error handling
adapter.onTurnError = async (context, error) => {
  logger.error('Unhandled error in bot', { 
    error: error.message, 
    stack: error.stack,
    activity: context.activity 
  });
  try {
    await context.sendActivity('Sorry, I encountered an error. Please try again.');
  } catch (sendError) {
    logger.error('Failed to send error message', sendError);
  }
};

// Create bot instance (pass adapter for OAuth)
const bot = new DailySummaryBot(adapter);

// Initialize database and conversation store
Promise.all([
  database.initialize(),
  conversationStore.initialize(),
])
  .then(() => {
    logger.info('Database and conversation store initialized');
    
    // Start scheduler
    scheduler.start(adapter);
    
    logger.info('Bot is ready!');
  })
  .catch((error) => {
    logger.error('Failed to initialize', error);
    process.exit(1);
  });

// HTTP server setup (for Azure Functions or Express)
export const requestHandler = async (req: any, res: any) => {
  try {
    logger.info(`Received ${req.method} request to ${req.path || req.url}`);
    logger.info(`Headers: ${JSON.stringify(req.headers)}`);
    
    await adapter.processActivity(req, res, async (context) => {
      logger.info(`Processing activity: ${context.activity.type}, from: ${context.activity.from?.name}`);
      await bot.run(context);
    });
  } catch (error: any) {
    logger.error('Error processing activity', { 
      error: error.message, 
      stack: error.stack,
      code: error.code,
      statusCode: error.statusCode
    });
    if (!res.headersSent) {
      const statusCode = error.statusCode || 500;
      res.status(statusCode).json({ 
        error: error.message || 'Internal Server Error',
        code: error.code 
      });
    }
  }
};

// For local development with Express
if (require.main === module) {
  const express = require('express');
  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  
  // Health check endpoint
  app.get('/health', (req: any, res: any) => {
    res.status(200).json({ status: 'ok', botId: config.bot.id.substring(0, 8) + '...' });
  });
  
  // Test endpoint to verify server is running
  app.get('/api/test', (req: any, res: any) => {
    res.status(200).json({ 
      message: 'Bot server is running',
      botId: config.bot.id.substring(0, 8) + '...',
      endpoint: '/api/messages'
    });
  });
  
  // Bot messages endpoint
  app.post('/api/messages', requestHandler);
  
  // Handle all other routes
  app.get('*', (req: any, res: any) => {
    res.status(404).send('Not Found');
  });

  const port = process.env.PORT || 3978;
  app.listen(port, () => {
    logger.info(`Server listening on port ${port}`);
    logger.info(`Health check: http://localhost:${port}/health`);
    logger.info(`Bot endpoint: http://localhost:${port}/api/messages`);
  });
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully...');
  scheduler.stop();
  await database.close();
  await conversationStore.close();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully...');
  scheduler.stop();
  await database.close();
  await conversationStore.close();
  process.exit(0);
});

