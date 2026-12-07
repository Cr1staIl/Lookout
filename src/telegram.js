// Сповіщення в Telegram через власного бота (налаштовується в застосунку).
async function sendTelegram(token, chatId, text) {
  if (!token || !chatId) return false;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}`);
  return true;
}

module.exports = { sendTelegram };
