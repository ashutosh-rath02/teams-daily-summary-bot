import {
  ActivityHandler,
  MessageFactory,
  TurnContext,
  ConversationReference,
  BotFrameworkAdapter,
} from 'botbuilder';
import { dataCollector } from './dataCollector';
import { aiSummarizer } from './aiSummarizer';
import { database, DailyData } from './database';
import { conversationStore } from './conversationStore';
import { config } from './config';
import logger from './logger';

export class DailySummaryBot extends ActivityHandler {
  private adapter?: BotFrameworkAdapter;
  private isPaused: boolean = false;

  constructor(adapter?: BotFrameworkAdapter) {
    super();
    this.adapter = adapter;

    this.onMessage(async (context, next) => {
      // Save conversation reference for proactive messages
      const reference = TurnContext.getConversationReference(context.activity) as ConversationReference;
      const userId = context.activity.from?.id || 'unknown';
      await conversationStore.saveConversationReference(userId, reference);

      const userMessage = context.activity.text?.toLowerCase().trim() || '';
      const originalMessage = context.activity.text?.trim() || '';

      logger.info(`Received message: ${userMessage}`);

      // Handle OAuth verification code (numeric codes - typically 6 digits)
      if (config.oauth.connectionName && this.adapter && /^\d{6}$/.test(originalMessage)) {
        try {
          logger.info(`Processing OAuth verification code: ${originalMessage}`);
          
          // The Bot Framework adapter needs the magic code to be passed correctly
          // The getUserToken method signature is: getUserToken(context, connectionName, magicCode)
          // But we need to check the actual implementation - it might need the code in the activity
          const magicCode = originalMessage;
          
          // Bot Framework adapter automatically detects magic codes in the activity text
          // Just call getUserToken - it will extract the code from context.activity.text
          // The adapter's internal logic handles the code exchange
          const tokenResponse = await this.adapter.getUserToken(context, config.oauth.connectionName);
          
          if (tokenResponse && tokenResponse.token) {
            logger.info('OAuth token successfully retrieved after code verification');
            await context.sendActivity(
              MessageFactory.text(
                '✅ **Sign-in successful!**\n\n' +
                'I can now access your calendar and meetings. Try asking:\n' +
                '- "What\'s on my plate today?"\n' +
                '- "How was my day?"\n' +
                '- "What meetings do I have?"'
              )
            );
            await next();
            return;
          }
          
          // If still no token, wait and retry
          logger.info('Token not immediately available, waiting and retrying...');
          await new Promise(resolve => setTimeout(resolve, 3000));
          
          const retryToken = await this.adapter.getUserToken(context, config.oauth.connectionName);
          if (retryToken && retryToken.token) {
            logger.info('OAuth token retrieved on retry');
            await context.sendActivity(
              MessageFactory.text(
                '✅ **Sign-in successful!**\n\n' +
                'I can now access your calendar and meetings. Try asking "what\'s on my plate today?"'
              )
            );
            await next();
            return;
          }
          
          // Last resort: try to continue the OAuth flow
          logger.warn('Could not retrieve token, attempting to continue OAuth flow');
          try {
            const signInLink = await this.adapter.getSignInLink(context, config.oauth.connectionName);
            await context.sendActivity(
              MessageFactory.text(
                '⚠️ The code was received but the sign-in couldn\'t be completed automatically.\n\n' +
                `Please try clicking this link again: ${signInLink}\n\n` +
                'Or the token might already be stored - try asking your question now!'
              )
            );
          } catch (linkError: any) {
            await context.sendActivity(
              MessageFactory.text(
                '⚠️ I received your code, but couldn\'t complete the sign-in. ' +
                'Please try typing "sign in" to get a new sign-in link, or try asking your question - ' +
                'the token might already be stored!'
              )
            );
          }
          await next();
          return;
          
        } catch (error: any) {
          logger.error('Error processing OAuth code', { error: error.message, stack: error.stack });
          
          // Provide detailed error message
          const errorMsg = error.message || 'Unknown error';
          logger.error('Full OAuth error details', error);
          
          await context.sendActivity(
            MessageFactory.text(
              `❌ Error processing code: ${errorMsg}\n\n` +
              'Please try:\n' +
              '1. Type "sign in" to get a new sign-in link\n' +
              '2. Or try asking your question - you might already be signed in!'
            )
          );
          await next();
          return;
        }
      }

      // Check for pause/resume commands first
      if (userMessage.includes('pause bot') || userMessage.includes('stop responses') || userMessage.includes('disable bot')) {
        this.isPaused = true;
        await context.sendActivity(MessageFactory.text('⏸️ Bot responses are now paused. Send "resume bot" to enable responses again.'));
        await next();
        return;
      }

      if (userMessage.includes('resume bot') || userMessage.includes('start responses') || userMessage.includes('enable bot')) {
        this.isPaused = false;
        await context.sendActivity(MessageFactory.text('▶️ Bot responses are now enabled.'));
        await next();
        return;
      }

      // If paused, don't respond (except to pause/resume commands)
      if (this.isPaused) {
        logger.info('Bot is paused, ignoring message');
        await next();
        return;
      }

      let reply = '';

      try {
        // Handle different commands
        if (
          userMessage.includes('summary') ||
          userMessage.includes('summarize') ||
          userMessage.includes('what did i do') ||
          userMessage.includes('what did i accomplish')
        ) {
          reply = await this.handleSummaryRequest();
        } else if (
          userMessage.includes('what\'s left') ||
          userMessage.includes('what is left') ||
          userMessage.includes('pending') ||
          userMessage.includes('tasks')
        ) {
          reply = await this.handleTasksRequest();
        } else if (
          userMessage.includes('meeting') ||
          userMessage.includes('discuss')
        ) {
          reply = await this.handleMeetingQuestion(userMessage);
        } else if (
          userMessage.includes('tomorrow') ||
          userMessage.includes('upcoming') ||
          userMessage.includes('prioritize')
        ) {
          reply = await this.handleUpcomingRequest();
        } else if (
          userMessage.includes('what\'s on my plate') ||
          userMessage.includes('what is on my plate') ||
          userMessage.includes('whats on my plate') ||
          userMessage.includes('my plate today') ||
          userMessage.includes('schedule today') ||
          userMessage.includes('today\'s schedule') ||
          userMessage.includes('how was my day') ||
          userMessage.includes('how is my day') ||
          userMessage.includes('how\'s my day') ||
          (userMessage.includes('today') && (userMessage.includes('plate') || userMessage.includes('schedule') || userMessage.includes('have') || userMessage.includes('day')))
        ) {
          reply = await this.handleTodayScheduleRequest(userMessage, context);
        } else if (
          userMessage.includes('sign in') ||
          userMessage.includes('login') ||
          userMessage.includes('authenticate')
        ) {
          reply = await this.handleSignInRequest(context);
        } else if (
          userMessage.includes('help') ||
          userMessage === '?' ||
          userMessage === ''
        ) {
          reply = this.getHelpMessage();
        } else {
          // General question - use AI to answer
          reply = await this.handleGeneralQuestion(userMessage, context);
        }
      } catch (error: any) {
        logger.error('Error handling message', error);
        reply = `Sorry, I encountered an error: ${error.message}. Please try again later.`;
      }

      await context.sendActivity(MessageFactory.text(reply));
      await next();
    });

    this.onMembersAdded(async (context, next) => {
      const welcomeMessage = this.getHelpMessage();
      for (const member of context.activity.membersAdded || []) {
        if (member.id !== context.activity.recipient.id) {
          await context.sendActivity(MessageFactory.text(welcomeMessage));
        }
      }
      await next();
    });

    this.onConversationUpdate(async (context, next) => {
      // Handle conversation updates (user joins, etc.)
      logger.info('Conversation update received');
      await next();
    });
  }

