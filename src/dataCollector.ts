import { graphClient } from './graphClient';
import { database, DailyData } from './database';
import logger from './logger';

class DataCollector {
  async collectTodayData(userToken?: string): Promise<DailyData> {
    const today = new Date().toISOString().split('T')[0];
    logger.info(`Collecting data for ${today}`);

    try {
      // Get existing data or create new
      let dailyData = await database.getTodayData();
      if (!dailyData) {
        dailyData = {
          date: today,
          meetings: [],
          chats: [],
          messages: [],
          tasks: [],
          files: [],
          calendar: [],
        };
      }

      // Collect meetings
      try {
        const meetings = await graphClient.getMyMeetings(undefined, undefined, userToken);
        dailyData.meetings = meetings;
      } catch (error: any) {
        logger.warn('Could not fetch meetings (may require user authentication)', error?.message);
        dailyData.meetings = [];
      }

      // Collect chats
      const chats = await graphClient.getMyChats();
      dailyData.chats = chats;

      // Collect messages where mentioned
      const messages = await graphClient.getMessagesWhereMentioned();
      dailyData.messages = messages;

      // Collect tasks
      const tasks = await graphClient.getMyTasks();
      dailyData.tasks = tasks;

      // Collect files
      const files = await graphClient.getMyFiles();
      dailyData.files = files;

      // Collect upcoming calendar events
      try {
        const calendar = await graphClient.getUpcomingCalendarEvents(1, userToken);
        dailyData.calendar = calendar;
      } catch (error: any) {
        logger.warn('Could not fetch calendar events (may require user authentication)', error?.message);
        dailyData.calendar = [];
      }

      // Save to database
      await database.saveDailyData(dailyData);

      logger.info(`Data collection complete for ${today}`);
      return dailyData;
    } catch (error) {
      logger.error('Error collecting data', error);
      throw error;
    }
  }

  async collectAndMergeData(userToken?: string): Promise<DailyData> {
    const today = new Date().toISOString().split('T')[0];
    const existing = await database.getTodayData();

    if (!existing) {
      return this.collectTodayData(userToken);
    }

    // Merge new data with existing
    const newData = await this.collectTodayData(userToken);

    // Merge meetings (avoid duplicates)
    const meetingIds = new Set(existing.meetings.map(m => m.id));
    newData.meetings.forEach(m => {
      if (!meetingIds.has(m.id)) {
        existing.meetings.push(m);
      }
    });

    // Merge chats (avoid duplicates)
    const chatIds = new Set(existing.chats.map(c => c.id));
    newData.chats.forEach(c => {
      if (!chatIds.has(c.id)) {
        existing.chats.push(c);
      }
    });

    // Merge messages (avoid duplicates)
    const messageIds = new Set(existing.messages.map(m => m.id));
    newData.messages.forEach(m => {
      if (!messageIds.has(m.id)) {
        existing.messages.push(m);
      }
    });

    // Merge tasks (update existing, add new)
    const taskMap = new Map(existing.tasks.map(t => [t.id, t]));
    newData.tasks.forEach(t => {
      taskMap.set(t.id, t);
    });
    existing.tasks = Array.from(taskMap.values());

    // Merge files (avoid duplicates)
    const fileIds = new Set(existing.files.map(f => f.id));
    newData.files.forEach(f => {
      if (!fileIds.has(f.id)) {
        existing.files.push(f);
      }
    });

    // Update calendar (replace with latest)
    existing.calendar = newData.calendar;

    await database.saveDailyData(existing);
    return existing;
  }
}

export const dataCollector = new DataCollector();

