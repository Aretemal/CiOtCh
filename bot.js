import TelegramBot from 'node-telegram-bot-api';
import dotenv from 'dotenv';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import {
  initDatabase,
  addSubscriber,
  removeSubscriber,
  isSubscribed,
  getAllSubscribers,
  getSubscribersCount,
  getRandomQuote,
  getQuotesCount,
  addQuote,
  getUserRole,
  isAdmin,
  setUserRole,
  getAllSubscribersInfo,
  getAllQuotesWithInfo,
  updateQuote,
  getQuoteById,
  deleteQuote,
  closeDatabase
} from './database.js';
import { logger, botLogger } from './logger.js';

// Показываем заголовок при запуске
logger.header('Telegram Quote Bot', 'cyan');

// Загружаем переменные окружения из .env файла
dotenv.config();

logger.info('Используется файл: .env');
logger.separator();

// Получаем токен бота из переменных окружения
const token = process.env.TELEGRAM_BOT_TOKEN;
// Используем единую базу данных для всех окружений
const dbPath = './database.db';
// ID первого админа (опционально, можно задать в .env)
const firstAdminId = process.env.FIRST_ADMIN_ID ? parseInt(process.env.FIRST_ADMIN_ID) : null;

if (!token) {
  logger.error('TELEGRAM_BOT_TOKEN не установлен в .env');
  logger.important('Создайте файл .env и добавьте токен: TELEGRAM_BOT_TOKEN=ваш_токен');
  process.exit(1);
}

// Инициализируем базу данных
let dbInitialized = false;
logger.info('Инициализация базы данных...');
initDatabase(dbPath)
  .then(async () => {
    dbInitialized = true;
    const quotesCount = await getQuotesCount();
    logger.success('База данных готова к работе');
    logger.info(`Цитат в базе: ${quotesCount}`);
    
    // Если указан первый админ в .env, назначаем его
    if (firstAdminId) {
      await setUserRole(firstAdminId, 'admin');
      logger.important(`Первый админ назначен из .env: ${firstAdminId}`);
    }
    
    logger.separator();
  })
  .catch((error) => {
    logger.error('Критическая ошибка БД', error);
    process.exit(1);
  });

// Создаем экземпляр бота
const bot = new TelegramBot(token, { polling: true });

// Настройка меню команд для пользователей
const userCommands = [
  { command: 'start', description: 'Начать работу с ботом' },
  { command: 'quote', description: 'Получить случайную цитату' },
  { command: 'subscribe', description: 'Подписаться на бота' },
  { command: 'unsubscribe', description: 'Отписаться от бота' },
  { command: 'info', description: 'Информация о боте' }
];

// Настройка меню команд для админов
const adminCommands = [
  { command: 'start', description: 'Начать работу с ботом' },
  { command: 'quote', description: 'Получить случайную цитату' },
  { command: 'subscribe', description: 'Подписаться на бота' },
  { command: 'unsubscribe', description: 'Отписаться от бота' },
  { command: 'addquote', description: 'Добавить новую цитату' },
  { command: 'listquotes', description: 'Список всех цитат' },
  { command: 'listsubscribers', description: 'Список подписчиков' },
  { command: 'info', description: 'Информация о боте' }
];

// Устанавливаем меню команд по умолчанию (для пользователей)
bot.setMyCommands(userCommands).then(() => {
  logger.success('Меню команд установлено');
}).catch((error) => {
  logger.error('Ошибка установки меню команд', error);
});

// Функция для создания inline-клавиатуры для пользователей
function createUserKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '💬 Получить цитату', callback_data: 'get_quote' }
        ],
        [
          { text: '✅ Подписаться', callback_data: 'subscribe' },
          { text: '❌ Отписаться', callback_data: 'unsubscribe' }
        ],
        [
          { text: 'ℹ️ Информация', callback_data: 'info' }
        ]
      ]
    }
  };
}

// Функция для создания inline-клавиатуры для админов
function createAdminKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '💬 Получить цитату', callback_data: 'get_quote' }
        ],
        [
          { text: '➕ Добавить цитату', callback_data: 'add_quote' },
          { text: '📚 Список цитат', callback_data: 'list_quotes' }
        ],
        [
          { text: '✏️ Редактировать', callback_data: 'edit_quote_menu' },
          { text: '🗑️ Удалить', callback_data: 'delete_quote_menu' }
        ],
        [
          { text: '👥 Подписчики', callback_data: 'list_subscribers' },
          { text: '👑 Управление', callback_data: 'admin_menu' }
        ],
        [
          { text: '📥 Экспорт цитат', callback_data: 'export_quotes' }
        ],
        [
          { text: '✅ Подписаться', callback_data: 'subscribe' },
          { text: '❌ Отписаться', callback_data: 'unsubscribe' }
        ],
        [
          { text: 'ℹ️ Информация', callback_data: 'info' }
        ]
      ]
    }
  };
}