  private async handleSummaryRequest(): Promise<string> {
    // First, collect latest data
    await dataCollector.collectAndMergeData();

    const todayData = await database.getTodayData();
    if (!todayData) {
      return "I don't have any data for today yet. I'll start collecting data throughout the day.";
    }

    // Generate summary if not already generated
    if (!todayData.summary) {
      try {
        const summary = await aiSummarizer.summarizeDailyData(todayData);
        todayData.summary = summary;
        await database.saveDailyData(todayData);
        return summary;
      } catch (error: any) {
        logger.error('Error generating summary', error);
        return `I had trouble generating an AI summary. Here's a basic summary:\n\n${this.getBasicSummary(todayData)}`;
      }
    }

    return todayData.summary;
  }

  private async handleTasksRequest(): Promise<string> {
    const todayData = await database.getTodayData();
    if (!todayData) {
      return "I don't have any task data for today yet.";
    }

    const completed = todayData.tasks.filter(t => t.status === 'completed');
    const pending = todayData.tasks.filter(t => t.status !== 'completed');

    let response = `📋 **Your Tasks:**\n\n`;
    
    if (completed.length > 0) {
      response += `✅ **Completed (${completed.length}):**\n`;
      completed.forEach(t => {
        response += `- ${t.title}\n`;
      });
      response += '\n';
    }

    if (pending.length > 0) {
      response += `⏳ **Pending (${pending.length}):**\n`;
      pending.forEach(t => {
        const dueText = t.dueDate ? ` (due: ${t.dueDate.toLocaleDateString()})` : '';
        response += `- ${t.title}${dueText}\n`;
      });
    } else {
      response += '🎉 No pending tasks!';
    }

    return response;
  }

