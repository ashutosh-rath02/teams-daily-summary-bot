import { Client } from '@microsoft/microsoft-graph-client';
import { TokenCredentialAuthenticationProvider } from '@microsoft/microsoft-graph-client/authProviders/azureTokenCredentials';
import { ClientSecretCredential } from '@azure/identity';
import { config } from './config';
import logger from './logger';

export interface Meeting {
  id: string;
  subject: string;
  start: Date;
  end: Date;
  participants: string[];
  body?: string;
  location?: string;
}

export interface ChatMessage {
  id: string;
  from: string;
  body: string;
  timestamp: Date;
  chatId: string;
  mentions?: string[];
}

export interface Task {
  id: string;
  title: string;
  status: string;
  dueDate?: Date;
  assignedTo?: string;
}

export interface FileActivity {
  id: string;
  name: string;
  webUrl: string;
  lastModified: Date;
  modifiedBy: string;
}

export interface CalendarEvent {
  id: string;
  subject: string;
  start: Date;
  end: Date;
  location?: string;
  attendees: string[];
}

class GraphClient {
  private client: Client;
  private credential: ClientSecretCredential;

  constructor() {
    this.credential = new ClientSecretCredential(
      config.graph.tenantId,
      config.graph.clientId,
      config.graph.clientSecret
    );

    const authProvider = new TokenCredentialAuthenticationProvider(
      this.credential,
      {
        scopes: [config.graph.scope],
      }
    );

    this.client = Client.initWithMiddleware({ authProvider });
  }

  async getMyMeetings(startDate?: Date, endDate?: Date, userToken?: string): Promise<Meeting[]> {
    try {
      const start = startDate || new Date();
      start.setHours(0, 0, 0, 0);
      
      const end = endDate || new Date();
      end.setHours(23, 59, 59, 999);

      const startIso = start.toISOString();
      const endIso = end.toISOString();

      // Use user token if provided, otherwise use default client
      const clientToUse = userToken ? this.getClientWithToken(userToken) : this.client;

      const response = await clientToUse
        .api('/me/calendar/calendarView')
        .query({
          startDateTime: startIso,
          endDateTime: endIso,
          $select: 'id,subject,start,end,attendees,body,location',
        })
        .get();

      const meetings: Meeting[] = (response.value || []).map((event: any) => ({
        id: event.id,
        subject: event.subject || 'No Subject',
        start: new Date(event.start.dateTime),
        end: new Date(event.end.dateTime),
        participants: (event.attendees || []).map((a: any) => a.emailAddress?.name || a.emailAddress?.address || 'Unknown'),
        body: event.body?.content || '',
        location: event.location?.displayName,
      }));

      logger.info(`Retrieved ${meetings.length} meetings`);
      return meetings;
    } catch (error: any) {
      // Check if it's an auth error
      if (error?.code === 'BadRequest' && error?.message?.includes('delegated authentication')) {
        logger.warn('Delegated authentication required for /me endpoints. User token needed.');
        return []; // Return empty array instead of throwing
      }
      logger.error('Error fetching meetings', error);
      throw error;
    }
  }

  private getClientWithToken(token: string): Client {
    // Create a simple auth provider that returns the user token
    const authProvider = {
      getAccessToken: async () => {
        return token;
      },
    };
    // Use SimpleAuthenticationProvider pattern
    return Client.init({
      authProvider: authProvider as any,
    });
  }

  async getMyChats(): Promise<ChatMessage[]> {
    try {
      const response = await this.client
        .api('/me/chats')
        .expand('lastMessagePreview')
        .get();

      const chats: ChatMessage[] = [];
      
      for (const chat of response.value || []) {
        if (chat.lastMessagePreview) {
          chats.push({
            id: chat.lastMessagePreview.id,
            from: chat.lastMessagePreview.from?.user?.displayName || 'Unknown',
            body: chat.lastMessagePreview.body?.content || '',
            timestamp: new Date(chat.lastMessagePreview.createdDateTime),
            chatId: chat.id,
            mentions: chat.lastMessagePreview.mentions?.map((m: any) => m.mentioned?.user?.displayName || ''),
          });
        }
      }

      logger.info(`Retrieved ${chats.length} chat messages`);
      return chats;
    } catch (error) {
      logger.error('Error fetching chats', error);
      throw error;
    }
  }