// Функция для обновления меню команд пользователя
async function updateUserCommands(chatId, isAdminUser) {
  try {
    if (isAdminUser) {
      await bot.setMyCommands(adminCommands, { scope: { type: 'chat', chat_id: chatId } });
    } else {
      await bot.setMyCommands(userCommands, { scope: { type: 'chat', chat_id: chatId } });
    }
  } catch (error) {
    logger.debug(`Не удалось обновить меню для ${chatId}: ${error.message}`);
  }
}

// Хранилище состояний ожидания цитаты
const waitingForQuote = new Map();
// Хранилище состояний редактирования цитаты
const editingQuote = new Map();

// Обработчик команды /start
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const firstName = msg.from.first_name || 'друг';
  const username = msg.from.username || null;

  botLogger.command('/start', chatId, username);

  const subscribed = await isSubscribed(chatId);
  const isUserAdmin = await isAdmin(chatId);
  
  // Проверяем, есть ли первый админ (если нет админов, делаем первого пользователя админом)
  const allSubscribers = await getAllSubscribersInfo();
  const hasAdmin = allSubscribers.some(s => s.role === 'admin');
  
  if (!subscribed) {
    // Если нет ни одного админа, делаем первого подписчика админом
    const role = !hasAdmin ? 'admin' : 'user';
    await addSubscriber(chatId, username, firstName, role);
    botLogger.subscriberAdded(chatId, username);
    
    let message = `👋 Привет, ${firstName}!\n\n`;
    
    if (role === 'admin') {
      message += `👑 Вы назначены первым администратором!\n\n`;
    }
    
    message += `Я могу присылать тебе вдохновляющие цитаты.\n\n`;
    
    if (role === 'admin') {
      message += `👑 Вы администратор!\n\n`;
      message += `Используйте кнопки ниже или команды из меню для управления ботом.`;
      await updateUserCommands(chatId, true);
      await bot.sendMessage(chatId, message, createAdminKeyboard());
    } else {
      message += `👤 Вы пользователь!\n\n`;
      message += `Используйте кнопки ниже или команды из меню для работы с ботом.`;
      await bot.sendMessage(chatId, message, createUserKeyboard());
    }
  } else {
    const role = isUserAdmin ? 'администратор' : 'пользователь';
    const roleEmoji = isUserAdmin ? '👑' : '👤';
    await updateUserCommands(chatId, isUserAdmin);
    
    const keyboard = isUserAdmin ? createAdminKeyboard() : createUserKeyboard();
    await bot.sendMessage(
      chatId, 
      `${roleEmoji} Ты уже подписан на бота! (Роль: ${role})\n\n` +
      `Используй кнопки ниже или команды из меню.`,
      keyboard
    );
  }
});

// Обработчик команды /quote - получить цитату сейчас
bot.onText(/\/quote/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/quote', chatId, username);
  
  const quote = await getRandomQuote();
  
  if (!quote) {
    logger.warn(`Запрос цитаты от ${chatId}, но цитат нет в БД`);
    await bot.sendMessage(chatId, '❌ В базе данных пока нет цитат. Добавьте первую цитату командой /addquote');
    return;
  }
  
  logger.debug(`Отправка цитаты ${quote.id} пользователю ${chatId}`);
  const message = `💬 Случайная цитата:\n\n"${quote.text}"\n\n— ${quote.author}`;
  
  const isUserAdmin = await isAdmin(chatId);
  const keyboard = isUserAdmin ? createAdminKeyboard() : createUserKeyboard();
  
  await bot.sendMessage(chatId, message, keyboard);
  botLogger.messageSent(chatId, 'random_quote');
});