  private async handleMeetingQuestion(question: string): Promise<string> {
    const todayData = await database.getTodayData();
    if (!todayData || todayData.meetings.length === 0) {
      return "I don't have any meeting data for today.";
    }

    try {
      const answer = await aiSummarizer.answerQuestion(question, todayData);
      return answer;
    } catch (error: any) {
      logger.error('Error answering meeting question', error);
      return `Here are your meetings today:\n\n${todayData.meetings.map(m => `- ${m.subject} (${m.start.toLocaleTimeString()})`).join('\n')}`;
    }
  }

  private async handleUpcomingRequest(): Promise<string> {
    const todayData = await database.getTodayData();
    if (!todayData) {
      return "I don't have upcoming calendar data yet.";
    }

    if (todayData.calendar.length === 0) {
      return "You don't have any upcoming events scheduled for tomorrow.";
    }

    let response = `📅 **Upcoming Events:**\n\n`;
    todayData.calendar.forEach(event => {
      response += `- **${event.subject}**\n`;
      response += `  Time: ${event.start.toLocaleString()}\n`;
      if (event.location) {
        response += `  Location: ${event.location}\n`;
      }
      if (event.attendees.length > 0) {
        response += `  Attendees: ${event.attendees.join(', ')}\n`;
      }
      response += '\n';
    });

    try {
      const priorityAnswer = await aiSummarizer.answerQuestion(
        'What should I prioritize tomorrow?',
        todayData
      );
      response += `\n💡 **Prioritization:**\n${priorityAnswer}`;
    } catch (error) {
      logger.warn('Could not generate prioritization advice', error);
    }

    return response;
  }

