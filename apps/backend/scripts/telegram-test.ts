// Telegram alert setup helper. Usage: pnpm --filter backend alerts:test
// With only TELEGRAM_BOT_TOKEN set: waits for someone to message the bot, then prints the chat id.
// With TELEGRAM_ALERT_CHAT_ID set too: sends one test message.
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const chatId = process.env.TELEGRAM_ALERT_CHAT_ID?.trim();

type Chat = { id: number; type: string; title?: string; username?: string; first_name?: string };
type Update = {
  message?: { chat: Chat };
  my_chat_member?: { chat: Chat };
  channel_post?: { chat: Chat };
};
type Reply = { ok: boolean; description?: string; result?: unknown };

async function call(method: string, body: object): Promise<Reply> {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(40_000),
  });
  return (await response.json()) as Reply;
}

async function main() {
  if (!token) throw new Error("Set TELEGRAM_BOT_TOKEN in apps/backend/.env first");
  if (chatId) {
    const reply = await call("sendMessage", {
      chat_id: chatId,
      text: "✅ Trophy: kênh báo lỗi đã hoạt động.",
    });
    if (!reply.ok) throw new Error(`Telegram: ${reply.description}`);
    console.log("Test message sent.");
    return;
  }
  const me = await call("getMe", {});
  if (!me.ok) throw new Error(`Telegram: ${me.description}`);
  console.log(
    `Open https://t.me/${(me.result as { username: string }).username}, press Start and send a message. Waiting up to 5 minutes...`,
  );
  const chats = new Map<number, Chat>();
  const deadline = Date.now() + 5 * 60 * 1000;
  while (chats.size === 0 && Date.now() < deadline) {
    const reply = await call("getUpdates", {
      timeout: 25,
      // Telegram remembers the last filter used for a bot, so always state it.
      allowed_updates: ["message", "my_chat_member", "channel_post"],
    });
    if (!reply.ok) throw new Error(`Telegram: ${reply.description}`);
    for (const update of reply.result as Update[]) {
      const chat = (update.message ?? update.my_chat_member ?? update.channel_post)?.chat;
      if (chat) chats.set(chat.id, chat);
    }
  }
  if (chats.size === 0) throw new Error("No message reached the bot.");
  for (const chat of chats.values()) {
    console.log(
      `TELEGRAM_ALERT_CHAT_ID=${chat.id}   # ${chat.type}: ${chat.title ?? chat.username ?? chat.first_name ?? ""}`,
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Telegram request failed");
  process.exitCode = 1;
});
