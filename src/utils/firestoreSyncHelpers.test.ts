import assert from 'node:assert/strict';
import test from 'node:test';
import { buildConversationSyncPayloads } from './firestoreSyncHelpers.ts';

test('creates conversation and all new messages when parent conversation does not exist', () => {
  const result = buildConversationSyncPayloads({
    userId: 'user_abc_123',
    conversation: {
      conversationId: 'conv_100',
      title: '   ',
      createdAt: 1000,
      updatedAt: 2000,
      activeMode: 'normal',
      conversationType: 'TEXT',
      messages: [
        {
          messageId: 'msg_1',
          conversationId: 'conv_100',
          messageText: 'Hello Cosmic',
          sender: 'user',
          messageType: 'TEXT',
          activeMode: 'normal',
          timestamp: 1000,
          messageOrder: 0,
        },
        {
          messageId: 'msg_2',
          conversationId: 'conv_100',
          messageText: '   ',
          sender: 'cosmic',
          messageType: 'AI_RESPONSE',
          activeMode: 'normal',
          timestamp: 1500,
          messageOrder: 1,
        },
      ],
    },
    existingConversation: null,
    existingMessages: new Map(),
  });

  assert.equal(result.convCreate?.title, 'Cosmic Conversation');
  assert.equal(result.convUpdate, null);
  assert.equal(result.messageCreates.length, 1);
  assert.equal(result.messageCreates[0].messageId, 'msg_1');
  assert.equal(result.messageUpdates.length, 0);
});

test('skips unchanged existing messages and restricts updates to messageText and timestamp', () => {
  const existingMessages = new Map<string, { messageText?: unknown; timestamp?: unknown }>([
    ['msg_1', { messageText: 'Hi', timestamp: 1000 }],
    ['msg_2', { messageText: 'Old text', timestamp: 1500 }],
  ]);

  const result = buildConversationSyncPayloads({
    userId: 'user_abc_123',
    conversation: {
      conversationId: 'conv_100',
      title: 'Updated Title',
      createdAt: 900,
      updatedAt: 1200,
      activeMode: 'badmash',
      conversationType: 'MIXED',
      messages: [
        {
          messageId: 'msg_1',
          conversationId: 'conv_100',
          messageText: 'Hi',
          sender: 'user',
          messageType: 'TEXT',
          activeMode: 'normal',
          timestamp: 1000,
          messageOrder: 0,
        },
        {
          messageId: 'msg_2',
          conversationId: 'conv_100',
          messageText: 'Edited text',
          sender: 'cosmic',
          messageType: 'AI_RESPONSE',
          activeMode: 'badmash',
          timestamp: 2500,
          messageOrder: 1,
        },
        {
          messageId: 'msg_3',
          conversationId: 'conv_100',
          messageText: 'New reply',
          sender: 'cosmic',
          messageType: 'AI_RESPONSE',
          activeMode: 'badmash',
          timestamp: 3000,
          messageOrder: 2,
        },
      ],
    },
    existingConversation: {
      clientCreatedAt: 1500,
      clientUpdatedAt: 1800,
    },
    existingMessages,
  });

  assert.equal(result.convCreate, null);
  assert.ok(result.convUpdate);
  assert.equal(result.convUpdate.clientUpdatedAt, 1800);
  assert.deepEqual(
    result.messageCreates.map((m) => m.messageId),
    ['msg_3'],
  );
  assert.deepEqual(result.messageUpdates, [
    {
      messageId: 'msg_2',
      data: {
        messageText: 'Edited text',
        timestamp: 2500,
      },
    },
  ]);
});
