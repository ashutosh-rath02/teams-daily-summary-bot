import axios from 'axios';
import { config } from './config';
import logger from './logger';
import { DailyData } from './database';

class AISummarizer {
  async summarizeDailyData(data: DailyData): Promise<string> {
    return this.summarizeWithOpenAI(data);
  }

  private async summarizeWithOpenAI(data: DailyData): Promise<string> {
    try {
      const prompt = this.buildPrompt(data);

      const response = await axios.post(
        'https://api.openai.com/v1/chat/completions',
        {
          model: config.ai.openaiModel,
          messages: [
            {
              role: 'system',
              content: 'You are a helpful assistant that creates concise, actionable daily summaries of work activities.',
            },
            {
              role: 'user',
              content: prompt,
            },
          ],
          temperature: 0.7,
          max_tokens: 2000,
        },
        {
          headers: {
            'Authorization': `Bearer ${config.ai.openaiApiKey}`,
            'Content-Type': 'application/json',
          },
        }
      );

      const summary = response.data.choices[0].message.content;
      logger.info('Generated summary with OpenAI');
      return summary;
    } catch (error: any) {
      logger.error('Error summarizing with OpenAI', error.response?.data || error.message);
      throw new Error(`OpenAI API error: ${error.message}`);
    }
  }

  private buildPrompt(data: DailyData): string {
    const meetingsText = data.meetings.length > 0
      ? data.meetings.map(m => `- ${m.subject} (${m.start.toLocaleTimeString()} - ${m.end.toLocaleTimeString()}) with ${m.participants.join(', ')}`)
      : ['- No meetings today'];

    const tasksCompleted = data.tasks.filter(t => t.status === 'completed');
    const tasksPending = data.tasks.filter(t => t.status !== 'completed');

    const tasksText = [
      `Completed (${tasksCompleted.length}):`,
      ...tasksCompleted.map(t => `- ${t.title}`),
      '',
      `Pending (${tasksPending.length}):`,
      ...tasksPending.map(t => `- ${t.title}${t.dueDate ? ` (due: ${t.dueDate.toLocaleDateString()})` : ''}`),
    ];

    const messagesText = data.messages.length > 0
      ? data.messages.map(m => `- ${m.from}: ${m.body.substring(0, 100)}${m.body.length > 100 ? '...' : ''}`)
      : ['- No important messages'];

    const filesText = data.files.length > 0
      ? data.files.map(f => `- ${f.name} (modified by ${f.modifiedBy})`)
      : ['- No files worked on'];

    const upcomingText = data.calendar.length > 0
      ? data.calendar.map(e => `- ${e.subject} at ${e.start.toLocaleTimeString()}`)
      : ['- No upcoming events'];

    return `Create a comprehensive daily summary for ${data.date} based on the following work activities:

MEETINGS ATTENDED:
${meetingsText.join('\n')}

TASKS:
${tasksText.join('\n')}

IMPORTANT MESSAGES/CONVERSATIONS:
${messagesText.join('\n')}

FILES WORKED ON:
${filesText.join('\n')}

UPCOMING TOMORROW:
${upcomingText.join('\n')}

Please provide a well-structured summary that includes:
1. Overview of the day
2. Key meetings and decisions made
3. Tasks completed and accomplishments
4. Tasks still pending (with priorities)
5. Important conversations and decisions
6. Files and work products
7. What's coming up tomorrow and what to prioritize

Make it concise but comprehensive, focusing on actionable insights and important information.`;
  }

  async answerQuestion(question: string, data: DailyData): Promise<string> {
    const context = this.buildPrompt(data);
    const fullPrompt = `${context}\n\nQuestion: ${question}\n\nPlease answer this question based on the daily activities above.`;

    return this.answerWithOpenAI(fullPrompt);
  }

  private async answerWithOpenAI(prompt: string): Promise<string> {
    try {
      const response = await axios.post(
        'https://api.openai.com/v1/chat/completions',
        {
          model: config.ai.openaiModel,
          messages: [
            {
              role: 'system',
              content: 'You are a helpful assistant that answers questions about daily work activities.',
            },
            {
              role: 'user',
              content: prompt,
            },
          ],
          temperature: 0.7,
          max_tokens: 1000,
        },
        {
          headers: {
            'Authorization': `Bearer ${config.ai.openaiApiKey}`,
            'Content-Type': 'application/json',
          },
        }
      );

      return response.data.choices[0].message.content;
    } catch (error: any) {
      logger.error('Error answering question with OpenAI', error);
      throw new Error(`OpenAI API error: ${error.message}`);
    }
  }
}

export const aiSummarizer = new AISummarizer();