// Обработчик команды /subscribe
bot.onText(/\/subscribe/, async (msg) => {
  const chatId = msg.chat.id;
  const firstName = msg.from.first_name || 'друг';
  const username = msg.from.username || null;
  
  botLogger.command('/subscribe', chatId, username);
  
  const subscribed = await isSubscribed(chatId);
  
  const isUserAdmin = await isAdmin(chatId);
  const keyboard = isUserAdmin ? createAdminKeyboard() : createUserKeyboard();
  
  if (subscribed) {
    logger.debug(`Пользователь ${chatId} уже подписан`);
    await bot.sendMessage(chatId, '✅ Ты уже подписан на бота!', keyboard);
  } else {
    await addSubscriber(chatId, username, firstName);
    botLogger.subscriberAdded(chatId, username);
    await bot.sendMessage(chatId, '✅ Отлично! Теперь ты подписан на бота. Используй /quote для получения цитат.', keyboard);
  }
});

// Обработчик команды /unsubscribe
bot.onText(/\/unsubscribe/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/unsubscribe', chatId, username);
  
  const subscribed = await isSubscribed(chatId);
  
  const isUserAdmin = await isAdmin(chatId);
  const keyboard = isUserAdmin ? createAdminKeyboard() : createUserKeyboard();
  
  if (subscribed) {
    await removeSubscriber(chatId);
    botLogger.subscriberRemoved(chatId);
    await bot.sendMessage(chatId, '😢 Ты отписался от бота. Используй кнопку "Подписаться", чтобы вернуться!', keyboard);
  } else {
    logger.debug(`Пользователь ${chatId} пытается отписаться, но не подписан`);
    await bot.sendMessage(chatId, 'Ты не подписан на бота. Используй кнопку "Подписаться" для подписки.', keyboard);
  }
});

// Обработчик команды /info
bot.onText(/\/info/, async (msg) => {
  const chatId = msg.chat.id;
  const totalSubscribers = await getSubscribersCount();
  const totalQuotes = await getQuotesCount();
  const userRole = await getUserRole(chatId);
  
  let roleEmoji = '👤';
  let roleText = 'Пользователь';
  if (userRole === 'admin') {
    roleEmoji = '👑';
    roleText = 'Администратор';
  }
  
  const keyboard = userRole === 'admin' ? createAdminKeyboard() : createUserKeyboard();
  
  await bot.sendMessage(
    chatId,
    `ℹ️ Информация о боте:\n\n` +
    `📊 Всего подписчиков: ${totalSubscribers}\n` +
    `📚 Цитат в базе: ${totalQuotes}\n` +
    `${roleEmoji} Ваша роль: ${roleText}\n\n` +
    `Используй кнопки ниже или команды из меню!`,
    keyboard
  );
});

// Обработчик команды /addquote - добавить новую цитату (только для админов)
bot.onText(/\/addquote/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/addquote', chatId, username);
  
  // Проверяем права доступа
  if (!(await isAdmin(chatId))) {
    logger.warn(`Пользователь ${chatId} попытался добавить цитату без прав админа`);
    await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды. Только администраторы могут добавлять цитаты.');
    return;
  }
  
  await bot.sendMessage(
    chatId,
    `📝 Для добавления цитаты отправь сообщение в формате:\n\n` +
    `"Текст цитаты" - Автор\n\n` +
    `Пример:\n` +
    `"Успех — это способность идти от неудачи к неудаче, не теряя энтузиазма." - Уинстон Черчилль\n\n` +
    `Или отправь /cancel для отмены.`,
    createAdminKeyboard()
  );
  
  waitingForQuote.set(chatId, true);
  logger.debug(`Админ ${chatId} начал добавление цитаты`);
});

// Обработчик команды /cancel
bot.onText(/\/cancel/, async (msg) => {
  const chatId = msg.chat.id;
  waitingForQuote.delete(chatId);
  editingQuote.delete(chatId);
  await bot.sendMessage(chatId, '❌ Операция отменена.');
});

// ========== АДМИНСКИЕ КОМАНДЫ ==========

// Обработчик команды /listquotes - список всех цитат (только для админов)
bot.onText(/\/listquotes/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/listquotes', chatId, username);
  
  if (!(await isAdmin(chatId))) {
    logger.warn(`Пользователь ${chatId} попытался получить список цитат без прав админа`);
    await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
    return;
  }
  
  const quotes = await getAllQuotesWithInfo();
  
  if (quotes.length === 0) {
    await bot.sendMessage(chatId, '📭 В базе данных пока нет цитат.', createAdminKeyboard());
    return;
  }
  
  // Разбиваем на части, так как Telegram ограничивает длину сообщения
  const chunkSize = 10;
  for (let i = 0; i < quotes.length; i += chunkSize) {
    const chunk = quotes.slice(i, i + chunkSize);
    let message = `📚 Список цитат (${i + 1}-${Math.min(i + chunkSize, quotes.length)} из ${quotes.length}):\n\n`;
    
    chunk.forEach((quote, index) => {
      const shortText = quote.text.length > 50 ? quote.text.substring(0, 50) + '...' : quote.text;
      message += `${i + index + 1}. ID: ${quote.id}\n"${shortText}"\n— ${quote.author}\n\n`;
    });
    
    await bot.sendMessage(chatId, message, i === 0 ? createAdminKeyboard() : {});
  }
});

