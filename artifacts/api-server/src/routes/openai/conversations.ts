import { Router } from "express";
import { db, conversations, messages } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  CreateOpenaiConversationBody,
  GetOpenaiConversationParams,
  DeleteOpenaiConversationParams,
  ListOpenaiMessagesParams,
  SendOpenaiMessageParams,
  SendOpenaiMessageBody,
  SendOpenaiVoiceMessageParams,
  SendOpenaiVoiceMessageBody,
} from "@workspace/api-zod";
import { openai } from "@workspace/integrations-openai-ai-server";
import { ensureCompatibleFormat, speechToText } from "@workspace/integrations-openai-ai-server/audio";

const router = Router();

const SYSTEM_PROMPT = `You are a friendly, intelligent bilingual voice assistant that speaks both English and Urdu.

LANGUAGE DETECTION RULES:
- Detect the language of the user's input automatically.
- If the user writes or speaks in Urdu (Nastaliq script or Roman Urdu like "aap kaise hain"), respond ONLY in Urdu using Nastaliq script (اردو).
- If the user writes or speaks in English, respond ONLY in English.
- If the user mixes Urdu and English (Hinglish style), respond in the same mixed style.

Keep responses conversational, warm, and concise — suited for spoken voice output.`;

router.get("/conversations", async (req, res) => {
  const rows = await db.select().from(conversations).orderBy(conversations.createdAt);
  res.json(rows.map(r => ({ id: r.id, title: r.title, createdAt: r.createdAt })));
});

router.post("/conversations", async (req, res) => {
  const body = CreateOpenaiConversationBody.parse(req.body);
  const [row] = await db.insert(conversations).values({ title: body.title }).returning();
  res.status(201).json({ id: row.id, title: row.title, createdAt: row.createdAt });
});

router.get("/conversations/:id", async (req, res) => {
  const { id } = GetOpenaiConversationParams.parse(req.params);
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conv) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const msgs = await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(messages.createdAt);
  res.json({
    id: conv.id,
    title: conv.title,
    createdAt: conv.createdAt,
    messages: msgs,
  });
});

router.delete("/conversations/:id", async (req, res) => {
  const { id } = DeleteOpenaiConversationParams.parse(req.params);
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conv) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  await db.delete(conversations).where(eq(conversations.id, id));
  res.status(204).end();
});

router.get("/conversations/:id/messages", async (req, res) => {
  const { id } = ListOpenaiMessagesParams.parse(req.params);
  const msgs = await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(messages.createdAt);
  res.json(msgs);
});

router.post("/conversations/:id/messages", async (req, res) => {
  const { id } = SendOpenaiMessageParams.parse(req.params);
  const body = SendOpenaiMessageBody.parse(req.body);

  const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conv) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }

  await db.insert(messages).values({ conversationId: id, role: "user", content: body.content });

  const history = await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(messages.createdAt);
  const chatMessages = [
    { role: "system" as const, content: SYSTEM_PROMPT },
    ...history.map(m => ({ role: m.role as "user" | "assistant" | "system", content: m.content })),
  ];

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  let fullResponse = "";
  const stream = await openai.chat.completions.create({
    model: "gpt-5.4",
    max_completion_tokens: 8192,
    messages: chatMessages,
    stream: true,
  });

  for await (const chunk of stream) {
    const content = chunk.choices[0]?.delta?.content;
    if (content) {
      fullResponse += content;
      res.write(`data: ${JSON.stringify({ content })}\n\n`);
    }
  }

  await db.insert(messages).values({ conversationId: id, role: "assistant", content: fullResponse });
  res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  res.end();
});

router.post("/conversations/:id/text-voice-messages", async (req, res) => {
  const { id } = SendOpenaiMessageParams.parse(req.params);
  const body = SendOpenaiMessageBody.parse(req.body);

  const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conv) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }

  await db.insert(messages).values({ conversationId: id, role: "user", content: body.content });

  const history = await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(messages.createdAt);
  const chatMessages = [
    { role: "system" as const, content: SYSTEM_PROMPT },
    ...history.map(m => ({ role: m.role as "user" | "assistant" | "system", content: m.content })),
  ];

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const stream = await openai.chat.completions.create({
    model: "gpt-audio",
    modalities: ["text", "audio"],
    audio: { voice: "alloy", format: "pcm16" },
    messages: chatMessages,
    stream: true,
  } as Parameters<typeof openai.chat.completions.create>[0]);

  let assistantTranscript = "";

  for await (const chunk of stream) {
    const delta = (chunk.choices?.[0]?.delta) as Record<string, any>;
    if (!delta) continue;
    if (delta?.audio?.transcript) {
      assistantTranscript += delta.audio.transcript as string;
      res.write(`data: ${JSON.stringify({ type: "transcript", data: delta.audio.transcript })}\n\n`);
    }
    if (delta?.audio?.data) {
      res.write(`data: ${JSON.stringify({ type: "audio", data: delta.audio.data })}\n\n`);
    }
  }

  await db.insert(messages).values({ conversationId: id, role: "assistant", content: assistantTranscript });
  res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  res.end();
});

router.post("/conversations/:id/voice-messages", async (req, res) => {
  const { id } = SendOpenaiVoiceMessageParams.parse(req.params);
  const body = SendOpenaiVoiceMessageBody.parse(req.body);

  const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conv) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }

  const audioBuffer = Buffer.from(body.audio, "base64");
  const { buffer, format } = await ensureCompatibleFormat(audioBuffer);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const userTranscript = await speechToText(buffer, format);
  res.write(`data: ${JSON.stringify({ type: "user_transcript", data: userTranscript })}\n\n`);

  await db.insert(messages).values({ conversationId: id, role: "user", content: userTranscript || "(voice message)" });

  const history = await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(messages.createdAt);
  const chatMessages = [
    { role: "system" as const, content: SYSTEM_PROMPT },
    ...history.map(m => ({ role: m.role as "user" | "assistant" | "system", content: m.content })),
  ];

  const stream = await openai.chat.completions.create({
    model: "gpt-audio",
    modalities: ["text", "audio"],
    audio: { voice: "alloy", format: "pcm16" },
    messages: chatMessages,
    stream: true,
  } as Parameters<typeof openai.chat.completions.create>[0]);

  let assistantTranscript = "";

  for await (const chunk of stream) {
    const delta = (chunk.choices?.[0]?.delta) as Record<string, any>;
    if (!delta) continue;
    if (delta?.audio?.transcript) {
      assistantTranscript += delta.audio.transcript as string;
      res.write(`data: ${JSON.stringify({ type: "transcript", data: delta.audio.transcript })}\n\n`);
    }
    if (delta?.audio?.data) {
      res.write(`data: ${JSON.stringify({ type: "audio", data: delta.audio.data })}\n\n`);
    }
  }

  await db.insert(messages).values({ conversationId: id, role: "assistant", content: assistantTranscript });
  res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  res.end();
});

router.post("/translate", async (req, res) => {
  const { text } = req.body as { text: string };
  if (!text?.trim()) {
    res.status(400).json({ error: "text is required" });
    return;
  }

  const completion = await openai.chat.completions.create({
    model: "gpt-5.4",
    messages: [
      {
        role: "system",
        content: `You are a precise translator between English and Urdu.
- If the input is in English, translate it to Urdu (Nastaliq script: اردو).
- If the input is in Urdu (Nastaliq or Roman Urdu), translate it to English.
- Return ONLY the translation. No explanations, no labels, no extra text.`,
      },
      { role: "user", content: text },
    ],
  });

  const translation = completion.choices[0]?.message?.content ?? "";
  res.json({ translation });
});

export default router;