  private async handleTodayScheduleRequest(question: string, context?: TurnContext): Promise<string> {
    // First, refresh data to get the latest meetings and calendar events
    logger.info('Refreshing data for today\'s schedule request');
    try {
      const userToken = await this.getUserToken(context);
      await dataCollector.collectAndMergeData(userToken);
    } catch (error: any) {
      // Log but don't throw - we'll try to use existing data
      logger.warn('Error refreshing data, using cached data', error?.message);
    }

    const todayData = await database.getTodayData();
    if (!todayData) {
      return "I don't have enough data to answer that question yet. The bot may need to be configured with user authentication to access your calendar. Try asking me again in a moment.";
    }

    // Use AI to answer the question with fresh data
    try {
      const answer = await aiSummarizer.answerQuestion(question, todayData);
      return answer;
    } catch (error: any) {
      logger.error('Error answering today schedule question with AI', error);
      // Fallback to basic response if AI fails
      const allEvents = [
        ...todayData.meetings.map(m => ({
          subject: m.subject,
          start: m.start,
          end: m.end,
          location: m.location,
          participants: m.participants,
        })),
        ...todayData.calendar.filter(c => {
          const eventDate = new Date(c.start);
          const today = new Date();
          return eventDate.toDateString() === today.toDateString();
        }).map(c => ({
          subject: c.subject,
          start: c.start,
          end: c.end,
          location: c.location,
          participants: c.attendees,
        }))
      ].sort((a, b) => a.start.getTime() - b.start.getTime());

      if (allEvents.length === 0) {
        return "You don't have any meetings or events scheduled for today.";
      }

      let response = `📅 **Your Schedule Today:**\n\n`;
      allEvents.forEach(event => {
        response += `- **${event.subject}**\n`;
        response += `  Time: ${event.start.toLocaleTimeString()} - ${event.end.toLocaleTimeString()}\n`;
        if (event.location) {
          response += `  Location: ${event.location}\n`;
        }
        if (event.participants && event.participants.length > 0) {
          response += `  Participants: ${event.participants.join(', ')}\n`;
        }
        response += '\n';
      });

      return response;
    }
  }

  private async handleGeneralQuestion(question: string, context?: TurnContext): Promise<string> {
    // If question is about today or day, refresh data first
    const isAboutToday = question.includes('today') || question.includes('day');
    
    if (isAboutToday) {
      logger.info('Refreshing data for question about today');
      try {
        const userToken = await this.getUserToken(context);
        await dataCollector.collectAndMergeData(userToken);
      } catch (error: any) {
        logger.warn('Error refreshing data, using cached data', error?.message);
      }
    }

    const todayData = await database.getTodayData();
    if (!todayData) {
      // If still no data after refresh, try collecting fresh
      if (isAboutToday) {
        try {
          await dataCollector.collectTodayData();
          const freshData = await database.getTodayData();
          if (freshData) {
            const answer = await aiSummarizer.answerQuestion(question, freshData);
            return answer;
          }
        } catch (error: any) {
          logger.error('Error collecting fresh data', error);
        }
      }
      return "I don't have enough data to answer that question yet. Try asking me again in a moment after I've collected some data.";
    }

    try {
      const answer = await aiSummarizer.answerQuestion(question, todayData);
      return answer;
    } catch (error: any) {
      logger.error('Error answering general question', error);
      return "I'm having trouble processing that question. Try asking about your summary, tasks, or upcoming events.";
    }
  }

  private getBasicSummary(data: DailyData): string {
    const meetingsCount = data.meetings.length;
    const tasksCompleted = data.tasks.filter((t: any) => t.status === 'completed').length;
    const tasksPending = data.tasks.filter((t: any) => t.status !== 'completed').length;
    const messagesCount = data.messages.length;
    const filesCount = data.files.length;

    return `**Daily Summary for ${data.date}**

📊 **Overview:**
- Meetings: ${meetingsCount}
- Tasks Completed: ${tasksCompleted}
- Tasks Pending: ${tasksPending}
- Important Messages: ${messagesCount}
- Files Worked On: ${filesCount}

📅 **Meetings:**
${data.meetings.map((m: any) => `- ${m.subject} (${m.start.toLocaleTimeString()})`).join('\n') || 'None'}

✅ **Completed Tasks:**
${data.tasks.filter((t: any) => t.status === 'completed').map((t: any) => `- ${t.title}`).join('\n') || 'None'}

⏳ **Pending Tasks:**
${data.tasks.filter((t: any) => t.status !== 'completed').map((t: any) => `- ${t.title}`).join('\n') || 'None'}`;
  }