// Обработчик команды /editquote - редактировать цитату (только для админов)
bot.onText(/\/editquote/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/editquote', chatId, username);
  
  if (!(await isAdmin(chatId))) {
    logger.warn(`Пользователь ${chatId} попытался редактировать цитату без прав админа`);
    await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
    return;
  }
  
  const text = msg.text.split(' ');
  if (text.length < 2) {
    await bot.sendMessage(
      chatId,
      `📝 Для редактирования цитаты используй:\n\n` +
      `/editquote <ID_цитаты>\n\n` +
      `Пример: /editquote 5\n\n` +
      `После этого отправь новую цитату в формате:\n` +
      `"Текст цитаты" - Автор`
    );
    return;
  }
  
  const quoteId = parseInt(text[1]);
  if (isNaN(quoteId)) {
    await bot.sendMessage(chatId, '❌ Неверный ID цитаты. Используй число.');
    return;
  }
  
  const quote = await getQuoteById(quoteId);
  if (!quote) {
    await bot.sendMessage(chatId, `❌ Цитата с ID ${quoteId} не найдена.`);
    return;
  }
  
  await bot.sendMessage(
    chatId,
    `📝 Редактирование цитаты ID: ${quoteId}\n\n` +
    `Текущая цитата:\n` +
    `"${quote.text}"\n— ${quote.author}\n\n` +
    `Отправь новую цитату в формате:\n` +
    `"Текст цитаты" - Автор\n\n` +
    `Или отправь /cancel для отмены.`
  );
  
  editingQuote.set(chatId, quoteId);
  logger.debug(`Админ ${chatId} начал редактирование цитаты ${quoteId}`);
});

// Обработчик команды /deletequote - удалить цитату (только для админов)
bot.onText(/\/deletequote/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/deletequote', chatId, username);
  
  if (!(await isAdmin(chatId))) {
    logger.warn(`Пользователь ${chatId} попытался удалить цитату без прав админа`);
    await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
    return;
  }
  
  const text = msg.text.split(' ');
  if (text.length < 2) {
    await bot.sendMessage(
      chatId,
      `🗑️ Для удаления цитаты используй:\n\n` +
      `/deletequote <ID_цитаты>\n\n` +
      `Пример: /deletequote 5`
    );
    return;
  }
  
  const quoteId = parseInt(text[1]);
  if (isNaN(quoteId)) {
    await bot.sendMessage(chatId, '❌ Неверный ID цитаты. Используй число.');
    return;
  }
  
  const quote = await getQuoteById(quoteId);
  if (!quote) {
    await bot.sendMessage(chatId, `❌ Цитата с ID ${quoteId} не найдена.`);
    return;
  }
  
  const deleted = await deleteQuote(quoteId);
  if (deleted) {
    logger.success(`Админ ${chatId} удалил цитату ${quoteId}`);
    await bot.sendMessage(
      chatId,
      `✅ Цитата удалена!\n\n` +
      `ID: ${quoteId}\n` +
      `"${quote.text}"\n— ${quote.author}`
    );
  } else {
    await bot.sendMessage(chatId, `❌ Ошибка при удалении цитаты.`);
  }
});

