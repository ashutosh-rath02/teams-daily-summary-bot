# Teams Daily Summary Bot

An AI-powered Microsoft Teams bot that provides intelligent daily activity summaries by analyzing your meetings, chats, calendar events, and tasks using Microsoft Graph API and OpenAI.

## Features

- 📅 **Daily Summaries**: Automatically generates AI-powered summaries of your daily activities
- 📊 **Activity Tracking**: Collects data from Teams meetings, chats, calendar events, and tasks
- 🤖 **Interactive Bot**: Chat with the bot to get summaries, ask questions, and manage your schedule
- 🔐 **OAuth Integration**: Secure authentication with Microsoft Graph API
- ⏰ **Scheduled Summaries**: Automatic end-of-day summary generation
- 💾 **Data Persistence**: PostgreSQL database for storing conversation history and summaries

## Prerequisites

- Node.js >= 18.0.0
- PostgreSQL (or Docker for local development)
- Microsoft Azure account with:
  - Bot Framework registration
  - Azure AD app registration with Microsoft Graph API permissions
- OpenAI API key

## Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd teams
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**
   ```bash
   cp env.example .env
   ```
   Edit `.env` with your configuration values (see Configuration section).

4. **Start PostgreSQL database** (using Docker)
   ```bash
   docker-compose up -d
   ```

5. **Build the project**
   ```bash
   npm run build
   ```

6. **Run the bot**
   ```bash
   npm start
   ```

   For development with auto-reload:
   ```bash
   npm run dev
   ```

## Configuration

Create a `.env` file based on `env.example` with the following required variables:

### Microsoft Teams Bot
- `BOT_ID`: Your Bot Framework app ID
- `BOT_PASSWORD`: Your Bot Framework app password
- `BOT_ENDPOINT`: Your bot's public endpoint URL

### Microsoft Graph API
- `TENANT_ID`: Azure AD tenant ID
- `CLIENT_ID`: Azure AD application (client) ID
- `CLIENT_SECRET`: Azure AD application secret
- `OAUTH_CONNECTION_NAME`: OAuth connection name (default: `GraphAPI`)

### OpenAI
- `OPENAI_API_KEY`: Your OpenAI API key
- `OPENAI_MODEL`: Model to use (default: `gpt-4`)

### Database
- `DB_HOST`: PostgreSQL host (default: `localhost`)
- `DB_PORT`: PostgreSQL port (default: `5433`)
- `DB_NAME`: Database name (default: `teams_summary`)
- `DB_USER`: Database user (default: `postgres`)
- `DB_PASSWORD`: Database password

### Optional
- `END_OF_DAY_HOUR`: Hour for daily summary (default: `17`)
- `END_OF_DAY_MINUTE`: Minute for daily summary (default: `0`)
- `COLLECTION_INTERVAL_MINUTES`: Data collection interval (default: `60`)
- `LOG_LEVEL`: Logging level (default: `info`)

## Usage

### Starting the Bot

1. Ensure PostgreSQL is running:
   ```bash
   docker-compose up -d
   ```

2. Start the bot:
   ```bash
   npm start
   ```

3. The bot will be available at `http://localhost:3978`

### Bot Commands

- **"sign in"** - Initiate OAuth sign-in to access your Microsoft 365 data
- **"what's on my plate today?"** - Get today's summary
- **"how was my day?"** - Get end-of-day summary
- **"what meetings do I have?"** - List upcoming meetings
- **"pause"** - Pause automatic data collection
- **"resume"** - Resume automatic data collection

## Development

### Project Structure

```
teams/
├── src/
│   ├── index.ts          # Main entry point
│   ├── bot.ts            # Bot logic and message handling
│   ├── config.ts         # Configuration management
│   ├── database.ts       # Database operations
│   ├── graphClient.ts    # Microsoft Graph API client
│   ├── dataCollector.ts  # Data collection logic
│   ├── aiSummarizer.ts   # OpenAI integration
│   ├── scheduler.ts      # Scheduled tasks
│   ├── logger.ts         # Logging utility
│   └── conversationStore.ts # Conversation reference storage
├── docker-compose.yml    # PostgreSQL setup
├── env.example          # Environment variables template
└── package.json         # Dependencies and scripts
```

### Scripts

- `npm run build` - Compile TypeScript to JavaScript
- `npm start` - Run the compiled bot
- `npm run dev` - Run in development mode with ts-node
- `npm run watch` - Watch for changes and rebuild
- `npm test` - Run tests

## Deployment

### Azure Functions

The bot can be deployed to Azure Functions. Ensure you:

1. Set all environment variables in Azure Function App settings
2. Configure the bot endpoint in Bot Framework portal
3. Set up OAuth connection in Bot Framework portal
4. Deploy using Azure Functions Core Tools or CI/CD pipeline

### Environment Variables in Azure

Add all variables from `.env` to your Azure Function App Configuration (Application Settings).

## Security Notes

- Never commit `.env` file to version control
- Use Azure Key Vault or similar for production secrets
- Rotate API keys and secrets regularly
- Ensure OAuth connection is properly configured in Bot Framework

## License

MIT

## Support

For issues and questions, please open an issue in the repository.

