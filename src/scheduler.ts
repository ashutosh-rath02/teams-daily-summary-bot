import * as cron from 'node-cron';
import { dataCollector } from './dataCollector';
import { aiSummarizer } from './aiSummarizer';
import { database } from './database';
import { conversationStore } from './conversationStore';
import { config } from './config';
import logger from './logger';
import { BotFrameworkAdapter } from 'botbuilder';
import { ConversationReference } from 'botbuilder';

class Scheduler {
  private collectionInterval: NodeJS.Timeout | null = null;
  private endOfDayCron: cron.ScheduledTask | null = null;

  start(adapter: BotFrameworkAdapter): void {
    logger.info('Starting scheduler...');

    // Schedule hourly data collection
    const intervalMs = config.schedule.collectionIntervalMinutes * 60 * 1000;
    this.collectionInterval = setInterval(async () => {
      try {
        logger.info('Running scheduled data collection...');
        await dataCollector.collectAndMergeData();
      } catch (error) {
        logger.error('Error in scheduled data collection', error);
      }
    }, intervalMs);

    // Schedule end-of-day summary
    const hour = config.schedule.endOfDayHour;
    const minute = config.schedule.endOfDayMinute;
    const cronExpression = `${minute} ${hour} * * *`; // Every day at specified time

    this.endOfDayCron = cron.schedule(cronExpression, async () => {
      try {
        logger.info('Running end-of-day summary generation...');
        await this.generateAndSendEndOfDaySummary(adapter);
      } catch (error) {
        logger.error('Error generating end-of-day summary', error);
      }
    });

    logger.info(`Scheduler started. Collection every ${config.schedule.collectionIntervalMinutes} minutes. End-of-day summary at ${hour}:${minute.toString().padStart(2, '0')}`);
  }

  private async generateAndSendEndOfDaySummary(
    adapter: BotFrameworkAdapter
  ): Promise<void> {
    try {
      // Collect final data for the day
      await dataCollector.collectAndMergeData();

      const todayData = await database.getTodayData();
      if (!todayData) {
        logger.warn('No data available for end-of-day summary');
        return;
      }

      // Generate summary
      const summary = await aiSummarizer.summarizeDailyData(todayData);
      todayData.summary = summary;
      await database.saveDailyData(todayData);

      logger.info('End-of-day summary generated successfully');

      // Send summary to all users who have interacted with the bot
      const references = await conversationStore.getAllConversationReferences();
      
      for (const [userId, reference] of references) {
        try {
          await adapter.continueConversation(reference, async (context) => {
            await context.sendActivity(`📊 **Your Daily Summary for ${todayData.date}**\n\n${summary}`);
          });
          logger.info(`Sent end-of-day summary to user ${userId}`);
        } catch (error) {
          logger.error(`Failed to send summary to user ${userId}`, error);
        }
      }

    } catch (error) {
      logger.error('Error in end-of-day summary generation', error);
      throw error;
    }
  }

  stop(): void {
    if (this.collectionInterval) {
      clearInterval(this.collectionInterval);
      this.collectionInterval = null;
    }

    if (this.endOfDayCron) {
      this.endOfDayCron.stop();
      this.endOfDayCron = null;
    }

    logger.info('Scheduler stopped');
  }
}

export const scheduler = new Scheduler();