  async getMessagesWhereMentioned(startDate?: Date): Promise<ChatMessage[]> {
    try {
      const start = startDate || new Date();
      start.setHours(0, 0, 0, 0);

      // Get all chats and filter for mentions
      const chats = await this.getMyChats();
      const mentionedMessages: ChatMessage[] = [];

      for (const chat of chats) {
        if (chat.mentions && chat.mentions.length > 0) {
          const messageDate = new Date(chat.timestamp);
          if (messageDate >= start) {
            mentionedMessages.push(chat);
          }
        }
      }

      logger.info(`Retrieved ${mentionedMessages.length} messages where mentioned`);
      return mentionedMessages;
    } catch (error) {
      logger.error('Error fetching mentioned messages', error);
      throw error;
    }
  }

  async getMyTasks(): Promise<Task[]> {
    try {
      // Using Planner API for tasks
      const plansResponse = await this.client
        .api('/me/planner/plans')
        .get();

      const tasks: Task[] = [];

      for (const plan of plansResponse.value || []) {
        try {
          const tasksResponse = await this.client
            .api(`/planner/plans/${plan.id}/tasks`)
            .get();

          for (const task of tasksResponse.value || []) {
            tasks.push({
              id: task.id,
              title: task.title,
              status: task.percentComplete === 100 ? 'completed' : 'pending',
              dueDate: task.dueDateTime ? new Date(task.dueDateTime) : undefined,
              assignedTo: task.assignments ? Object.keys(task.assignments).join(', ') : undefined,
            });
          }
        } catch (error) {
          logger.warn(`Error fetching tasks for plan ${plan.id}`, error);
        }
      }

      logger.info(`Retrieved ${tasks.length} tasks`);
      return tasks;
    } catch (error) {
      logger.error('Error fetching tasks', error);
      // Return empty array if tasks API fails (may not have permissions)
      return [];
    }
  }

  async getMyFiles(startDate?: Date): Promise<FileActivity[]> {
    try {
      const start = startDate || new Date();
      start.setHours(0, 0, 0, 0);

      const response = await this.client
        .api('/me/drive/recent')
        .get();

      const files: FileActivity[] = (response.value || [])
        .filter((item: any) => {
          const modified = new Date(item.lastModifiedDateTime);
          return modified >= start;
        })
        .map((item: any) => ({
          id: item.id,
          name: item.name,
          webUrl: item.webUrl,
          lastModified: new Date(item.lastModifiedDateTime),
          modifiedBy: item.lastModifiedBy?.user?.displayName || 'Unknown',
        }));

      logger.info(`Retrieved ${files.length} recent files`);
      return files;
    } catch (error) {
      logger.error('Error fetching files', error);
      throw error;
    }
  }

  async getUpcomingCalendarEvents(days: number = 1, userToken?: string): Promise<CalendarEvent[]> {
    try {
      const start = new Date();
      const end = new Date();
      end.setDate(end.getDate() + days);

      // Use user token if provided, otherwise use default client
      const clientToUse = userToken ? this.getClientWithToken(userToken) : this.client;

      const response = await clientToUse
        .api('/me/calendar/calendarView')
        .query({
          startDateTime: start.toISOString(),
          endDateTime: end.toISOString(),
          $select: 'id,subject,start,end,location,attendees',
        })
        .get();

      const events: CalendarEvent[] = (response.value || []).map((event: any) => ({
        id: event.id,
        subject: event.subject || 'No Subject',
        start: new Date(event.start.dateTime),
        end: new Date(event.end.dateTime),
        location: event.location?.displayName,
        attendees: (event.attendees || []).map((a: any) => a.emailAddress?.name || a.emailAddress?.address || 'Unknown'),
      }));

      logger.info(`Retrieved ${events.length} upcoming calendar events`);
      return events;
    } catch (error: any) {
      // Check if it's an auth error
      if (error?.code === 'BadRequest' && error?.message?.includes('delegated authentication')) {
        logger.warn('Delegated authentication required for /me endpoints. User token needed.');
        return []; // Return empty array instead of throwing
      }
      logger.error('Error fetching upcoming calendar events', error);
      throw error;
    }
  }

  async getMyProfile(): Promise<any> {
    try {
      const profile = await this.client.api('/me').get();
      return profile;
    } catch (error) {
      logger.error('Error fetching user profile', error);
      throw error;
    }
  }
}

export const graphClient = new GraphClient();

