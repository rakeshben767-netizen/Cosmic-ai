import type {
  ConversationEntity,
  ConversationType,
  CosmicMode,
  MessageType,
} from '../types/cosmic.ts';

export function safeFirestoreDocId(raw: string, prefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `${prefix}_${Date.now()}`;
}

export interface ConversationCreateDoc {
  conversationId: string;
  userId: string;
  title: string;
  activeMode: CosmicMode;
  conversationType: ConversationType;
  messageCount: number;
  clientCreatedAt: number;
  clientUpdatedAt: number;
}

export interface ConversationUpdateDoc {
  title: string;
  activeMode: CosmicMode;
  conversationType: ConversationType;
  messageCount: number;
  clientUpdatedAt: number;
}

export interface MessageCreateDoc {
  messageId: string;
  conversationId: string;
  userId: string;
  messageText: string;
  sender: 'user' | 'cosmic';
  messageType: MessageType;
  activeMode: CosmicMode;
  timestamp: number;
  messageOrder: number;
}

export interface MessageUpdateDoc {
  messageText: string;
  timestamp: number;
}

export function buildConversationSyncPayloads(params: {
  userId: string;
  conversation: ConversationEntity;
  existingConversation?: { clientCreatedAt?: unknown; clientUpdatedAt?: unknown } | null;
  existingMessages: ReadonlyMap<string, { messageText?: unknown; timestamp?: unknown }>;
}): {
  convId: string;
  convCreate: ConversationCreateDoc | null;
  convUpdate: ConversationUpdateDoc | null;
  messageCreates: MessageCreateDoc[];
  messageUpdates: { messageId: string; data: MessageUpdateDoc }[];
} {
  const convId = safeFirestoreDocId(params.conversation.conversationId, 'conv');
  const title = (params.conversation.title.trim() || 'Cosmic Conversation').slice(0, 120);
  const activeMode: CosmicMode =
    params.conversation.activeMode === 'badmash' ? 'badmash' : 'normal';
  const conversationType: ConversationType =
    params.conversation.conversationType === 'VOICE' ||
    params.conversation.conversationType === 'MIXED'
      ? params.conversation.conversationType
      : 'TEXT';
  const messageCount = Math.min(
    5000,
    Math.max(0, Math.floor(params.conversation.messages.length)),
  );
  const rawCreated = Math.max(1, Math.floor(params.conversation.createdAt || Date.now()));
  const rawUpdated = Math.max(rawCreated, Math.floor(params.conversation.updatedAt || rawCreated));

  let convCreate: ConversationCreateDoc | null = null;
  let convUpdate: ConversationUpdateDoc | null = null;

  if (!params.existingConversation) {
    convCreate = {
      conversationId: convId,
      userId: params.userId,
      title,
      activeMode,
      conversationType,
      messageCount,
      clientCreatedAt: rawCreated,
      clientUpdatedAt: rawUpdated,
    };
  } else {
    const existingCreatedAt =
      typeof params.existingConversation.clientCreatedAt === 'number' &&
      Number.isFinite(params.existingConversation.clientCreatedAt) &&
      params.existingConversation.clientCreatedAt > 0
        ? Math.floor(params.existingConversation.clientCreatedAt)
        : rawCreated;
    const existingUpdatedAt =
      typeof params.existingConversation.clientUpdatedAt === 'number' &&
      Number.isFinite(params.existingConversation.clientUpdatedAt) &&
      params.existingConversation.clientUpdatedAt > 0
        ? Math.floor(params.existingConversation.clientUpdatedAt)
        : existingCreatedAt;

    convUpdate = {
      title,
      activeMode,
      conversationType,
      messageCount,
      clientUpdatedAt: Math.max(existingCreatedAt, existingUpdatedAt, rawUpdated),
    };
  }

  const seenMsgIds = new Set<string>();
  const messageCreates: MessageCreateDoc[] = [];
  const messageUpdates: { messageId: string; data: MessageUpdateDoc }[] = [];

  for (const msg of params.conversation.messages.slice(-40)) {
    const msgId = safeFirestoreDocId(msg.messageId, 'msg');
    if (seenMsgIds.has(msgId)) continue;
    seenMsgIds.add(msgId);

    const cleanText = msg.messageText.trim().slice(0, 8000);
    if (!cleanText) continue;

    const cleanTimestamp = Math.max(1, Math.floor(msg.timestamp || Date.now()));
    const cleanOrder = Math.min(10000, Math.max(0, Math.floor(msg.messageOrder)));
    const existingMsg = params.existingMessages.get(msgId);

    if (existingMsg) {
      if (existingMsg.messageText !== cleanText) {
        messageUpdates.push({
          messageId: msgId,
          data: {
            messageText: cleanText,
            timestamp: cleanTimestamp,
          },
        });
      }
    } else {
      messageCreates.push({
        messageId: msgId,
        conversationId: convId,
        userId: params.userId,
        messageText: cleanText,
        sender: msg.sender === 'user' ? 'user' : 'cosmic',
        messageType:
          msg.messageType === 'TEXT' || msg.messageType === 'VOICE'
            ? msg.messageType
            : 'AI_RESPONSE',
        activeMode: msg.activeMode === 'badmash' ? 'badmash' : 'normal',
        timestamp: cleanTimestamp,
        messageOrder: cleanOrder,
      });
    }
  }

  return {
    convId,
    convCreate,
    convUpdate,
    messageCreates,
    messageUpdates,
  };
}
