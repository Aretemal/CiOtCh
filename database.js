import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { dbLogger } from './logger.js';

let db = null;

// Инициализация базы данных
export async function initDatabase(dbPath) {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database
    });

    // Создаем таблицу подписчиков, если её нет
    await db.exec(`
      CREATE TABLE IF NOT EXISTS subscribers (
        chat_id INTEGER PRIMARY KEY,
        username TEXT,
        first_name TEXT,
        subscribed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        is_active INTEGER DEFAULT 1,
        role TEXT DEFAULT 'user'
      )
    `);

    // Создаем таблицу для цитат
    await db.exec(`
      CREATE TABLE IF NOT EXISTS quotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        author TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_by INTEGER,
        FOREIGN KEY (created_by) REFERENCES subscribers(chat_id)
      )
    `);


    dbLogger.success('База данных инициализирована');
    return db;
  } catch (error) {
    dbLogger.error('Инициализация БД', error);
    throw error;
  }
}

// Добавить подписчика
export async function addSubscriber(chatId, username = null, firstName = null, role = 'user') {
  try {
    dbLogger.query('INSERT INTO subscribers', [chatId, username, firstName, role]);
    await db.run(
      `INSERT OR REPLACE INTO subscribers (chat_id, username, first_name, is_active, subscribed_at, role) 
       VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP, ?)`,
      [chatId, username, firstName, role]
    );
    dbLogger.success(`Подписчик добавлен: ${chatId} (роль: ${role})`);
    return true;
  } catch (error) {
    dbLogger.error('Добавление подписчика', error);
    return false;
  }
}

// Удалить подписчика (отписаться)
export async function removeSubscriber(chatId) {
  try {
    dbLogger.query('UPDATE subscribers SET is_active = 0', [chatId]);
    await db.run(
      `UPDATE subscribers SET is_active = 0 WHERE chat_id = ?`,
      [chatId]
    );
    dbLogger.success(`Подписчик удален: ${chatId}`);
    return true;
  } catch (error) {
    dbLogger.error('Удаление подписчика', error);
    return false;
  }
}

// Проверить, подписан ли пользователь
export async function isSubscribed(chatId) {
  try {
    const result = await db.get(
      `SELECT is_active FROM subscribers WHERE chat_id = ?`,
      [chatId]
    );
    return result && result.is_active === 1;
  } catch (error) {
    dbLogger.error('Проверка подписки', error);
    return false;
  }
}

// Получить всех активных подписчиков
export async function getAllSubscribers() {
  try {
    const subscribers = await db.all(
      `SELECT chat_id FROM subscribers WHERE is_active = 1`
    );
    return subscribers.map(row => row.chat_id);
  } catch (error) {
    dbLogger.error('Получение подписчиков', error);
    return [];
  }
}

// Получить количество подписчиков
export async function getSubscribersCount() {
  try {
    const result = await db.get(
      `SELECT COUNT(*) as count FROM subscribers WHERE is_active = 1`
    );
    return result ? result.count : 0;
  } catch (error) {
    dbLogger.error('Подсчет подписчиков', error);
    return 0;
  }
}


// Получить случайную цитату
export async function getRandomQuote() {
  try {
    const result = await db.get(
      `SELECT id, text, author FROM quotes ORDER BY RANDOM() LIMIT 1`
    );
    return result || null;
  } catch (error) {
    dbLogger.error('Получение случайной цитаты', error);
    return null;
  }
}

// Получить все цитаты
export async function getAllQuotes() {
  try {
    const quotes = await db.all(
      `SELECT id, text, author, created_at FROM quotes ORDER BY created_at DESC`
    );
    return quotes;
  } catch (error) {
    dbLogger.error('Получение всех цитат', error);
    return [];
  }
}

// Получить количество цитат
export async function getQuotesCount() {
  try {
    const result = await db.get(
      `SELECT COUNT(*) as count FROM quotes`
    );
    return result ? result.count : 0;
  } catch (error) {
    dbLogger.error('Подсчет цитат', error);
    return 0;
  }
}