// Обработчик команды /listsubscribers - список подписчиков (только для админов)
bot.onText(/\/listsubscribers/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/listsubscribers', chatId, username);
  
  if (!(await isAdmin(chatId))) {
    logger.warn(`Пользователь ${chatId} попытался получить список подписчиков без прав админа`);
    await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
    return;
  }
  
  const subscribers = await getAllSubscribersInfo();
  
  if (subscribers.length === 0) {
    await bot.sendMessage(chatId, '📭 Нет подписчиков.');
    return;
  }
  
  const activeSubscribers = subscribers.filter(s => s.is_active === 1);
  const admins = subscribers.filter(s => s.role === 'admin');
  const users = subscribers.filter(s => s.role === 'user');
  
  let message = `👥 Список подписчиков:\n\n`;
  message += `📊 Статистика:\n`;
  message += `Всего: ${subscribers.length}\n`;
  message += `Активных: ${activeSubscribers.length}\n`;
  message += `Админов: ${admins.length}\n`;
  message += `Пользователей: ${users.length}\n\n`;
  message += `📋 Детали:\n\n`;
  
  // Показываем первые 20 подписчиков
  const displayCount = Math.min(20, subscribers.length);
  subscribers.slice(0, displayCount).forEach((sub, index) => {
    const roleEmoji = sub.role === 'admin' ? '👑' : '👤';
    const statusEmoji = sub.is_active === 1 ? '✅' : '❌';
    message += `${index + 1}. ${roleEmoji} ${statusEmoji} ${sub.first_name || 'Без имени'}`;
    if (sub.username) message += ` (@${sub.username})`;
    message += `\n   ID: ${sub.chat_id} | Роль: ${sub.role}\n\n`;
  });
  
  if (subscribers.length > displayCount) {
    message += `... и еще ${subscribers.length - displayCount} подписчиков`;
  }
  
  await bot.sendMessage(chatId, message);
});

// Обработчик команды /setadmin - назначить админа (только для админов)
bot.onText(/\/setadmin/, async (msg) => {
  const chatId = msg.chat.id;
  const username = msg.from.username || 'Unknown';
  
  botLogger.command('/setadmin', chatId, username);
  
  if (!(await isAdmin(chatId))) {
    logger.warn(`Пользователь ${chatId} попытался назначить админа без прав`);
    await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
    return;
  }
  
  const text = msg.text.split(' ');
  if (text.length < 2) {
    await bot.sendMessage(
      chatId,
      `👑 Для назначения администратора используй:\n\n` +
      `/setadmin <chat_id>\n\n` +
      `Пример: /setadmin 123456789\n\n` +
      `Или для снятия прав:\n` +
      `/setadmin <chat_id> user`
    );
    return;
  }
  
  const targetChatId = parseInt(text[1]);
  if (isNaN(targetChatId)) {
    await bot.sendMessage(chatId, '❌ Неверный chat_id. Используй число.');
    return;
  }
  
  const newRole = text[2] || 'admin';
  if (newRole !== 'admin' && newRole !== 'user') {
    await bot.sendMessage(chatId, '❌ Неверная роль. Используй "admin" или "user".');
    return;
  }
  
  const success = await setUserRole(targetChatId, newRole);
  if (success) {
    const roleText = newRole === 'admin' ? 'администратором' : 'пользователем';
    logger.success(`Админ ${chatId} назначил пользователя ${targetChatId} ${roleText}`);
    await bot.sendMessage(
      chatId,
      `✅ Пользователь ${targetChatId} теперь ${roleText}.`
    );
    
    // Уведомляем пользователя, если он подписан
    try {
      const roleEmoji = newRole === 'admin' ? '👑' : '👤';
      await bot.sendMessage(
        targetChatId,
        `${roleEmoji} Ваша роль изменена на: ${newRole === 'admin' ? 'Администратор' : 'Пользователь'}`
      );
    } catch (error) {
      // Пользователь не подписан или заблокировал бота
    }
  } else {
    await bot.sendMessage(chatId, `❌ Ошибка при изменении роли.`);
  }
});

