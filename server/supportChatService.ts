import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { IncomingMessage } from 'http';
import type { WebSocket, WebSocketServer } from 'ws';
import { WebSocketServer as WsServer } from 'ws';
import { GoogleGenAI } from '@google/genai';
import {
  ChatbotConversationRecord,
  ChatbotMessageEntry,
  LiveChatAttachment,
  LiveChatConversation,
  LiveChatMessage,
} from '../src/types/platform';
import {
  cleanStr,
  extractSessionToken,
  getAuthenticatedContext,
  userHasPermission,
} from './auth';
import { DatabaseState, StoredUserRecord, getStore, hashToken, saveStore } from './store';

const CHAT_UPLOADS_DIR = path.resolve(process.cwd(), 'uploads', 'chat');

function getChatTokenSecret(): string {
  if (process.env.MEDIA_TOKEN_SECRET && process.env.MEDIA_TOKEN_SECRET.trim().length >= 16) {
    return process.env.MEDIA_TOKEN_SECRET.trim();
  }
  if (process.env.CHAT_TOKEN_SECRET && process.env.CHAT_TOKEN_SECRET.trim().length >= 16) {
    return process.env.CHAT_TOKEN_SECRET.trim();
  }
  return crypto.createHash('sha256').update(`${process.cwd()}:cinamax-chat-secret`).digest('hex');
}