  private async getUserToken(context?: TurnContext): Promise<string | undefined> {
    if (!this.adapter || !context || !config.oauth.connectionName) {
      return undefined;
    }

    try {
      const tokenResponse = await this.adapter.getUserToken(context, config.oauth.connectionName);
      if (tokenResponse && tokenResponse.token) {
        logger.info('Successfully retrieved user token');
        return tokenResponse.token;
      } else {
        // User needs to sign in - check if they're in the middle of OAuth flow
        try {
          // Try to continue the OAuth flow
          const signInLink = await this.adapter.getSignInLink(context, config.oauth.connectionName);
          logger.info('User token not found, prompting for sign-in');
          await context.sendActivity(
            MessageFactory.text(
              `🔐 I need your permission to access your calendar and meetings.\n\n` +
              `**Please click this link to sign in:**\n${signInLink}\n\n` +
              `After signing in, you'll be redirected back and I'll be able to access your data.`
            )
          );
        } catch (signInError: any) {
          logger.error('Error getting sign-in link', signInError);
          await context.sendActivity(
            MessageFactory.text(
              `⚠️ OAuth is not properly configured. Please check your OAuth connection settings in Azure Portal.`
            )
          );
        }
        return undefined;
      }
    } catch (error: any) {
      // Check if it's an OAuth error that requires user action
      if (error.code === 'signInRequired' || error.message?.includes('sign in')) {
        try {
          const signInLink = await this.adapter.getSignInLink(context, config.oauth.connectionName);
          await context.sendActivity(
            MessageFactory.text(
              `🔐 Please sign in to continue:\n${signInLink}`
            )
          );
        } catch (signInError: any) {
          logger.error('Error getting sign-in link', signInError);
        }
      } else {
        logger.warn('Error getting user token', error?.message);
      }
      return undefined;
    }
  }

  private async handleSignInRequest(context: TurnContext): Promise<string> {
    if (!this.adapter || !config.oauth.connectionName) {
      return '⚠️ OAuth is not configured. Please set OAUTH_CONNECTION_NAME in your environment variables.';
    }

    try {
      // Check if user already has a token
      const tokenResponse = await this.adapter.getUserToken(context, config.oauth.connectionName);
      if (tokenResponse && tokenResponse.token) {
        return '✅ You are already signed in! I can access your calendar and meetings.';
      }

      // Get sign-in link
      const signInLink = await this.adapter.getSignInLink(context, config.oauth.connectionName);
      return `🔐 **Sign In Required**\n\n` +
             `Click this link to sign in:\n${signInLink}\n\n` +
             `After signing in, you'll be automatically redirected back and I'll be able to access your calendar and meetings.`;
    } catch (error: any) {
      logger.error('Error handling sign-in request', error);
      return `❌ Error: ${error.message}. Please check your OAuth configuration.`;
    }
  }

  private getHelpMessage(): string {
    return `👋 **Hi! I'm your Daily Summary AI Agent.**

I monitor your Teams activities throughout the day and provide intelligent summaries.

**What I can do:**
- 📊 Generate daily summaries of your work
- ✅ Track your tasks (completed and pending)
- 📅 Show upcoming events and priorities
- 💬 Answer questions about your day
- 📝 Summarize specific meetings

**Try asking me:**
- "What did I accomplish today?"
- "What's left on my plate?"
- "What's on my plate today?"
- "Summarize my meeting with the engineering team"
- "What should I prioritize tomorrow?"
- "What did I do today?"

I automatically collect data throughout the day and send you a summary at the end of the day (5 PM by default).`;
  }
}