// Обработка нажатий на inline-кнопки
bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;
  const username = query.from.username || 'Unknown';
  
  // Подтверждаем получение callback
  await bot.answerCallbackQuery(query.id);
  
  botLogger.command(`callback:${data}`, chatId, username);
  
  const isUserAdmin = await isAdmin(chatId);
  
  switch (data) {
    case 'get_quote':
      const quote = await getRandomQuote();
      if (!quote) {
        await bot.sendMessage(chatId, '❌ В базе данных пока нет цитат. Добавьте первую цитату командой /addquote');
        return;
      }
      const quoteMessage = `💬 Случайная цитата:\n\n"${quote.text}"\n\n— ${quote.author}`;
      const quoteKeyboard = isUserAdmin ? createAdminKeyboard() : createUserKeyboard();
      await bot.sendMessage(chatId, quoteMessage, quoteKeyboard);
      break;
      
    case 'subscribe':
      const subscribed = await isSubscribed(chatId);
      if (subscribed) {
        await bot.sendMessage(chatId, '✅ Ты уже подписан на бота!', 
          isUserAdmin ? createAdminKeyboard() : createUserKeyboard());
      } else {
        const firstName = query.from.first_name || 'друг';
        await addSubscriber(chatId, username, firstName);
        botLogger.subscriberAdded(chatId, username);
        await bot.sendMessage(chatId, '✅ Отлично! Теперь ты подписан на бота. Используй кнопку "Получить цитату" для получения цитат.',
          isUserAdmin ? createAdminKeyboard() : createUserKeyboard());
      }
      break;
      
    case 'unsubscribe':
      const isSub = await isSubscribed(chatId);
      if (isSub) {
        await removeSubscriber(chatId);
        botLogger.subscriberRemoved(chatId);
        await bot.sendMessage(chatId, '😢 Ты отписался от бота. Используй кнопку "Подписаться", чтобы вернуться!',
          isUserAdmin ? createAdminKeyboard() : createUserKeyboard());
      } else {
        await bot.sendMessage(chatId, 'Ты не подписан на бота. Используй кнопку "Подписаться" для подписки.',
          isUserAdmin ? createAdminKeyboard() : createUserKeyboard());
      }
      break;
      
    case 'info':
      const totalSubscribers = await getSubscribersCount();
      const totalQuotes = await getQuotesCount();
      const userRole = await getUserRole(chatId);
      
      let roleEmoji = '👤';
      let roleText = 'Пользователь';
      if (userRole === 'admin') {
        roleEmoji = '👑';
        roleText = 'Администратор';
      }
      
      const infoKeyboard = userRole === 'admin' ? createAdminKeyboard() : createUserKeyboard();
      await bot.sendMessage(
        chatId,
        `ℹ️ Информация о боте:\n\n` +
        `📊 Всего подписчиков: ${totalSubscribers}\n` +
        `📚 Цитат в базе: ${totalQuotes}\n` +
        `${roleEmoji} Ваша роль: ${roleText}`,
        infoKeyboard
      );
      break;
      
    case 'add_quote':
      if (!isUserAdmin) {
        await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
        return;
      }
      await bot.sendMessage(
        chatId,
        `📝 Для добавления цитаты отправь сообщение в формате:\n\n` +
        `"Текст цитаты" - Автор\n\n` +
        `Пример:\n` +
        `"Успех — это способность идти от неудачи к неудаче, не теряя энтузиазма." - Уинстон Черчилль\n\n` +
        `Или отправь /cancel для отмены.`,
        createAdminKeyboard()
      );
      waitingForQuote.set(chatId, true);
      break;
      
    case 'list_quotes':
      if (!isUserAdmin) {
        await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
        return;
      }
      const quotes = await getAllQuotesWithInfo();
      if (quotes.length === 0) {
        await bot.sendMessage(chatId, '📭 В базе данных пока нет цитат.', createAdminKeyboard());
        return;
      }
      const chunkSize = 10;
      for (let i = 0; i < quotes.length; i += chunkSize) {
        const chunk = quotes.slice(i, i + chunkSize);
        let message = `📚 Список цитат (${i + 1}-${Math.min(i + chunkSize, quotes.length)} из ${quotes.length}):\n\n`;
        chunk.forEach((quote, index) => {
          const shortText = quote.text.length > 50 ? quote.text.substring(0, 50) + '...' : quote.text;
          message += `${i + index + 1}. ID: ${quote.id}\n"${shortText}"\n— ${quote.author}\n\n`;
        });
        await bot.sendMessage(chatId, message, i === 0 ? createAdminKeyboard() : {});
      }
      break;
      
    case 'list_subscribers':
      if (!isUserAdmin) {
        await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
        return;
      }
      const subscribers = await getAllSubscribersInfo();
      if (subscribers.length === 0) {
        await bot.sendMessage(chatId, '📭 Нет подписчиков.', createAdminKeyboard());
        return;
      }
      const activeSubscribers = subscribers.filter(s => s.is_active === 1);
      const admins = subscribers.filter(s => s.role === 'admin');
      const users = subscribers.filter(s => s.role === 'user');
      
      let subMessage = `👥 Список подписчиков:\n\n`;
      subMessage += `📊 Статистика:\n`;
      subMessage += `Всего: ${subscribers.length}\n`;
      subMessage += `Активных: ${activeSubscribers.length}\n`;
      subMessage += `Админов: ${admins.length}\n`;
      subMessage += `Пользователей: ${users.length}\n\n`;
      subMessage += `📋 Детали:\n\n`;
      
      const displayCount = Math.min(20, subscribers.length);
      subscribers.slice(0, displayCount).forEach((sub, index) => {
        const roleEmoji = sub.role === 'admin' ? '👑' : '👤';
        const statusEmoji = sub.is_active === 1 ? '✅' : '❌';
        subMessage += `${index + 1}. ${roleEmoji} ${statusEmoji} ${sub.first_name || 'Без имени'}`;
        if (sub.username) subMessage += ` (@${sub.username})`;
        subMessage += `\n   ID: ${sub.chat_id} | Роль: ${sub.role}\n\n`;
      });
      
      if (subscribers.length > displayCount) {
        subMessage += `... и еще ${subscribers.length - displayCount} подписчиков`;
      }
      
      await bot.sendMessage(chatId, subMessage, createAdminKeyboard());
      break;
      
    case 'edit_quote_menu':
      if (!isUserAdmin) {
        await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
        return;
      }
      await bot.sendMessage(
        chatId,
        `📝 Для редактирования цитаты используй:\n\n` +
        `/editquote <ID_цитаты>\n\n` +
        `Пример: /editquote 5\n\n` +
        `После этого отправь новую цитату в формате:\n` +
        `"Текст цитаты" - Автор`,
        createAdminKeyboard()
      );
      break;
      
    case 'delete_quote_menu':
      if (!isUserAdmin) {
        await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
        return;
      }
      await bot.sendMessage(
        chatId,
        `🗑️ Для удаления цитаты используй:\n\n` +
        `/deletequote <ID_цитаты>\n\n` +
        `Пример: /deletequote 5`,
        createAdminKeyboard()
      );
      break;
      
    case 'admin_menu':
      if (!isUserAdmin) {
        await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
        return;
      }
      await bot.sendMessage(
        chatId,
        `👑 Меню администратора:\n\n` +
        `Используй команды:\n` +
        `/setadmin <chat_id> - назначить админа\n` +
        `/setadmin <chat_id> user - снять права админа\n\n` +
        `Или используй кнопки ниже для быстрого доступа.`,
        createAdminKeyboard()
      );
      break;
      
    case 'export_quotes':
      if (!isUserAdmin) {
        await bot.sendMessage(chatId, '❌ У вас нет прав для выполнения этой команды.');
        return;
      }
      
      try {
        const quotes = await getAllQuotes();
        
        if (quotes.length === 0) {
          await bot.sendMessage(chatId, '📭 В базе данных нет цитат для экспорта.', createAdminKeyboard());
          return;
        }
        
        // Создаем JSON файл с цитатами
        const exportData = {
          exportDate: new Date().toISOString(),
          totalQuotes: quotes.length,
          quotes: quotes.map(q => ({
            id: q.id,
            text: q.text,
            author: q.author,
            created_at: q.created_at
          }))
        };
        
        const fileName = `quotes_export_${Date.now()}.json`;
        const filePath = join(process.cwd(), fileName);
        
        // Записываем файл
        writeFileSync(filePath, JSON.stringify(exportData, null, 2), 'utf8');
        
        logger.success(`Админ ${chatId} экспортировал ${quotes.length} цитат в файл ${fileName}`);
        
        // Отправляем файл пользователю
        await bot.sendDocument(chatId, filePath, {
          caption: `📥 Экспорт цитат\n\nВсего цитат: ${quotes.length}\nФормат: JSON`,
          reply_markup: createAdminKeyboard().reply_markup
        });
        
        // Удаляем временный файл после отправки
        setTimeout(() => {
          try {
            unlinkSync(filePath);
            logger.debug(`Временный файл ${fileName} удален`);
          } catch (error) {
            logger.warn(`Не удалось удалить временный файл ${fileName}: ${error.message}`);
          }
        }, 5000);
        
      } catch (error) {
        logger.error(`Ошибка экспорта цитат для ${chatId}`, error);
        await bot.sendMessage(chatId, '❌ Ошибка при экспорте цитат. Попробуйте позже.', createAdminKeyboard());
      }
      break;
      
    default:
      logger.debug(`Неизвестный callback_data: ${data}`);
  }
});