// Добавить новую цитату
export async function addQuote(text, author, createdBy = null) {
  try {
    dbLogger.query('INSERT INTO quotes', [text.substring(0, 30), author, createdBy]);
    const result = await db.run(
      `INSERT INTO quotes (text, author, created_by) VALUES (?, ?, ?)`,
      [text, author, createdBy]
    );
    dbLogger.success(`Цитата добавлена: ID ${result.lastID}`);
    return { success: true, id: result.lastID };
  } catch (error) {
    dbLogger.error('Добавление цитаты', error);
    return { success: false, error: error.message };
  }
}

// Удалить цитату
export async function deleteQuote(quoteId) {
  try {
    await db.run(`DELETE FROM quotes WHERE id = ?`, [quoteId]);
    dbLogger.success(`Цитата удалена: ID ${quoteId}`);
    return true;
  } catch (error) {
    dbLogger.error('Удаление цитаты', error);
    return false;
  }
}

// Получить роль пользователя
export async function getUserRole(chatId) {
  try {
    const result = await db.get(
      `SELECT role FROM subscribers WHERE chat_id = ?`,
      [chatId]
    );
    return result ? result.role : 'user';
  } catch (error) {
    dbLogger.error('Получение роли пользователя', error);
    return 'user';
  }
}

// Проверить, является ли пользователь админом
export async function isAdmin(chatId) {
  try {
    const role = await getUserRole(chatId);
    return role === 'admin';
  } catch (error) {
    dbLogger.error('Проверка прав админа', error);
    return false;
  }
}

// Установить роль пользователя
export async function setUserRole(chatId, role) {
  try {
    await db.run(
      `UPDATE subscribers SET role = ? WHERE chat_id = ?`,
      [role, chatId]
    );
    dbLogger.success(`Роль пользователя ${chatId} изменена на ${role}`);
    return true;
  } catch (error) {
    dbLogger.error('Установка роли пользователя', error);
    return false;
  }
}

// Получить всех подписчиков с информацией
export async function getAllSubscribersInfo() {
  try {
    const subscribers = await db.all(
      `SELECT chat_id, username, first_name, role, subscribed_at, is_active 
       FROM subscribers 
       ORDER BY subscribed_at DESC`
    );
    return subscribers;
  } catch (error) {
    dbLogger.error('Получение информации о подписчиках', error);
    return [];
  }
}

// Получить все цитаты с информацией
export async function getAllQuotesWithInfo() {
  try {
    const quotes = await db.all(
      `SELECT q.id, q.text, q.author, q.created_at, q.created_by,
              s.username, s.first_name
       FROM quotes q
       LEFT JOIN subscribers s ON q.created_by = s.chat_id
       ORDER BY q.created_at DESC`
    );
    return quotes;
  } catch (error) {
    dbLogger.error('Получение всех цитат с информацией', error);
    return [];
  }
}

// Обновить цитату
export async function updateQuote(quoteId, text, author) {
  try {
    await db.run(
      `UPDATE quotes SET text = ?, author = ? WHERE id = ?`,
      [text, author, quoteId]
    );
    dbLogger.success(`Цитата обновлена: ID ${quoteId}`);
    return { success: true };
  } catch (error) {
    dbLogger.error('Обновление цитаты', error);
    return { success: false, error: error.message };
  }
}

// Получить цитату по ID
export async function getQuoteById(quoteId) {
  try {
    const result = await db.get(
      `SELECT id, text, author, created_at, created_by FROM quotes WHERE id = ?`,
      [quoteId]
    );
    return result || null;
  } catch (error) {
    dbLogger.error('Получение цитаты по ID', error);
    return null;
  }
}

// Закрыть соединение с БД
export async function closeDatabase() {
  if (db) {
    await db.close();
    dbLogger.success('Соединение с базой данных закрыто');
  }
}