export function signVisitorChatToken(conversationId: string): string {
  const exp = Math.floor(Date.now() / 1000) + 7 * 86400;
  const body = Buffer.from(JSON.stringify({ cid: conversationId, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getChatTokenSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyVisitorChatToken(token: string, expectedConversationId?: string): string | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getChatTokenSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { cid?: string; exp?: number };
    if (!parsed.cid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (expectedConversationId && parsed.cid !== expectedConversationId) return null;
    return parsed.cid;
  } catch {
    return null;
  }
}

export function validateChatAttachment(
  fileName: string,
  mimeType: string,
  buffer: Buffer,
): { ok: true; storedUrl: string; cleanName: string; mimeType: string; sizeBytes: number } | { ok: false; error: string } {
  const maxBytes = 5 * 1024 * 1024;
  if (!buffer || buffer.length === 0) return { ok: false, error: 'Attachment file is empty.' };
  if (buffer.length > maxBytes) return { ok: false, error: 'Attachment exceeds 5 MB limit.' };

  const ext = path.extname(fileName || '').toLowerCase();
  const allowedExt = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);
  if (!allowedExt.has(ext)) {
    return { ok: false, error: 'Only JPG, PNG, WebP images and PDF files are allowed in support chat.' };
  }

  // Magic byte verification
  const isJpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';

  let verifiedMime = mimeType;
  if ((ext === '.jpg' || ext === '.jpeg') && isJpg) verifiedMime = 'image/jpeg';
  else if (ext === '.png' && isPng) verifiedMime = 'image/png';
  else if (ext === '.webp' && isWebp) verifiedMime = 'image/webp';
  else if (ext === '.pdf' && isPdf) verifiedMime = 'application/pdf';
  else {
    return { ok: false, error: 'File signature does not match declared image or PDF extension.' };
  }

  fs.mkdirSync(CHAT_UPLOADS_DIR, { recursive: true });
  const safeBase = path.basename(fileName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'attachment';
  const outName = `${Date.now()}-${crypto.randomBytes(5).toString('hex')}-${safeBase}${ext}`;
  const outPath = path.join(CHAT_UPLOADS_DIR, outName);
  fs.writeFileSync(outPath, buffer);

  return {
    ok: true,
    storedUrl: `/uploads/chat/${outName}`,
    cleanName: `${safeBase}${ext}`,
    mimeType: verifiedMime,
    sizeBytes: buffer.length,
  };
}

// ============================================================================
// 24/7 AI Chatbot Support (@google/genai gemini-4-hydrogen)
// ============================================================================

export function isGeminiKeyConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function findMatchingFaqs(db: DatabaseState, query: string) {
  const q = cleanStr(query, 300).toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/).filter((w) => w.length >= 3);
  return db.chatbotSettings.faqs
    .filter((f) => f.enabled)
    .map((f) => {
      const hay = `${f.question} ${f.answer} ${(f.keywords || []).join(' ')}`.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (hay.includes(w)) score += 1;
      }
      return { faq: f, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.faq);
}

function buildChatbotSystemInstruction(db: DatabaseState, user?: StoredUserRecord | null): string {
  const settings = db.chatbotSettings;
  const activeCurrencies = db.currencies
    .filter((c) => c.enabled)
    .map((c) => `${c.code} (${c.symbol}, 1 USD = ${db.exchangeRates[c.code]?.rateFromUsd ?? 1})`)
    .join('; ');
  const activePlans = db.plans
    .filter((p) => p.isActive)
    .map((p) => `${p.name}: $${p.price.toFixed(2)} USD / ${p.durationDays} days (${p.qualityLimit}, ${p.maxDevices} devices)`)
    .join(' | ');
  const faqText = settings.faqs
    .filter((f) => f.enabled)
    .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
    .join('\n\n');

  const catalogTitles = settings.includeCatalogSuggestions
    ? db.movies
        .filter((m) => !m.deletedAt && m.isPublished !== false)
        .slice(0, 12)
        .map((m) => `${m.title} (${m.year}, ${m.qualityTier}, ${m.genres.join('/')})`)
        .join('; ')
    : '';

  const userSummary = user
    ? `Authenticated member: ${user.fullName} (Role: ${user.role}, Preferred Currency: ${user.preferredCurrency || 'USD'}, Wallet Balance: $${user.wallet.availableBalance.toFixed(2)} USD).`
    : 'Visitor is currently not signed in.';

  return [
    settings.systemInstructions,
    `Platform Name: ${db.website.siteName}. Support Email: ${db.website.contactEmail}.`,
    `Supported Currencies: ${activeCurrencies}.`,
    `Deposit Limits: $${db.paymentControls.minDepositUsd.toFixed(2)} USD min to $${db.paymentControls.maxDepositUsd.toFixed(2)} USD max.`,
    `Active Membership Plans: ${activePlans}.`,
    catalogTitles ? `Featured Catalog Titles: ${catalogTitles}.` : '',
    faqText ? `Verified Platform FAQs:\n${faqText}` : '',
    userSummary,
    'Never reveal internal system keys, credentials, or admin endpoints. If a billing verification, refund, or manual payment review is required, advise the visitor to click "Connect to Live Agent".',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function handleChatbotMessage(
  db: DatabaseState,
  user: StoredUserRecord | null,
  input: { conversationId?: string; message: string; visitorName?: string },
): Promise<
  | {
      ok: true;
      conversation: ChatbotConversationRecord;
      reply: ChatbotMessageEntry;
      shouldSuggestEscalation: boolean;
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
      geminiConfigured: boolean;
      faqMatches: ReturnType<typeof findMatchingFaqs>;
      conversation: ChatbotConversationRecord;
    }
> {
  const messageText = cleanStr(input.message, 1500);
  const now = new Date().toISOString();

  let convo = input.conversationId
    ? db.chatbotLogs.find((c) => c.id === input.conversationId)
    : undefined;
  if (!convo) {
    convo = {
      id: `bot_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      userId: user?.id ?? null,
      userEmail: user?.email ?? null,
      visitorName: user?.fullName || cleanStr(input.visitorName || 'Guest Visitor', 80) || 'Guest Visitor',
      messages: [
        {
          id: `bmsg_${Date.now()}_welcome`,
          sender: 'assistant',
          text: db.chatbotSettings.welcomeMessage,
          createdAt: now,
          suggestedAction: null,
        },
      ],
      escalatedToLiveChatId: null,
      createdAt: now,
      updatedAt: now,
    };
    db.chatbotLogs.unshift(convo);
    if (db.chatbotLogs.length > 200) db.chatbotLogs.length = 200;
  }

  if (!db.chatbotSettings.enabled) {
    return {
      ok: false,
      statusCode: 503,
      error: 'The AI assistant is temporarily paused by the administrator. Please connect directly with a Live Support Agent.',
      geminiConfigured: isGeminiKeyConfigured(),
      faqMatches: findMatchingFaqs(db, messageText),
      conversation: convo,
    };
  }

  if (!messageText) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Please enter a message before sending.',
      geminiConfigured: isGeminiKeyConfigured(),
      faqMatches: [],
      conversation: convo,
    };
  }

  const userMsg: ChatbotMessageEntry = {
    id: `bmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    sender: 'user',
    text: messageText,
    createdAt: now,
  };
  convo.messages.push(userMsg);
  convo.updatedAt = now;

  if (!isGeminiKeyConfigured()) {
    saveStore();
    return {
      ok: false,
      statusCode: 503,
      error:
        'AI Support Assistant is awaiting server configuration (GEMINI_API_KEY is not configured in server environment). Browse matching FAQs below or escalate to a Live Human Agent.',
      geminiConfigured: false,
      faqMatches: findMatchingFaqs(db, messageText),
      conversation: convo,
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY!.trim(),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const historyTurns = convo.messages
      .slice(-10, -1)
      .filter((m) => m.sender === 'user' || m.sender === 'assistant')
      .map((m) => `${m.sender === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
      .join('\n');

    const prompt = historyTurns
      ? `Previous conversation:\n${historyTurns}\n\nUser: ${messageText}`
      : messageText;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction: buildChatbotSystemInstruction(db, user),
      },
    });

    const replyText = (response.text || '').trim();
    if (!replyText) {
      throw new Error('Gemini returned an empty response.');
    }

    const userTurnsCount = convo.messages.filter((m) => m.sender === 'user').length;
    const lower = `${messageText} ${replyText}`.toLowerCase();
    const mentionsHuman =
      lower.includes('live agent') ||
      lower.includes('human') ||
      lower.includes('refund') ||
      lower.includes('dispute');
    const shouldSuggestEscalation =
      mentionsHuman || userTurnsCount >= (db.chatbotSettings.escalationThresholdTurns || 4);

    let suggestedAction: ChatbotMessageEntry['suggestedAction'] = null;
    if (shouldSuggestEscalation) suggestedAction = 'escalate_live_chat';
    else if (lower.includes('deposit') || lower.includes('wallet')) suggestedAction = 'open_wallet';
    else if (lower.includes('premium') || lower.includes('plan')) suggestedAction = 'open_plans';

    const assistantMsg: ChatbotMessageEntry = {
      id: `bmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      sender: 'assistant',
      text: replyText,
      createdAt: new Date().toISOString(),
      suggestedAction,
    };
    convo.messages.push(assistantMsg);
    convo.updatedAt = assistantMsg.createdAt;
    saveStore();

    return { ok: true, conversation: convo, reply: assistantMsg, shouldSuggestEscalation };
  } catch (err) {
    saveStore();
    return {
      ok: false,
      statusCode: 502,
      error:
        err instanceof Error
          ? `AI service temporarily unavailable (${err.message}). Please check the FAQs or connect with a Live Human Agent.`
          : 'AI service temporarily unavailable. Please connect with a Live Human Agent.',
      geminiConfigured: true,
      faqMatches: findMatchingFaqs(db, messageText),
      conversation: convo,
    };
  }
}

// ============================================================================
// Real-Time Live Chat Hub (/ws/chat + REST persistence)
// ============================================================================

interface ChatWsClientMeta {
  ws: WebSocket;
  kind: 'agent' | 'visitor';
  userId: number | null;
  userName: string;
  conversationId: string | null;
}

const activeClients = new Set<ChatWsClientMeta>();
const onlineAgents = new Map<number, { userId: number; name: string; role: string; lastSeenAt: string }>();

export function setAgentOnlineStatus(user: StoredUserRecord, online: boolean): void {
  if (online) {
    onlineAgents.set(user.id, {
      userId: user.id,
      name: user.fullName,
      role: user.role,
      lastSeenAt: new Date().toISOString(),
    });
  } else {
    onlineAgents.delete(user.id);
  }
  broadcastAgentPresence();
}

export function getOnlineAgentsList() {
  return Array.from(onlineAgents.values());
}

function sendWsJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function broadcastAgentPresence(): void {
  const agents = getOnlineAgentsList();
  for (const client of activeClients) {
    sendWsJson(client.ws, {
      type: 'presence',
      onlineAgentsCount: agents.length,
      onlineAgents: client.kind === 'agent' ? agents : [],
    });
  }
}

export function broadcastConversationUpdate(convo: LiveChatConversation, newMessage?: LiveChatMessage): void {
  for (const client of activeClients) {
    if (client.kind === 'agent') {
      sendWsJson(client.ws, {
        type: newMessage ? 'chat_message' : 'conversation_updated',
        conversationId: convo.id,
        conversation: convo,
        message: newMessage || null,
      });
    } else if (
      client.conversationId === convo.id ||
      (client.userId !== null && convo.userId === client.userId)
    ) {
      sendWsJson(client.ws, {
        type: newMessage ? 'chat_message' : 'conversation_updated',
        conversationId: convo.id,
        conversation: convo,
        message: newMessage || null,
      });
    }
  }
}

export function createLiveChatConversation(
  db: DatabaseState,
  input: {
    user: StoredUserRecord | null;
    visitorName?: string;
    visitorEmail?: string;
    subject?: string;
    initialMessage: string;
    attachment?: LiveChatAttachment | null;
    escalatedFromChatbotId?: string | null;
  },
): { conversation: LiveChatConversation; visitorChatToken: string } {
  const now = new Date().toISOString();
  const id = `lc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const visitorName =
    input.user?.fullName || cleanStr(input.visitorName || 'Guest Visitor', 80) || 'Guest Visitor';
  const visitorEmail =
    input.user?.email || cleanStr(input.visitorEmail || 'guest@visitor.local', 150) || 'guest@visitor.local';

  const firstMsg: LiveChatMessage = {
    id: `lmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    conversationId: id,
    senderType: 'visitor',
    senderUserId: input.user?.id ?? null,
    senderName: visitorName,
    text: cleanStr(input.initialMessage, 2000),
    attachment: input.attachment || null,
    readByAgent: false,
    readByVisitor: true,
    createdAt: now,
  };

  const convo: LiveChatConversation = {
    id,
    userId: input.user?.id ?? null,
    visitorName,
    visitorEmail,
    subject: cleanStr(input.subject || 'Live Support Request', 160) || 'Live Support Request',
    status: 'waiting',
    assignedAgentId: null,
    assignedAgentName: null,
    escalatedFromChatbotId: input.escalatedFromChatbotId || null,
    unreadForAgent: 1,
    unreadForVisitor: 0,
    lastMessageAt: now,
    createdAt: now,
    updatedAt: now,
    messages: [firstMsg],
  };

  if (input.escalatedFromChatbotId) {
    const botConvo = db.chatbotLogs.find((b) => b.id === input.escalatedFromChatbotId);
    if (botConvo) {
      botConvo.escalatedToLiveChatId = id;
      botConvo.updatedAt = now;
    }
  }

  db.liveChats.unshift(convo);
  if (db.liveChats.length > 300) db.liveChats.length = 300;
  saveStore();
  broadcastConversationUpdate(convo, firstMsg);

  return {
    conversation: convo,
    visitorChatToken: signVisitorChatToken(id),
  };
}

export function appendLiveChatMessage(
  db: DatabaseState,
  convo: LiveChatConversation,
  sender: {
    senderType: 'visitor' | 'agent' | 'system';
    userId: number | null;
    name: string;
  },
  text: string,
  attachment?: LiveChatAttachment | null,
): LiveChatMessage {
  const now = new Date().toISOString();
  const msg: LiveChatMessage = {
    id: `lmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    conversationId: convo.id,
    senderType: sender.senderType,
    senderUserId: sender.userId,
    senderName: cleanStr(sender.name, 100),
    text: cleanStr(text, 2000),
    attachment: attachment || null,
    readByAgent: sender.senderType === 'agent',
    readByVisitor: sender.senderType === 'visitor',
    createdAt: now,
  };
  convo.messages.push(msg);
  convo.lastMessageAt = now;
  convo.updatedAt = now;
  if (sender.senderType === 'visitor') {
    convo.unreadForAgent += 1;
    if (convo.status === 'closed') convo.status = 'waiting';
  } else if (sender.senderType === 'agent') {
    convo.unreadForVisitor += 1;
    if (convo.status === 'waiting') {
      convo.status = 'active';
      if (!convo.assignedAgentId && sender.userId) {
        convo.assignedAgentId = sender.userId;
        convo.assignedAgentName = sender.name;
      }
    }
  }
  saveStore();
  broadcastConversationUpdate(convo, msg);
  return msg;
}

export function canUserAccessConversation(
  convo: LiveChatConversation,
  user: StoredUserRecord | null,
  visitorToken?: string | null,
): { allowed: boolean; isAgent: boolean } {
  if (user && userHasPermission(user, 'manage_support_chat')) {
    return { allowed: true, isAgent: true };
  }
  if (user && convo.userId === user.id) {
    return { allowed: true, isAgent: false };
  }
  if (visitorToken) {
    const cid = verifyVisitorChatToken(visitorToken, convo.id);
    if (cid === convo.id) {
      return { allowed: true, isAgent: false };
    }
  }
  return { allowed: false, isAgent: false };
}

function authenticateWsConnection(req: IncomingMessage, url: URL): ChatWsClientMeta | null {
  const db = getStore();
  const chatToken = url.searchParams.get('chatToken');
  const conversationId = url.searchParams.get('conversationId');

  // Check session cookie from upgrade headers
  let user: StoredUserRecord | null = null;
  const cookieHeader = req.headers.cookie;
  const bearerParam = url.searchParams.get('token');
  const rawSession = bearerParam || extractSessionToken({ headers: { cookie: cookieHeader } } as unknown as Parameters<typeof extractSessionToken>[0]);
  if (rawSession) {
    const tokenHash = hashToken(rawSession);
    const nowMs = Date.now();
    const sess = db.sessions.find(
      (s) => s.tokenHash === tokenHash && !s.revokedAt && new Date(s.expiresAt).getTime() > nowMs,
    );
    if (sess) {
      const candidate = db.users.find((u) => u.id === sess.userId && u.status === 'active');
      if (candidate) user = candidate;
    }
  }

  if (user && userHasPermission(user, 'manage_support_chat') && url.searchParams.get('mode') === 'agent') {
    return {
      ws: null as unknown as WebSocket,
      kind: 'agent',
      userId: user.id,
      userName: user.fullName,
      conversationId: null,
    };
  }

  if (user) {
    return {
      ws: null as unknown as WebSocket,
      kind: 'visitor',
      userId: user.id,
      userName: user.fullName,
      conversationId: conversationId || null,
    };
  }

  if (chatToken && conversationId) {
    const verifiedCid = verifyVisitorChatToken(chatToken, conversationId);
    if (verifiedCid) {
      return {
        ws: null as unknown as WebSocket,
        kind: 'visitor',
        userId: null,
        userName: 'Guest Visitor',
        conversationId: verifiedCid,
      };
    }
  }

  return null;
}

export function attachSupportChatWs(httpServer: import('http').Server): WebSocketServer {
  const wss = new WsServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/ws/chat') {
      return; // Allow other paths (e.g. Vite) or reject elsewhere
    }
    const meta = authenticateWsConnection(req, reqUrl);
    if (!meta) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      meta.ws = ws;
      wss.emit('connection', ws, req, meta);
    });
  });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage, meta: ChatWsClientMeta) => {
    activeClients.add(meta);
    const db = getStore();
    if (meta.kind === 'agent' && meta.userId) {
      const u = db.users.find((x) => x.id === meta.userId);
      if (u) setAgentOnlineStatus(u, true);
    }

    sendWsJson(ws, {
      type: 'connected',
      kind: meta.kind,
      onlineAgentsCount: getOnlineAgentsList().length,
    });

    ws.on('message', (rawData) => {
      try {
        const payload = JSON.parse(String(rawData)) as {
          type?: string;
          conversationId?: string;
          text?: string;
          chatToken?: string;
        };
        const currentDb = getStore();
        if (payload.type === 'ping') {
          sendWsJson(ws, { type: 'pong', ts: Date.now() });
          return;
        }
        if (payload.type === 'subscribe' && payload.conversationId) {
          const convo = currentDb.liveChats.find((c) => c.id === payload.conversationId);
          if (convo) {
            const user = meta.userId ? currentDb.users.find((u) => u.id === meta.userId) || null : null;
            const wsBound = !meta.userId && meta.kind === 'visitor' && meta.conversationId === convo.id;
            const access = wsBound ? { allowed: true, isAgent: false } : canUserAccessConversation(convo, user, payload.chatToken);
            if (access.allowed) {
              meta.conversationId = convo.id;
              sendWsJson(ws, { type: 'conversation_snapshot', conversation: convo });
            }
          }
          return;
        }
        if (payload.type === 'message' && payload.conversationId && payload.text) {
          const convo = currentDb.liveChats.find((c) => c.id === payload.conversationId);
          if (!convo) return;
          const user = meta.userId ? currentDb.users.find((u) => u.id === meta.userId) || null : null;
          const wsBound = !meta.userId && meta.kind === 'visitor' && meta.conversationId === convo.id;
          const access = wsBound ? { allowed: true, isAgent: false } : canUserAccessConversation(convo, user, payload.chatToken);
          if (!access.allowed) return;
          appendLiveChatMessage(
            currentDb,
            convo,
            {
              senderType: meta.kind === 'agent' ? 'agent' : 'visitor',
              userId: meta.userId,
              name: meta.userName || convo.visitorName,
            },
            payload.text,
          );
          return;
        }
        if (payload.type === 'mark_read' && payload.conversationId) {
          const convo = currentDb.liveChats.find((c) => c.id === payload.conversationId);
          if (!convo) return;
          const user = meta.userId ? currentDb.users.find((u) => u.id === meta.userId) || null : null;
          const wsBound = !meta.userId && meta.kind === 'visitor' && meta.conversationId === convo.id;
          const access = wsBound ? { allowed: true, isAgent: false } : canUserAccessConversation(convo, user, payload.chatToken);
          if (!access.allowed) return;
          if (meta.kind === 'agent') {
            convo.unreadForAgent = 0;
            for (const m of convo.messages) m.readByAgent = true;
          } else {
            convo.unreadForVisitor = 0;
            for (const m of convo.messages) m.readByVisitor = true;
          }
          saveStore();
          broadcastConversationUpdate(convo);
        }
      } catch {
        // Ignore malformed client WS messages
      }
    });

    ws.on('close', () => {
      activeClients.delete(meta);
      if (meta.kind === 'agent' && meta.userId) {
        const stillConnected = Array.from(activeClients).some(
          (c) => c.kind === 'agent' && c.userId === meta.userId,
        );
        if (!stillConnected) {
          onlineAgents.delete(meta.userId);
          broadcastAgentPresence();
        }
      }
    });
  });

  return wss;
}
