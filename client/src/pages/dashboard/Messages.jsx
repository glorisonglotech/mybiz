import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  MessageCircle,
  Phone,
  Search,
  Send,
  Video,
  Users,
} from 'lucide-react';
import DashboardNotificationBell from '@/components/dashboard/DashboardNotificationBell';
import CallDialog from '@/components/CallDialog';
import { useAuth } from '@/context/AuthContext';
import { useSocket } from '@/context/SocketContext';
import { cn } from '@/lib/utils';
import api from '@/lib/api';

/* -------------------- Helpers -------------------- */

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}` });

const validDate = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const ago = (value) => {
  const d = validDate(value);
  return d ? formatDistanceToNow(d, { addSuffix: true }) : '';
};

const clock = (value) => {
  const d = validDate(value);
  return d ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
};

const initialOf = (name) => (name || '?').trim().charAt(0).toUpperCase() || '?';

function Avatar({ name, group = false, online = false, size = 'h-12 w-12' }) {
  return (
    <span className="relative inline-flex shrink-0">
      <span
        aria-hidden="true"
        className={cn(
          'flex items-center justify-center rounded-full bg-primary text-lg font-bold text-white',
          size
        )}
      >
        {group ? <Users className="h-5 w-5" /> : initialOf(name)}
      </span>
      {online && (
        <span
          aria-hidden="true"
          className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-primary"
        />
      )}
    </span>
  );
}

function StatusTick({ status }) {
  if (status === 'read') return <CheckCheck className="h-3.5 w-3.5" aria-label="Read" />;
  if (status === 'delivered') return <CheckCheck className="h-3.5 w-3.5 opacity-60" aria-label="Delivered" />;
  if (status === 'sent') return <Check className="h-3.5 w-3.5 opacity-60" aria-label="Sent" />;
  if (status === 'failed') return <span className="text-xs font-bold">Not sent</span>;
  return <Clock className="h-3.5 w-3.5 opacity-60" aria-label="Sending" />;
}

/* -------------------- Page -------------------- */

const Messages = () => {
  const { user, token } = useAuth();
  const { socket, connected } = useSocket();

  const [conversations, setConversations] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [typingUsers, setTypingUsers] = useState({});
  const [activeTab, setActiveTab] = useState('conversations');
  const [starting, setStarting] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [listError, setListError] = useState(null);
  const [callDialogOpen, setCallDialogOpen] = useState(false);
  const [callType, setCallType] = useState('video');

  const messagesEndRef = useRef(null);
  // Socket handlers are attached once, so they read the open chat from a ref
  const activeRef = useRef(null);
  const typingTimer = useRef(null);
  const isTypingRef = useRef(false);

  useEffect(() => {
    activeRef.current = activeConversation;
  }, [activeConversation]);

  /* ---- Data ---- */

  const fetchConversations = useCallback(async () => {
    try {
      const response = await api.get('/messages/conversations', { headers: authHeaders() });
      setConversations(response.data.conversations || []);
      setListError(null);
    } catch (error) {
      console.error('Error loading conversations:', error);
      setListError("Couldn't load your conversations.");
    }
  }, []);

  const fetchCustomers = useCallback(async () => {
    try {
      const response = await api.get('/messages/customers', { headers: authHeaders() });
      setCustomers(response.data.customers || []);
    } catch (error) {
      console.error('Error fetching customers:', error);
      toast.error('Failed to load customers');
    }
  }, []);

  useEffect(() => {
    fetchConversations();
    fetchCustomers();
  }, [fetchConversations, fetchCustomers]);

  const markAsRead = useCallback(async (messageId) => {
    try {
      await api.post(`/messages/${messageId}/read`, {}, { headers: authHeaders() });
    } catch (error) {
      console.error('Error marking message as read:', error);
    }
  }, []);

  // Load the open chat and join its live room
  useEffect(() => {
    if (!activeConversation) {
      setMessages([]);
      return undefined;
    }

    let cancelled = false;
    setLoadingMessages(true);
    api
      .get(`/messages/conversations/${activeConversation.id}`, { headers: authHeaders() })
      .then((response) => {
        if (!cancelled) setMessages(response.data.messages || []);
      })
      .catch((error) => {
        console.error('Error fetching messages:', error);
        if (!cancelled) {
          setMessages([]);
          toast.error('Failed to load messages');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    if (socket && connected) socket.emit('join_conversation', activeConversation.id);

    return () => {
      cancelled = true;
      if (socket) socket.emit('leave_conversation', activeConversation.id);
    };
  }, [activeConversation, socket, connected]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typingUsers]);

  /* ---- Live updates ---- */

  useEffect(() => {
    if (!socket) return undefined;

    const handlers = {
      message_received: (message) => {
        const open = activeRef.current;

        if (open && message.conversationId === open.id) {
          setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
          markAsRead(message.id);
        }

        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === message.conversationId
              ? {
                  ...conv,
                  lastMessage: message.content,
                  lastMessageTime: message.timestamp,
                  unreadCount: conv.id === open?.id ? 0 : (conv.unreadCount || 0) + 1,
                }
              : conv
          )
        );
      },
      user_typing: ({ conversationId, userId, userName }) => {
        if (activeRef.current?.id === conversationId) {
          setTypingUsers((prev) => ({ ...prev, [userId]: userName }));
        }
      },
      user_stopped_typing: ({ conversationId, userId }) => {
        if (activeRef.current?.id === conversationId) {
          setTypingUsers((prev) => {
            const next = { ...prev };
            delete next[userId];
            return next;
          });
        }
      },
      message_sent: (message) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === message.id ? { ...m, status: 'delivered' } : m))
        );
      },
      new_message_notification: (data) => {
        toast.info(`New message from ${data.from}`);
        fetchConversations();
      },
    };

    Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
    return () => {
      Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
    };
  }, [socket, markAsRead, fetchConversations]);

  /* ---- Actions ---- */

  const openConversation = (conv) => {
    setTypingUsers({});
    setActiveConversation(conv);
    setConversations((prev) =>
      prev.map((c) => (c.id === conv.id ? { ...c, unreadCount: 0 } : c))
    );
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    const content = newMessage.trim();
    if (!content || !activeConversation) return;

    const message = {
      id: Date.now(),
      conversationId: activeConversation.id,
      senderId: user._id,
      senderName: user.name,
      content,
      timestamp: new Date(),
      status: 'sending',
    };

    setMessages((prev) => [...prev, message]);
    setNewMessage('');

    try {
      if (socket && connected) {
        socket.emit('send_message', {
          conversationId: activeConversation.id,
          message: content,
          senderId: user._id,
          senderName: user.name,
        });
      } else {
        await api.post(
          '/messages/send',
          { conversationId: activeConversation.id, content },
          { headers: authHeaders() }
        );
      }

      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, status: 'sent' } : m)));
    } catch (error) {
      console.error('Error sending message:', error);
      toast.error('Failed to send message');
      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, status: 'failed' } : m)));
    }
  };

  const handleTyping = () => {
    const conv = activeRef.current;
    if (!conv || !socket) return;

    if (!isTypingRef.current) {
      isTypingRef.current = true;
      socket.emit('typing_start', { conversationId: conv.id, userId: user._id, userName: user.name });
    }

    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      isTypingRef.current = false;
      socket.emit('typing_stop', { conversationId: conv.id, userId: user._id });
    }, 3000);
  };

  useEffect(() => () => clearTimeout(typingTimer.current), []);

  const startConversation = async (customer) => {
    setStarting(true);
    try {
      if (customer.hasConversation && customer.conversationId) {
        const existing = conversations.find((c) => c.id === customer.conversationId);
        if (existing) {
          openConversation(existing);
          setActiveTab('conversations');
          return;
        }
      }

      const response = await api.post(
        '/messages/conversations',
        {
          customerId: customer.id,
          customerName: customer.name,
          customerEmail: customer.email,
          customerPhone: customer.phone,
        },
        { headers: authHeaders() }
      );

      if (response.data.success) {
        toast.success(`Started a conversation with ${customer.name}`);
        await fetchConversations();
        setActiveTab('conversations');
        openConversation({
          id: response.data.conversation.id,
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          lastMessage: '',
          lastMessageTime: new Date(),
          unreadCount: 0,
          isOnline: false,
          type: 'direct',
        });
      }
    } catch (error) {
      console.error('Error starting conversation:', error);
      toast.error('Failed to start the conversation');
    } finally {
      setStarting(false);
    }
  };

  const startCall = (type) => {
    setCallType(type);
    setCallDialogOpen(true);
  };

  /* ---- Derived ---- */

  const q = searchQuery.trim().toLowerCase();

  const filteredConversations = useMemo(
    () => conversations.filter((c) => (c.name || '').toLowerCase().includes(q)),
    [conversations, q]
  );

  const filteredCustomers = useMemo(
    () =>
      customers.filter(
        (c) =>
          (c.name || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
      ),
    [customers, q]
  );

  const unreadTotal = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations]
  );

  const typingNames = Object.values(typingUsers);

  return (
    <div className="space-y-8 pb-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            Talk to <span className="text-muted-foreground">your customers.</span>
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-3 text-lg text-muted-foreground">
            {unreadTotal > 0
              ? `${unreadTotal} unread ${unreadTotal === 1 ? 'message' : 'messages'}.`
              : "You're all caught up."}
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1 text-sm font-semibold text-foreground"
            >
              <span
                aria-hidden="true"
                className={cn('h-2.5 w-2.5 rounded-full', connected ? 'bg-primary' : 'bg-muted-foreground')}
              />
              {connected ? 'Live' : 'Offline'}
            </span>
          </p>
        </div>
        <DashboardNotificationBell />
      </div>

      <div className="grid h-[calc(100vh-14rem)] min-h-[520px] gap-4 lg:grid-cols-12">
        {/* List */}
        <section
          aria-label="Conversations"
          className={cn(
            'min-h-0 flex-col rounded-3xl border border-gray-200 bg-white lg:col-span-4 lg:flex',
            activeConversation ? 'hidden' : 'flex'
          )}
        >
          <div className="space-y-3 p-4 pb-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search chats and customers"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search"
                className="h-11 w-full rounded-full border-2 border-gray-200 bg-white pl-11 pr-4 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground focus:bg-white"
              />
            </div>

            <div role="group" aria-label="Show" className="flex rounded-full border border-gray-200 bg-white p-1">
              {[
                { id: 'conversations', label: 'Chats', count: conversations.length },
                { id: 'customers', label: 'Customers', count: customers.length },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={activeTab === t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={cn(
                    'flex-1 rounded-full px-4 py-2 text-base font-semibold transition-colors',
                    activeTab === t.id
                      ? 'bg-foreground text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {t.label}
                  <span className="ml-2 tabular-nums opacity-70">{t.count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-gray-200">
            {activeTab === 'conversations' ? (
              listError ? (
                <div role="alert" className="m-4 rounded-2xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-base font-medium text-destructive">
                  {listError}{' '}
                  <button type="button" onClick={fetchConversations} className="font-semibold underline underline-offset-4">
                    Try again
                  </button>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <p className="text-xl font-bold tracking-tight text-foreground">
                    {conversations.length === 0 ? 'No chats yet.' : 'Nothing matches.'}
                  </p>
                  <p className="mt-1 text-base text-muted-foreground">
                    {conversations.length === 0
                      ? 'Open the Customers tab to start one.'
                      : 'Try a different name.'}
                  </p>
                </div>
              ) : (
                <ul>
                  {filteredConversations.map((conv) => {
                    const selected = activeConversation?.id === conv.id;
                    return (
                      <li key={conv.id} className="border-b border-gray-200 last:border-0">
                        <button
                          type="button"
                          onClick={() => openConversation(conv)}
                          aria-current={selected ? 'true' : undefined}
                          className={cn(
                            'flex w-full items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-gray-50',
                            selected && 'bg-gray-100/80'
                          )}
                        >
                          <Avatar name={conv.name} group={conv.type === 'group'} online={conv.isOnline} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-base font-bold text-foreground">{conv.name}</span>
                              <span className="shrink-0 text-sm text-muted-foreground">
                                {ago(conv.lastMessageTime)}
                              </span>
                            </span>
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-base text-muted-foreground">
                                {conv.lastMessage || 'No messages yet'}
                              </span>
                              {conv.unreadCount > 0 && (
                                <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-sm font-bold tabular-nums text-white">
                                  {conv.unreadCount}
                                  <span className="sr-only"> unread</span>
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : filteredCustomers.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-xl font-bold tracking-tight text-foreground">No customers found.</p>
              </div>
            ) : (
              <ul>
                {filteredCustomers.map((customer) => (
                  <li
                    key={customer.id}
                    className="flex items-start gap-3 border-b border-gray-200 px-4 py-4 last:border-0"
                  >
                    <Avatar name={customer.name} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2">
                        <span className="truncate text-base font-bold text-foreground">{customer.name}</span>
                        {customer.unreadCount > 0 && (
                          <span className="rounded-full bg-primary px-2 text-sm font-bold text-white">
                            {customer.unreadCount}
                          </span>
                        )}
                      </p>
                      <p className="truncate text-base text-muted-foreground">
                        {customer.email || customer.phone || 'No contact details'}
                      </p>
                      <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                        {customer.totalOrders || 0} orders · KES{' '}
                        {(customer.totalSpent || 0).toLocaleString('en-KE')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startConversation(customer)}
                      disabled={starting}
                      className={cn(
                        'h-10 shrink-0 rounded-full px-5 text-base font-semibold transition-colors disabled:opacity-60',
                        customer.hasConversation
                          ? 'border border-gray-200 bg-white text-foreground hover:border-foreground hover:bg-gray-50'
                          : 'bg-primary text-white hover:bg-primary/90'
                      )}
                    >
                      {customer.hasConversation ? 'Open' : 'Chat'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Chat */}
        <section
          aria-label="Chat"
          className={cn(
            'min-h-0 flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white lg:col-span-8 lg:flex',
            activeConversation ? 'flex' : 'hidden'
          )}
        >
          {activeConversation ? (
            <>
              <header className="flex items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveConversation(null)}
                    aria-label="Back to the list"
                    className="flex h-10 w-10 items-center justify-center rounded-full text-foreground transition-colors hover:bg-gray-100 lg:hidden"
                  >
                    <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <Avatar
                    name={activeConversation.name}
                    group={activeConversation.type === 'group'}
                    online={activeConversation.isOnline}
                    size="h-11 w-11"
                  />
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-extrabold tracking-tight text-foreground">
                      {activeConversation.name}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {activeConversation.isOnline ? 'Active now' : 'Offline'}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => startCall('audio')}
                    aria-label="Start a voice call"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-foreground transition-colors hover:bg-gray-50"
                  >
                    <Phone className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startCall('video')}
                    aria-label="Start a video call"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-foreground transition-colors hover:bg-gray-50"
                  >
                    <Video className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto bg-white px-4 py-5 sm:px-5" aria-live="polite">
                {loadingMessages ? (
                  <p role="status" className="py-12 text-center text-base text-muted-foreground">
                    Loading messages...
                  </p>
                ) : messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <p className="text-xl font-bold tracking-tight text-foreground">
                      Say hello to {activeConversation.name}.
                    </p>
                    <p className="mt-1 text-base text-muted-foreground">Your messages will show up here.</p>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {messages.map((message) => {
                      const own = message.senderId === user._id;
                      return (
                        <li key={message.id} className={cn('flex', own ? 'justify-end' : 'justify-start')}>
                          <div
                            className={cn(
                              'max-w-[78%] rounded-3xl px-5 py-3',
                              own
                                ? 'rounded-br-md bg-primary text-white'
                                : 'rounded-bl-md border border-gray-200 bg-white text-foreground'
                            )}
                          >
                            {!own && (
                              <p className="mb-0.5 text-sm font-bold">{message.senderName}</p>
                            )}
                            <p className="whitespace-pre-wrap break-words text-base">{message.content}</p>
                            <p
                              className={cn(
                                'mt-1 flex items-center justify-end gap-1.5 text-xs',
                                own ? 'text-white/80' : 'text-muted-foreground'
                              )}
                            >
                              {clock(message.timestamp)}
                              {own && <StatusTick status={message.status} />}
                            </p>
                          </div>
                        </li>
                      );
                    })}

                    {typingNames.length > 0 && (
                      <li className="flex justify-start" aria-label={`${typingNames[0]} is typing`}>
                        <div className="rounded-3xl rounded-bl-md border border-gray-200 bg-white px-5 py-4">
                          <div className="flex gap-1.5" aria-hidden="true">
                            <span className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground" />
                            <span
                              className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground"
                              style={{ animationDelay: '0.1s' }}
                            />
                            <span
                              className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground"
                              style={{ animationDelay: '0.2s' }}
                            />
                          </div>
                        </div>
                      </li>
                    )}
                  </ul>
                )}
                <div ref={messagesEndRef} />
              </div>

              <form onSubmit={sendMessage} className="flex items-center gap-2 border-t border-gray-200 bg-white p-3 sm:p-4">
                <label htmlFor="message-input" className="sr-only">
                  Type a message
                </label>
                <input
                  id="message-input"
                  value={newMessage}
                  onChange={(e) => {
                    setNewMessage(e.target.value);
                    handleTyping();
                  }}
                  placeholder="Type a message"
                  autoComplete="off"
                  className="h-12 flex-1 rounded-full border-2 border-gray-200 bg-white px-5 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={!newMessage.trim()}
                  aria-label="Send message"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
                >
                  <Send className="h-5 w-5" aria-hidden="true" />
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center bg-white px-6 text-center">
              <MessageCircle className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
              <p className="mt-4 text-2xl font-bold tracking-tight text-foreground">Pick a chat.</p>
              <p className="mt-1 max-w-xs text-base text-muted-foreground">
                Choose a conversation on the left, or find a customer and start a new one.
              </p>
            </div>
          )}
        </section>
      </div>

      {activeConversation && (
        <CallDialog
          isOpen={callDialogOpen}
          onClose={() => setCallDialogOpen(false)}
          callType={callType}
          participant={{
            id: activeConversation.customerId || activeConversation.id,
            name: activeConversation.name,
            email: activeConversation.email,
            avatar: activeConversation.avatar,
          }}
          user={user}
          token={token}
        />
      )}
    </div>
  );
};

export default Messages;