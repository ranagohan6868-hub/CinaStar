import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import {
  AuthUser,
  ChatbotMessageEntry,
  ChatbotSettings,
  LiveChatAttachment,
  LiveChatConversation,
  PublicSiteConfig,
} from '../types/platform';

interface SupportChatWidgetProps {
  currentUser: AuthUser | null;
  siteConfig?: PublicSiteConfig | null;
  onOpenWallet?: () => void;
  onOpenPlans?: () => void;
}

type SupportTab = 'ai' | 'live';

const VISITOR_CHAT_STORAGE_KEY = 'cinastar_visitor_live_chat';

export const SupportChatWidget: React.FC<SupportChatWidgetProps> = ({
  currentUser,
  siteConfig,
  onOpenWallet,
  onOpenPlans,
}) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<SupportTab>('ai');
  const [onlineAgentsCount, setOnlineAgentsCount] = useState(0);

  // AI Assistant state
  const [botSettings, setBotSettings] = useState<ChatbotSettings | null>(null);
  const [botConversationId, setBotConversationId] = useState<string | undefined>(undefined);
  const [botMessages, setBotMessages] = useState<ChatbotMessageEntry[]>([]);
  const [botInput, setBotInput] = useState('');
  const [botBusy, setBotBusy] = useState(false);
  const [botNotice, setBotNotice] = useState<string | null>(null);

  // Live Chat state
  const [liveConversations, setLiveConversations] = useState<LiveChatConversation[]>([]);
  const [activeLiveChat, setActiveLiveChat] = useState<LiveChatConversation | null>(null);
  const [visitorChatToken, setVisitorChatToken] = useState<string | undefined>(undefined);
  const [startName, setStartName] = useState(currentUser?.fullName || '');
  const [startEmail, setStartEmail] = useState(currentUser?.email || '');
  const [startSubject, setStartSubject] = useState('');
  const [startMessage, setStartMessage] = useState('');
  const [liveInput, setLiveInput] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<LiveChatAttachment | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (currentUser) {
      setStartName((prev) => prev || currentUser.fullName);
      setStartEmail((prev) => prev || currentUser.email);
    }
  }, [currentUser]);

  // Load AI Chatbot config & restore live chat session when widget opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    api
      .getChatbotConfig()
      .then((res) => {
        if (!active) return;
        setBotSettings(res.settings);
        setOnlineAgentsCount(res.onlineAgentsCount || 0);
        setBotMessages((prev) =>
          prev.length > 0
            ? prev
            : [
                {
                  id: 'bot-welcome',
                  sender: 'assistant',
                  text: res.settings.welcomeMessage,
                  createdAt: new Date().toISOString(),
                },
              ],
        );
      })
      .catch(() => {});

    if (currentUser) {
      api
        .getMyLiveChats()
        .then((res) => {
          if (!active) return;
          setOnlineAgentsCount(res.onlineAgentsCount || 0);
          setLiveConversations(res.conversations || []);
          setActiveLiveChat((prev) => prev || res.conversations?.[0] || null);
        })
        .catch(() => {});
    } else {
      try {
        const raw = window.sessionStorage.getItem(VISITOR_CHAT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { id?: string; token?: string };
          if (parsed.id && parsed.token) {
            setVisitorChatToken(parsed.token);
            api
              .getLiveChat(parsed.id, parsed.token)
              .then((res) => {
                if (!active) return;
                setActiveLiveChat(res.conversation);
                setOnlineAgentsCount(res.onlineAgentsCount || 0);
              })
              .catch(() => {});
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    return () => {
      active = false;
    };
  }, [open, currentUser]);

  // Connect WebSocket for active live chat
  useEffect(() => {
    if (!open || !activeLiveChat) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams();
    params.set('conversationId', activeLiveChat.id);
    if (visitorChatToken) params.set('chatToken', visitorChatToken);

    let closed = false;
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/chat?${params.toString()}`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (closed) return;
      setWsConnected(true);
      ws.send(
        JSON.stringify({
          type: 'subscribe',
          conversationId: activeLiveChat.id,
          chatToken: visitorChatToken,
        }),
      );
      ws.send(
        JSON.stringify({
          type: 'mark_read',
          conversationId: activeLiveChat.id,
          chatToken: visitorChatToken,
        }),
      );
    };

    ws.onmessage = (evt) => {
      try {
        const payload = JSON.parse(String(evt.data || '{}')) as {
          type?: string;
          onlineAgentsCount?: number;
          conversation?: LiveChatConversation;
          conversationId?: string;
        };
        if (typeof payload.onlineAgentsCount === 'number') {
          setOnlineAgentsCount(payload.onlineAgentsCount);
        }
        if (payload.conversation && payload.conversation.id === activeLiveChat.id) {
          setActiveLiveChat(payload.conversation);
          if (payload.type === 'chat_message' && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'mark_read',
                conversationId: activeLiveChat.id,
                chatToken: visitorChatToken,
              }),
            );
          }
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (!closed) setWsConnected(false);
    };
    ws.onerror = () => {
      if (!closed) setWsConnected(false);
    };

    return () => {
      closed = true;
      setWsConnected(false);
      try {
        ws.close();
      } catch {
        // ignore close errors
      }
      wsRef.current = null;
    };
  }, [open, activeLiveChat?.id, visitorChatToken]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [botMessages, activeLiveChat?.messages, tab, open]);

  const sendBotQuestion = async (text: string) => {
    const clean = text.trim();
    if (!clean || botBusy) return;
    setBotInput('');
    setBotNotice(null);
    const localUserMsg: ChatbotMessageEntry = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    };
    setBotMessages((prev) => [...prev, localUserMsg]);
    setBotBusy(true);
    try {
      const res = await api.sendChatbotMessage({
        conversationId: botConversationId,
        message: clean,
        visitorName: currentUser?.fullName || startName || 'Guest',
      });
      setBotConversationId(res.conversation.id);
      setBotMessages(res.conversation.messages);
      if (res.shouldSuggestEscalation) {
        setBotNotice('Need hands-on account verification? You can escalate straight to a live agent.');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'AI Assistant is temporarily unavailable. Check the FAQ shortcuts below or connect to a Live Agent.';
      setBotNotice(msg);
      setBotMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'system',
          text: msg,
          createdAt: new Date().toISOString(),
          suggestedAction: 'escalate_live_chat',
        },
      ]);
    } finally {
      setBotBusy(false);
    }
  };

  const handleEscalateToLiveAgent = (prefillText?: string) => {
    const transcriptSummary = botMessages
      .slice(-4)
      .map((m) => `${m.sender === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
      .join('\n');
    setTab('live');
    setStartSubject((prev) => prev || 'Escalated Support Inquiry');
    setStartMessage(
      prefillText ||
        (transcriptSummary ? `Escalated from AI Assistant:\n${transcriptSummary}` : 'Hello, I need assistance from support.'),
    );
  };

  const handleUploadAttachment = async (file: File | undefined) => {
    if (!file) return;
    setUploadingFile(true);
    setLiveError(null);
    try {
      const attachment = await api.uploadLiveChatAttachment(file);
      setPendingAttachment(attachment);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Attachment upload failed.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleStartLiveChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startMessage.trim() && !pendingAttachment) return;
    setLiveBusy(true);
    setLiveError(null);
    try {
      const res = await api.startLiveChat({
        visitorName: startName.trim() || 'Guest Visitor',
        visitorEmail: startEmail.trim(),
        subject: startSubject.trim() || 'Support Conversation',
        message: startMessage.trim() || 'Attached file',
        attachment: pendingAttachment,
        escalatedFromChatbotId: botConversationId || null,
      });
      setActiveLiveChat(res.conversation);
      setVisitorChatToken(res.visitorChatToken);
      setOnlineAgentsCount(res.onlineAgentsCount || 0);
      setStartMessage('');
      setPendingAttachment(null);
      if (!currentUser && res.visitorChatToken) {
        try {
          window.sessionStorage.setItem(
            VISITOR_CHAT_STORAGE_KEY,
            JSON.stringify({ id: res.conversation.id, token: res.visitorChatToken }),
          );
        } catch {
          // ignore
        }
      } else if (currentUser) {
        setLiveConversations((prev) => [res.conversation, ...prev]);
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to start live chat.');
    } finally {
      setLiveBusy(false);
    }
  };

  const handleSendLiveMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLiveChat || (!liveInput.trim() && !pendingAttachment)) return;
    const text = liveInput.trim();
    const attachment = pendingAttachment;
    setLiveInput('');
    setPendingAttachment(null);
    setLiveError(null);

    if (!attachment && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'message',
          conversationId: activeLiveChat.id,
          text,
          chatToken: visitorChatToken,
        }),
      );
      return;
    }

    setLiveBusy(true);
    try {
      const res = await api.sendLiveChatMessage(activeLiveChat.id, { text, attachment }, visitorChatToken);
      setActiveLiveChat(res.conversation);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to deliver message.');
      setLiveInput(text);
    } finally {
      setLiveBusy(false);
    }
  };

  const unreadBadge = activeLiveChat?.unreadForVisitor || 0;

  return (
    <div className="fixed bottom-16 lg:bottom-5 right-4 z-40 flex flex-col items-end gap-2">
      {open && (
        <section
          aria-label="24/7 Support Desk"
          className="w-[min(380px,calc(100vw-2rem))] h-[520px] max-h-[75vh] bg-dark-surface-container border border-dark-outline-variant rounded-lg shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <header className="px-3.5 py-2.5 bg-dark-surface-container-low border-b border-dark-outline-variant flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-title text-title-sm text-dark-on-surface truncate">
                {siteConfig?.website?.siteName || 'CinaStar'} 24/7 Support
              </div>
              <div className="font-label text-label-sm text-dark-on-surface-variant">
                {onlineAgentsCount > 0
                  ? `${onlineAgentsCount} Live Agent${onlineAgentsCount > 1 ? 's' : ''} Online`
                  : 'AI Desk Active · Agents Standby'}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close support chat"
              onClick={() => setOpen(false)}
              className="w-7 h-7 rounded bg-dark-surface-container border border-dark-outline-variant flex items-center justify-center hover:border-dark-primary"
            >
              <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                close
              </span>
            </button>
          </header>

          {/* Tabs */}
          <div className="grid grid-cols-2 border-b border-dark-outline-variant bg-dark-surface-container-lowest">
            <button
              type="button"
              onClick={() => setTab('ai')}
              className={`py-2 font-label text-label-sm transition-colors ${
                tab === 'ai'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              AI Assistant
            </button>
            <button
              type="button"
              onClick={() => setTab('live')}
              className={`py-2 font-label text-label-sm transition-colors ${
                tab === 'live'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              Live Agent {unreadBadge > 0 ? `(${unreadBadge})` : ''}
            </button>
          </div>

          {/* TAB 1: AI ASSISTANT */}
          {tab === 'ai' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
                {botSettings && !botSettings.geminiConfigured && (
                  <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-label-sm text-dark-on-surface-variant">
                    Live AI model unavailable (server Gemini key not configured). Select an instant FAQ below or connect to a Live Agent.
                  </div>
                )}

                {botMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-md px-3 py-2 text-body-sm max-w-[90%] whitespace-pre-wrap ${
                      msg.sender === 'user'
                        ? 'self-end bg-dark-primary text-dark-on-primary'
                        : msg.sender === 'system'
                          ? 'self-start bg-dark-error-container text-dark-on-error-container'
                          : 'self-start bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface'
                    }`}
                  >
                    <div>{msg.text}</div>
                    {msg.suggestedAction === 'escalate_live_chat' && (
                      <button
                        type="button"
                        onClick={() => handleEscalateToLiveAgent()}
                        className="mt-2 px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm block"
                      >
                        Connect to Live Agent
                      </button>
                    )}
                    {msg.suggestedAction === 'open_wallet' && onOpenWallet && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onOpenWallet();
                        }}
                        className="mt-2 px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm block"
                      >
                        Open Wallet &amp; Deposits
                      </button>
                    )}
                    {msg.suggestedAction === 'open_plans' && onOpenPlans && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onOpenPlans();
                        }}
                        className="mt-2 px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm block"
                      >
                        View Premium Plans
                      </button>
                    )}
                  </div>
                ))}

                {botSettings?.faqs && botSettings.faqs.some((f) => f.enabled) && (
                  <div className="pt-1 flex flex-col gap-1">
                    <span className="font-label text-label-sm text-dark-on-surface-variant">Quick Help FAQs</span>
                    <div className="flex flex-wrap gap-1.5">
                      {botSettings.faqs
                        .filter((f) => f.enabled)
                        .slice(0, 4)
                        .map((faq) => (
                          <button
                            key={faq.id}
                            type="button"
                            onClick={() => sendBotQuestion(faq.question)}
                            className="text-left px-2 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm text-dark-on-surface"
                          >
                            {faq.question}
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {botNotice && (
                  <div className="rounded bg-accent-gold/10 border border-accent-gold/40 p-2 text-label-sm flex flex-col gap-1.5">
                    <span className="text-dark-on-surface">{botNotice}</span>
                    <button
                      type="button"
                      onClick={() => handleEscalateToLiveAgent()}
                      className="self-start px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                    >
                      Connect to Live Agent
                    </button>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendBotQuestion(botInput);
                }}
                className="p-2.5 border-t border-dark-outline-variant bg-dark-surface-container-low flex items-center gap-2"
              >
                <input
                  type="text"
                  value={botInput}
                  onChange={(e) => setBotInput(e.target.value)}
                  placeholder={botBusy ? 'Thinking...' : 'Ask about deposits, playback, plans...'}
                  disabled={botBusy}
                  className="flex-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm text-dark-on-surface focus:border-dark-primary focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={botBusy || !botInput.trim()}
                  className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
                >
                  Send
                </button>
              </form>
            </div>
          )}

          {/* TAB 2: REAL-TIME LIVE AGENT CHAT */}
          {tab === 'live' && (
            <div className="flex-1 min-h-0 flex flex-col">
              {liveError && (
                <div className="px-3 py-1.5 bg-dark-error-container text-dark-on-error-container text-label-sm">
                  {liveError}
                </div>
              )}

              {!activeLiveChat ? (
                <form onSubmit={handleStartLiveChat} className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between text-label-sm">
                    <span className="font-title text-dark-on-surface">Start Live Conversation</span>
                    {liveConversations.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveLiveChat(liveConversations[0])}
                        className="font-label text-dark-primary hover:underline"
                      >
                        Resume Previous ({liveConversations.length})
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    value={startName}
                    onChange={(e) => setStartName(e.target.value)}
                    placeholder="Your Name"
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                  <input
                    type="email"
                    value={startEmail}
                    onChange={(e) => setStartEmail(e.target.value)}
                    placeholder="Email (optional for follow-up)"
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                  <input
                    type="text"
                    required
                    value={startSubject}
                    onChange={(e) => setStartSubject(e.target.value)}
                    placeholder="Subject (e.g. Deposit Pending / 4K Playback)"
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                  <textarea
                    rows={4}
                    required={!pendingAttachment}
                    value={startMessage}
                    onChange={(e) => setStartMessage(e.target.value)}
                    placeholder="Describe your question or issue..."
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => handleUploadAttachment(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      disabled={uploadingFile}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                    >
                      {uploadingFile ? 'Uploading...' : pendingAttachment ? 'File Attached' : 'Attach JPG/PNG/PDF'}
                    </button>
                    <button
                      type="submit"
                      disabled={liveBusy}
                      className="px-4 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
                    >
                      {liveBusy ? 'Connecting...' : 'Start Live Chat'}
                    </button>
                  </div>
                  {pendingAttachment && (
                    <div className="text-label-sm text-dark-primary truncate">
                      Attachment ready: {pendingAttachment.fileName}
                    </div>
                  )}
                </form>
              ) : (
                <>
                  <div className="px-3 py-1.5 bg-dark-surface-container-lowest border-b border-dark-outline-variant flex items-center justify-between gap-2 text-label-sm">
                    <div className="min-w-0 truncate">
                      <span className="font-label text-dark-on-surface">{activeLiveChat.subject}</span>{' '}
                      <span className="text-dark-primary uppercase">· {activeLiveChat.status}</span>
                      {wsConnected && <span className="text-emerald-400"> · Live</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveLiveChat(null)}
                      className="font-label text-dark-on-surface-variant hover:text-dark-primary shrink-0"
                    >
                      New Chat
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
                    {activeLiveChat.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-md px-3 py-2 text-body-sm max-w-[88%] whitespace-pre-wrap ${
                          m.senderType === 'visitor'
                            ? 'self-end bg-dark-primary text-dark-on-primary'
                            : m.senderType === 'system'
                              ? 'self-center bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant text-label-sm'
                              : 'self-start bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface'
                        }`}
                      >
                        {m.senderType !== 'system' && (
                          <div className="font-label text-label-sm opacity-80 mb-0.5">{m.senderName}</div>
                        )}
                        {m.text && <div>{m.text}</div>}
                        {m.attachment && (
                          <div className="mt-1.5">
                            {m.attachment.mimeType.startsWith('image/') ? (
                              <a href={m.attachment.url} target="_blank" rel="noopener noreferrer">
                                <img
                                  src={m.attachment.url}
                                  alt={m.attachment.fileName}
                                  className="max-h-36 rounded border border-dark-outline-variant object-contain"
                                />
                              </a>
                            ) : (
                              <a
                                href={m.attachment.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline font-label text-label-sm"
                              >
                                {m.attachment.fileName}
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                    <div ref={messagesEndRef} />
                  </div>

                  {activeLiveChat.status === 'closed' ? (
                    <div className="p-2.5 border-t border-dark-outline-variant text-center text-label-sm text-dark-on-surface-variant">
                      Conversation closed by support. Start a new chat if you need further help.
                    </div>
                  ) : (
                    <form
                      onSubmit={handleSendLiveMessage}
                      className="p-2 border-t border-dark-outline-variant bg-dark-surface-container-low flex flex-col gap-1.5"
                    >
                      {pendingAttachment && (
                        <div className="flex items-center justify-between text-label-sm text-dark-primary px-1">
                          <span className="truncate">Attached: {pendingAttachment.fileName}</span>
                          <button
                            type="button"
                            onClick={() => setPendingAttachment(null)}
                            className="text-dark-error font-label"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,application/pdf"
                          className="hidden"
                          onChange={(e) => handleUploadAttachment(e.target.files?.[0])}
                        />
                        <button
                          type="button"
                          aria-label="Attach file"
                          disabled={uploadingFile}
                          onClick={() => fileInputRef.current?.click()}
                          className="p-1.5 rounded bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-primary"
                        >
                          <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                            attach_file
                          </span>
                        </button>
                        <input
                          type="text"
                          value={liveInput}
                          onChange={(e) => setLiveInput(e.target.value)}
                          placeholder="Write a message to support..."
                          className="flex-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm text-dark-on-surface focus:border-dark-primary focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={liveBusy || (!liveInput.trim() && !pendingAttachment)}
                          className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
                        >
                          Send
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="h-11 px-4 rounded-full bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container hover:text-dark-on-primary-container shadow-lg border border-dark-outline-variant flex items-center gap-2 font-label text-label-md"
      >
        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
          {open ? 'expand_more' : 'support_agent'}
        </span>
        <span>Support</span>
        {unreadBadge > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-dark-surface-container-lowest text-dark-primary text-label-sm tabular-nums">
            {unreadBadge}
          </span>
        )}
      </button>
    </div>
  );
};
