import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, buildSupportChatWsUrl } from '../api/client';
import {
  AuthUser,
  ChatbotConversationRecord,
  ChatbotFaqItem,
  ChatbotSettings,
  LiveChatAttachment,
  LiveChatCannedReply,
  LiveChatConversation,
  LiveChatMessage,
  UserRoleSlug,
} from '../types/platform';

interface AdminSupportCenterViewProps {
  currentAdmin: AuthUser;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminSupportCenterView: React.FC<AdminSupportCenterViewProps> = ({
  currentAdmin,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<'live' | 'chatbot' | 'transcripts'>('live');
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);

  const [liveChats, setLiveChats] = useState<LiveChatConversation[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string>('');
  const [chatFilter, setChatFilter] = useState<'all' | 'waiting' | 'active' | 'closed'>('all');
  const [onlineAgents, setOnlineAgents] = useState<
    Array<{ userId: number; name: string; role: UserRoleSlug; lastSeenAt: string }>
  >([]);
  const [cannedReplies, setCannedReplies] = useState<LiveChatCannedReply[]>([]);
  const [replyText, setReplyText] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<LiveChatAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [cannedEditorOpen, setCannedEditorOpen] = useState(false);
  const [newCannedTitle, setNewCannedTitle] = useState('');
  const [newCannedShortcut, setNewCannedShortcut] = useState('/help');
  const [newCannedBody, setNewCannedBody] = useState('');

  const [chatbotSettings, setChatbotSettings] = useState<ChatbotSettings | null>(null);
  const [chatbotLogs, setChatbotLogs] = useState<ChatbotConversationRecord[]>([]);
  const [savingBot, setSavingBot] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedChatIdRef = useRef(selectedChatId);
  selectedChatIdRef.current = selectedChatId;

  const canManageChat =
    currentAdmin.role === 'super_admin' || (currentAdmin.permissions || []).includes('manage_support_chat');
  const canManageBot =
    currentAdmin.role === 'super_admin' || (currentAdmin.permissions || []).includes('manage_chatbot');

  const isAgentOnline = onlineAgents.some((a) => a.userId === currentAdmin.id);

  const loadSupportOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetSupportOverview();
      setChatbotSettings(res.chatbotSettings);
      setChatbotLogs(res.chatbotLogs);
      setLiveChats(res.liveChats);
      setCannedReplies(res.cannedReplies);
      setOnlineAgents(res.onlineAgents);
      if (!selectedChatIdRef.current && res.liveChats.length > 0) {
        setSelectedChatId(res.liveChats[0].id);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load support workspace.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadSupportOverview();
  }, [loadSupportOverview]);

  // Real-time WebSocket connection for agent desk
  useEffect(() => {
    if (!canManageChat) return;
    const base = buildSupportChatWsUrl();
    const ws = new WebSocket(`${base}${base.includes('?') ? '&' : '?'}mode=agent`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      if (selectedChatIdRef.current) {
        ws.send(JSON.stringify({ type: 'subscribe', conversationId: selectedChatIdRef.current }));
      }
    };
    ws.onclose = () => {
      setWsConnected(false);
    };
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data || '{}') as {
          type?: string;
          conversation?: LiveChatConversation;
          conversationId?: string;
          message?: LiveChatMessage;
          onlineAgents?: Array<{ userId: number; name: string; role: UserRoleSlug; lastSeenAt: string }>;
        };
        if (msg.type === 'presence' && Array.isArray(msg.onlineAgents)) {
          setOnlineAgents(msg.onlineAgents);
        } else if (msg.type === 'conversation_updated' && msg.conversation) {
          setLiveChats((prev) => {
            const exists = prev.some((c) => c.id === msg.conversation!.id);
            const next = exists
              ? prev.map((c) => (c.id === msg.conversation!.id ? msg.conversation! : c))
              : [msg.conversation!, ...prev];
            return [...next].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
          });
        } else if (msg.type === 'conversation_snapshot' && msg.conversation) {
          setLiveChats((prev) => prev.map((c) => (c.id === msg.conversation!.id ? msg.conversation! : c)));
        } else if (msg.type === 'chat_message' && msg.conversationId && msg.message) {
          setLiveChats((prev) =>
            prev.map((c) => {
              if (c.id !== msg.conversationId) return c;
              const already = c.messages.some((m) => m.id === msg.message!.id);
              if (already) return c;
              return {
                ...c,
                lastMessageAt: msg.message!.createdAt,
                messages: [...c.messages, msg.message!],
              };
            }),
          );
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [canManageChat]);

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && selectedChatId) {
      ws.send(JSON.stringify({ type: 'subscribe', conversationId: selectedChatId }));
      ws.send(JSON.stringify({ type: 'mark_read', conversationId: selectedChatId }));
    }
  }, [selectedChatId]);

  const activeChat = liveChats.find((c) => c.id === selectedChatId) || null;
  const visibleChats = liveChats.filter((c) => chatFilter === 'all' || c.status === chatFilter);

  const handleTogglePresence = async () => {
    try {
      const res = await api.adminSetAgentPresence(!isAgentOnline);
      setOnlineAgents(res.onlineAgents);
      onToast(!isAgentOnline ? 'You are now online for live support.' : 'You are now offline.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update presence.', true);
    }
  };

  const handleSendAgentReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChat) return;
    if (!replyText.trim() && !pendingAttachment) return;
    setSending(true);
    try {
      const ws = wsRef.current;
      if (!pendingAttachment && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'message', conversationId: activeChat.id, text: replyText.trim() }));
        setReplyText('');
      } else {
        const res = await api.sendLiveChatMessage(activeChat.id, {
          text: replyText.trim(),
          attachment: pendingAttachment,
        });
        setLiveChats((prev) => prev.map((c) => (c.id === res.conversation.id ? res.conversation : c)));
        setReplyText('');
        setPendingAttachment(null);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send reply.', true);
    } finally {
      setSending(false);
    }
  };

  const handleAssignOrStatus = async (payload: { assignedAgentId?: number | null; status?: LiveChatConversation['status'] }) => {
    if (!activeChat) return;
    try {
      const res = await api.adminAssignLiveChat(activeChat.id, payload);
      setLiveChats((prev) => prev.map((c) => (c.id === res.conversation.id ? res.conversation : c)));
      onToast('Conversation updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update conversation.', true);
    }
  };

  const handleAttachmentPick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const att = await api.uploadLiveChatAttachment(file);
      setPendingAttachment(att);
      onToast(`Attached ${att.fileName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Attachment upload failed.', true);
    }
  };

  const handleSaveCannedReplies = async (next: LiveChatCannedReply[]) => {
    try {
      const res = await api.adminSaveCannedReplies(next);
      setCannedReplies(res.cannedReplies);
      onToast('Canned replies updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save canned replies.', true);
    }
  };

  const handleSaveChatbot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatbotSettings) return;
    setSavingBot(true);
    try {
      const res = await api.adminSaveChatbotSettings({
        enabled: chatbotSettings.enabled,
        assistantName: chatbotSettings.assistantName,
        welcomeMessage: chatbotSettings.welcomeMessage,
        systemInstructions: chatbotSettings.systemInstructions,
        escalationThresholdTurns: chatbotSettings.escalationThresholdTurns,
        includeCatalogSuggestions: chatbotSettings.includeCatalogSuggestions,
        faqs: chatbotSettings.faqs,
      });
      setChatbotSettings(res.chatbotSettings);
      onToast('AI Chatbot configuration and FAQs saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save chatbot settings.', true);
    } finally {
      setSavingBot(false);
    }
  };

  const addFaqItem = () => {
    if (!chatbotSettings) return;
    const nextFaq: ChatbotFaqItem = {
      id: `faq-${Date.now()}`,
      question: 'New FAQ Question',
      answer: 'Clear support guidance for members.',
      keywords: ['support'],
      enabled: true,
    };
    setChatbotSettings({ ...chatbotSettings, faqs: [...chatbotSettings.faqs, nextFaq] });
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Header & Tabs */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-wrap gap-1 bg-dark-surface-container-lowest p-1 rounded border border-dark-outline-variant">
          {canManageChat && (
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`px-3.5 py-1.5 rounded font-label text-label-sm ${
                activeTab === 'live' ? 'bg-dark-primary text-dark-on-primary' : 'text-dark-on-surface-variant'
              }`}
            >
              Live Agent Desk ({liveChats.filter((c) => c.status !== 'closed').length})
            </button>
          )}
          {canManageBot && (
            <button
              type="button"
              onClick={() => setActiveTab('chatbot')}
              className={`px-3.5 py-1.5 rounded font-label text-label-sm ${
                activeTab === 'chatbot' ? 'bg-dark-primary text-dark-on-primary' : 'text-dark-on-surface-variant'
              }`}
            >
              AI Chatbot &amp; FAQs
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('transcripts')}
            className={`px-3.5 py-1.5 rounded font-label text-label-sm ${
              activeTab === 'transcripts' ? 'bg-dark-primary text-dark-on-primary' : 'text-dark-on-surface-variant'
            }`}
          >
            AI Transcripts ({chatbotLogs.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-body-sm">
          <span className="text-dark-on-surface-variant tabular-nums">
            WebSocket: {wsConnected ? 'Connected' : 'Disconnected'} · {onlineAgents.length} agent(s) online
          </span>
          {canManageChat && (
            <button
              type="button"
              onClick={handleTogglePresence}
              className={`px-3.5 py-1.5 rounded font-label text-label-sm border ${
                isAgentOnline
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-dark-surface-container-high text-dark-on-surface border-dark-outline-variant'
              }`}
            >
              {isAgentOnline ? 'Status: Online (Click to Go Offline)' : 'Status: Offline (Click to Go Online)'}
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-xl text-center text-dark-on-surface-variant">
          Loading support workspace...
        </div>
      ) : null}

      {/* LIVE AGENT DESK */}
      {!loading && activeTab === 'live' && canManageChat && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md">
          {/* Conversation Queue */}
          <div className="lg:col-span-4 bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-sm flex flex-col gap-2">
            <div className="flex flex-wrap gap-1 border-b border-dark-outline-variant pb-2">
              {(['all', 'waiting', 'active', 'closed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setChatFilter(st)}
                  className={`px-2.5 py-1 rounded font-label text-label-sm uppercase ${
                    chatFilter === st
                      ? 'bg-dark-primary text-dark-on-primary'
                      : 'bg-dark-surface-container-lowest text-dark-on-surface-variant'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-1.5 max-h-[540px] overflow-y-auto">
              {!visibleChats.length ? (
                <p className="text-body-sm text-dark-on-surface-variant p-3">No live conversations match this filter.</p>
              ) : (
                visibleChats.map((chat) => (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => setSelectedChatId(chat.id)}
                    className={`w-full text-left rounded p-2.5 border transition-colors ${
                      chat.id === selectedChatId
                        ? 'bg-dark-primary-container/30 border-dark-primary'
                        : 'bg-dark-surface-container-lowest border-dark-outline-variant hover:border-dark-primary/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-title text-title-sm truncate">{chat.visitorName}</span>
                      <span className="text-label-sm uppercase text-dark-primary shrink-0 tabular-nums">
                        {chat.status}
                        {chat.unreadForAgent > 0 ? ` · ${chat.unreadForAgent} new` : ''}
                      </span>
                    </div>
                    <div className="text-body-sm text-dark-on-surface-variant truncate">{chat.subject}</div>
                    <div className="text-label-sm text-dark-on-surface-variant/80 tabular-nums">
                      {chat.assignedAgentName ? `Assigned: ${chat.assignedAgentName}` : 'Unassigned'}
                      {chat.escalatedFromChatbotId ? ' · AI Escalated' : ''}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Active Thread */}
          <div className="lg:col-span-8 bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-3 min-h-[540px]">
            {!activeChat ? (
              <div className="flex-1 flex items-center justify-center text-dark-on-surface-variant">
                Select a conversation on the left to reply in real time.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
                  <div>
                    <h3 className="font-title text-title-md">
                      {activeChat.visitorName} · {activeChat.visitorEmail}
                    </h3>
                    <p className="text-body-sm text-dark-on-surface-variant">
                      {activeChat.subject} · Status: {activeChat.status}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAssignOrStatus({ assignedAgentId: currentAdmin.id, status: 'active' })}
                      className="px-2.5 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                    >
                      Assign to Me
                    </button>
                    {activeChat.status !== 'closed' ? (
                      <button
                        type="button"
                        onClick={() => handleAssignOrStatus({ status: 'closed' })}
                        className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                      >
                        Close Chat
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAssignOrStatus({ status: 'active' })}
                        className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                      >
                        Reopen
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCannedEditorOpen((v) => !v)}
                      className="px-2.5 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
                    >
                      Canned Replies ({cannedReplies.length})
                    </button>
                  </div>
                </div>

                {cannedEditorOpen && (
                  <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-col gap-2">
                    <div className="font-label text-label-sm text-dark-primary">Quick Insert or Add Canned Reply</div>
                    <div className="flex flex-wrap gap-1.5">
                      {cannedReplies.map((cr) => (
                        <div
                          key={cr.id}
                          className="inline-flex items-center gap-1 rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-label-sm"
                        >
                          <button
                            type="button"
                            onClick={() => setReplyText((prev) => (prev ? `${prev} ${cr.body}` : cr.body))}
                            className="hover:text-dark-primary"
                          >
                            {cr.shortcut} · {cr.title}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${cr.title}`}
                            onClick={() =>
                              void handleSaveCannedReplies(cannedReplies.filter((x) => x.id !== cr.id))
                            }
                            className="text-dark-error ml-1"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                      <input
                        type="text"
                        value={newCannedTitle}
                        onChange={(e) => setNewCannedTitle(e.target.value)}
                        placeholder="Title"
                        className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-body-sm"
                      />
                      <input
                        type="text"
                        value={newCannedShortcut}
                        onChange={(e) => setNewCannedShortcut(e.target.value)}
                        placeholder="/shortcut"
                        className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-body-sm"
                      />
                      <input
                        type="text"
                        value={newCannedBody}
                        onChange={(e) => setNewCannedBody(e.target.value)}
                        placeholder="Template message body"
                        className="sm:col-span-2 rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-body-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!newCannedTitle.trim() || !newCannedBody.trim()) return;
                        void handleSaveCannedReplies([
                          ...cannedReplies,
                          {
                            id: `canned-${Date.now()}`,
                            title: newCannedTitle.trim(),
                            shortcut: newCannedShortcut.trim() || '/reply',
                            body: newCannedBody.trim(),
                          },
                        ]);
                        setNewCannedTitle('');
                        setNewCannedBody('');
                      }}
                      className="self-end px-3 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                    >
                      Save Canned Reply
                    </button>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto flex flex-col gap-2.5 max-h-[360px] p-1">
                  {activeChat.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`max-w-[85%] rounded-md px-3 py-2 text-body-sm border ${
                        m.senderType === 'agent'
                          ? 'self-end bg-dark-primary/15 border-dark-primary/40 text-dark-on-surface'
                          : m.senderType === 'system'
                            ? 'self-center bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant text-label-sm'
                            : 'self-start bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface'
                      }`}
                    >
                      <div className="text-label-sm text-dark-on-surface-variant tabular-nums mb-0.5">
                        {m.senderName} · {m.createdAt.slice(11, 19)}
                      </div>
                      {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                      {m.attachment && (
                        <a
                          href={m.attachment.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block mt-1 text-label-sm text-dark-primary hover:underline"
                        >
                          Attachment: {m.attachment.fileName}
                        </a>
                      )}
                    </div>
                  ))}
                </div>

                {pendingAttachment && (
                  <div className="flex items-center justify-between rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-label-sm">
                    <span>Ready to send: {pendingAttachment.fileName}</span>
                    <button
                      type="button"
                      onClick={() => setPendingAttachment(null)}
                      className="text-dark-error"
                    >
                      Remove
                    </button>
                  </div>
                )}

                <form onSubmit={handleSendAgentReply} className="flex flex-wrap items-center gap-2 border-t border-dark-outline-variant pt-2">
                  <select
                    aria-label="Insert canned reply"
                    value=""
                    onChange={(e) => {
                      const found = cannedReplies.find((c) => c.id === e.target.value);
                      if (found) setReplyText((prev) => (prev ? `${prev} ${found.body}` : found.body));
                    }}
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-2 text-body-sm max-w-[160px]"
                  >
                    <option value="">Insert template...</option>
                    {cannedReplies.map((cr) => (
                      <option key={cr.id} value={cr.id}>
                        {cr.shortcut} — {cr.title}
                      </option>
                    ))}
                  </select>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      void handleAttachmentPick(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                  >
                    Attach
                  </button>
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a real-time agent reply..."
                    className="flex-1 min-w-[200px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                  />
                  <button
                    type="submit"
                    disabled={sending}
                    className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
                  >
                    {sending ? 'Sending...' : 'Send Reply'}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* AI CHATBOT & FAQS */}
      {!loading && activeTab === 'chatbot' && canManageBot && chatbotSettings && (
        <form
          onSubmit={handleSaveChatbot}
          className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
            <div>
              <h3 className="font-title text-title-md">24/7 AI Assistant &amp; Knowledge Base</h3>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Server Environment Status:{' '}
                {chatbotSettings.geminiConfigured
                  ? `Configured (${chatbotSettings.modelName})`
                  : 'GEMINI_API_KEY missing in server environment (.env) — FAQ fallback + live escalation remain active'}
              </p>
            </div>
            <button
              type="submit"
              disabled={savingBot}
              className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
            >
              {savingBot ? 'Saving...' : 'Save Chatbot Settings'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Assistant Display Name</span>
              <input
                type="text"
                value={chatbotSettings.assistantName}
                onChange={(e) => setChatbotSettings({ ...chatbotSettings, assistantName: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Escalation Prompt Turn Threshold</span>
              <input
                type="number"
                min={1}
                max={20}
                value={chatbotSettings.escalationThresholdTurns}
                onChange={(e) =>
                  setChatbotSettings({ ...chatbotSettings, escalationThresholdTurns: Number(e.target.value) })
                }
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="md:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-sm">Welcome Message</span>
              <input
                type="text"
                value={chatbotSettings.welcomeMessage}
                onChange={(e) => setChatbotSettings({ ...chatbotSettings, welcomeMessage: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="md:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-sm">System Instructions</span>
              <textarea
                rows={3}
                value={chatbotSettings.systemInstructions}
                onChange={(e) => setChatbotSettings({ ...chatbotSettings, systemInstructions: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <div className="md:col-span-2 flex flex-wrap gap-4 text-body-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={chatbotSettings.enabled}
                  onChange={(e) => setChatbotSettings({ ...chatbotSettings, enabled: e.target.checked })}
                />
                <span>Enable AI Assistant in Public Support Widget</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={chatbotSettings.includeCatalogSuggestions}
                  onChange={(e) =>
                    setChatbotSettings({ ...chatbotSettings, includeCatalogSuggestions: e.target.checked })
                  }
                />
                <span>Allow Catalog / Subscription Guidance</span>
              </label>
            </div>
          </div>

          <div className="border-t border-dark-outline-variant pt-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h4 className="font-title text-title-sm">Managed Knowledge Base FAQs ({chatbotSettings.faqs.length})</h4>
              <button
                type="button"
                onClick={addFaqItem}
                className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Add FAQ Entry
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {chatbotSettings.faqs.map((faq, idx) => (
                <div
                  key={faq.id}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={faq.question}
                      onChange={(e) =>
                        setChatbotSettings({
                          ...chatbotSettings,
                          faqs: chatbotSettings.faqs.map((item, i) =>
                            i === idx ? { ...item, question: e.target.value } : item,
                          ),
                        })
                      }
                      className="flex-1 min-w-[220px] rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm font-title"
                    />
                    <label className="flex items-center gap-1.5 text-label-sm">
                      <input
                        type="checkbox"
                        checked={faq.enabled}
                        onChange={(e) =>
                          setChatbotSettings({
                            ...chatbotSettings,
                            faqs: chatbotSettings.faqs.map((item, i) =>
                              i === idx ? { ...item, enabled: e.target.checked } : item,
                            ),
                          })
                        }
                      />
                      <span>Active</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setChatbotSettings({
                          ...chatbotSettings,
                          faqs: chatbotSettings.faqs.filter((_, i) => i !== idx),
                        })
                      }
                      className="text-dark-error font-label text-label-sm"
                    >
                      Remove
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={faq.answer}
                    onChange={(e) =>
                      setChatbotSettings({
                        ...chatbotSettings,
                        faqs: chatbotSettings.faqs.map((item, i) =>
                          i === idx ? { ...item, answer: e.target.value } : item,
                        ),
                      })
                    }
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
                  />
                  <input
                    type="text"
                    value={faq.keywords.join(', ')}
                    onChange={(e) =>
                      setChatbotSettings({
                        ...chatbotSettings,
                        faqs: chatbotSettings.faqs.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                keywords: e.target.value
                                  .split(',')
                                  .map((k) => k.trim())
                                  .filter(Boolean),
                              }
                            : item,
                        ),
                      })
                    }
                    placeholder="Comma-separated match keywords"
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1 text-label-sm"
                  />
                </div>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* AI CHATBOT TRANSCRIPTS */}
      {!loading && activeTab === 'transcripts' && (
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
          <h3 className="font-title text-title-md">Recent AI Assistant Transcripts</h3>
          {!chatbotLogs.length ? (
            <p className="text-body-sm text-dark-on-surface-variant py-4">No AI assistant conversations recorded yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {chatbotLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm text-dark-on-surface-variant tabular-nums">
                    <span className="font-title text-dark-on-surface">
                      {log.visitorName} {log.userEmail ? `(${log.userEmail})` : ''}
                    </span>
                    <span>
                      {log.messages.length} message(s)
                      {log.escalatedToLiveChatId ? ` · Escalated (${log.escalatedToLiveChatId})` : ''} ·{' '}
                      {log.updatedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 text-body-sm">
                    {log.messages.slice(-4).map((m) => (
                      <div key={m.id} className="text-dark-on-surface-variant">
                        <span className="font-label text-dark-on-surface uppercase">{m.sender}: </span>
                        <span>{m.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
