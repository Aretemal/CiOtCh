import chalk from 'chalk';
import figlet from 'figlet';
import { appendFileSync } from 'fs';
import { join } from 'path';

// Создаем поток для записи логов ошибок в файл
const errorLogPath = join(process.cwd(), 'error.log');

// Функция для получения текущей даты и времени
function getTimestamp() {
  return new Date().toISOString();
}

// Функция для записи в файл логов
function writeToErrorLog(level, message, error = null) {
  const timestamp = getTimestamp();
  const logEntry = `[${timestamp}] [${level}] ${message}`;
  
  if (error) {
    const errorDetails = `\n${error.stack || error.message}\n`;
    appendFileSync(errorLogPath, logEntry + errorDetails);
  } else {
    appendFileSync(errorLogPath, logEntry + '\n');
  }
}

// Логгер с использованием stdout/stderr и chalk
export const logger = {
  // Информационные сообщения (stdout, зеленый)
  info: (message) => {
    const logMessage = `[INFO] ${message}`;
    process.stdout.write(chalk.green(logMessage) + '\n');
  },

  // Успешные операции (stdout, зеленый жирный)
  success: (message) => {
    const logMessage = `[SUCCESS] ${message}`;
    process.stdout.write(chalk.green.bold(logMessage) + '\n');
  },

  // Предупреждения (stdout, желтый)
  warn: (message) => {
    const logMessage = `[WARN] ${message}`;
    process.stdout.write(chalk.yellow(logMessage) + '\n');
    writeToErrorLog('WARN', message);
  },

  // Ошибки (stderr, красный)
  error: (message, error = null) => {
    const logMessage = `[ERROR] ${message}`;
    process.stderr.write(chalk.red.bold(logMessage) + '\n');
    
    if (error) {
      process.stderr.write(chalk.red(error.stack || error.message) + '\n');
      writeToErrorLog('ERROR', message, error);
    } else {
      writeToErrorLog('ERROR', message);
    }
  },

  // Отладочные сообщения (stdout, синий)
  debug: (message) => {
    const logMessage = `[DEBUG] ${message}`;
    process.stdout.write(chalk.blue(logMessage) + '\n');
  },

  // Важная информация (stdout, синий подчеркнутый)
  important: (message) => {
    const logMessage = `[IMPORTANT] ${message}`;
    process.stdout.write(chalk.blue.underline.bold(logMessage) + '\n');
  },

  // Заголовок с figlet (stdout, цветной)
  header: (text, color = 'cyan') => {
    figlet(text, (err, data) => {
      if (err) {
        process.stdout.write(chalk[color].bold(`\n=== ${text} ===\n\n`));
        return;
      }
      process.stdout.write(chalk[color](data) + '\n\n');
    });
  },

  // Разделитель
  separator: () => {
    process.stdout.write(chalk.gray('─'.repeat(60)) + '\n');
  },

  // Логирование с временной меткой
  timestamp: (message) => {
    const timestamp = getTimestamp();
    process.stdout.write(chalk.gray(`[${timestamp}] `) + message + '\n');
  }
};

// Функция для логирования операций с БД
export const dbLogger = {
  query: (query, params = []) => {
    logger.debug(`DB Query: ${query.substring(0, 50)}...`);
  },
  
  success: (operation) => {
    logger.success(`DB: ${operation}`);
  },
  
  error: (operation, error) => {
    logger.error(`DB ${operation}`, error);
  }
};

// Функция для логирования операций бота
export const botLogger = {
  command: (command, chatId, username) => {
    logger.info(`Bot Command: ${command} | ChatID: ${chatId} | User: ${username || 'Unknown'}`);
  },
  
  messageSent: (chatId, type) => {
    logger.debug(`Message sent to ${chatId} | Type: ${type}`);
  },
  
  messageError: (chatId, error) => {
    logger.error(`Failed to send message to ${chatId}`, error);
  },
  
  subscriberAdded: (chatId, username) => {
    logger.success(`Subscriber added: ${chatId} (${username || 'No username'})`);
  },
  
  subscriberRemoved: (chatId) => {
    logger.warn(`Subscriber removed: ${chatId}`);
  }
};