// Обработка ошибок
bot.on('polling_error', (error) => {
  logger.error('Ошибка polling Telegram API', error);
});

// Обработка неизвестных команд и добавления цитат
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  
  // Игнорируем команды и служебные сообщения
  if (msg.text && msg.text.startsWith('/')) {
    return;
  }
  
  // Если пользователь ожидает добавления цитаты
  if (waitingForQuote.has(chatId) && msg.text) {
    waitingForQuote.delete(chatId);
    
    // Проверяем права доступа
    if (!(await isAdmin(chatId))) {
      await bot.sendMessage(chatId, '❌ У вас нет прав для добавления цитат.');
      return;
    }
    
    // Парсим формат: "Текст" - Автор
    const match = msg.text.match(/^["']?(.+?)["']?\s*[-–—]\s*(.+)$/);
    
    if (match) {
      const quoteText = match[1].trim();
      const quoteAuthor = match[2].trim();
      
      if (quoteText.length < 5) {
        await bot.sendMessage(chatId, '❌ Текст цитаты слишком короткий. Минимум 5 символов.');
        return;
      }
      
      if (quoteAuthor.length < 2) {
        await bot.sendMessage(chatId, '❌ Имя автора слишком короткое. Минимум 2 символа.');
        return;
      }
      
      const result = await addQuote(quoteText, quoteAuthor, chatId);
      
      if (result.success) {
        logger.success(`Добавлена новая цитата ID: ${result.id} от админа ${chatId}`);
        await bot.sendMessage(
          chatId,
          `✅ Цитата успешно добавлена!\n\n` +
          `"${quoteText}"\n— ${quoteAuthor}\n\n` +
          `ID цитаты: ${result.id}`
        );
      } else {
        logger.error(`Ошибка добавления цитаты от ${chatId}`, new Error(result.error));
        await bot.sendMessage(chatId, `❌ Ошибка при добавлении цитаты: ${result.error}`);
      }
    } else {
      await bot.sendMessage(
        chatId,
        `❌ Неверный формат. Используй:\n\n` +
        `"Текст цитаты" - Автор\n\n` +
        `Пример:\n` +
        `"Успех — это способность идти от неудачи к неудаче." - Уинстон Черчилль`
      );
    }
    return;
  }
  
  // Если пользователь редактирует цитату
  if (editingQuote.has(chatId) && msg.text) {
    const quoteId = editingQuote.get(chatId);
    editingQuote.delete(chatId);
    
    // Парсим формат: "Текст" - Автор
    const match = msg.text.match(/^["']?(.+?)["']?\s*[-–—]\s*(.+)$/);
    
    if (match) {
      const quoteText = match[1].trim();
      const quoteAuthor = match[2].trim();
      
      if (quoteText.length < 5) {
        await bot.sendMessage(chatId, '❌ Текст цитаты слишком короткий. Минимум 5 символов.');
        return;
      }
      
      if (quoteAuthor.length < 2) {
        await bot.sendMessage(chatId, '❌ Имя автора слишком короткое. Минимум 2 символа.');
        return;
      }
      
      const result = await updateQuote(quoteId, quoteText, quoteAuthor);
      
      if (result.success) {
        logger.success(`Цитата ${quoteId} обновлена админом ${chatId}`);
        await bot.sendMessage(
          chatId,
          `✅ Цитата успешно обновлена!\n\n` +
          `ID: ${quoteId}\n` +
          `"${quoteText}"\n— ${quoteAuthor}`
        );
      } else {
        logger.error(`Ошибка обновления цитаты ${quoteId} от ${chatId}`, new Error(result.error));
        await bot.sendMessage(chatId, `❌ Ошибка при обновлении цитаты: ${result.error}`);
      }
    } else {
      await bot.sendMessage(
        chatId,
        `❌ Неверный формат. Используй:\n\n` +
        `"Текст цитаты" - Автор\n\n` +
        `Пример:\n` +
        `"Успех — это способность идти от неудачи к неудаче." - Уинстон Черчилль`
      );
    }
    return;
  }
  
  // На любое другое сообщение отвечаем подсказкой
  if (msg.text) {
    await bot.sendMessage(
      chatId,
      'Не понимаю эту команду. Используй /start для начала работы с ботом.'
    );
  }
});

// Обработка завершения процесса
process.on('SIGINT', async () => {
  logger.separator();
  logger.warn('Получен сигнал SIGINT, закрываем соединения...');
  await closeDatabase();
  logger.success('Бот успешно остановлен');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.separator();
  logger.warn('Получен сигнал SIGTERM, закрываем соединения...');
  await closeDatabase();
  logger.success('Бот успешно остановлен');
  process.exit(0);
});

logger.separator();
logger.success('Telegram бот запущен и готов к работе!');
logger.separator();
