import assert from 'node:assert/strict';
import test from 'node:test';
import {
  patchAuthEventManager,
  patchPopupConsumer,
  type PopupConsumerLike,
} from './firebasePopupGuard.ts';

function createSimulatedPopupConsumer(options: {
  idpTask: () => Promise<unknown>;
}) {
  let settled: { type: 'resolve' | 'reject'; value: unknown } | null = null;

  const consumer: PopupConsumerLike = {
    pendingPromise: {
      resolve: (v) => {
        settled = { type: 'resolve', value: v };
      },
      reject: (e) => {
        settled = { type: 'reject', value: e };
      },
    },
    pollId: null,
    resolve(cred: unknown) {
      if (!this.pendingPromise) {
        throw new Error('INTERNAL ASSERTION FAILED: Pending promise was never set');
      }
      this.pendingPromise.resolve(cred);
      this.pendingPromise = null;
    },
    reject(err: unknown) {
      if (!this.pendingPromise) {
        throw new Error('INTERNAL ASSERTION FAILED: Pending promise was never set');
      }
      this.pendingPromise.reject(err);
      this.pendingPromise = null;
    },
    async onAuthEvent() {
      if (!this.pendingPromise) return;
      try {
        this.resolve(await options.idpTask());
      } catch (e) {
        this.reject(e);
      }
    },
  };

  patchPopupConsumer(consumer);
  return { consumer, getSettled: () => settled };
}

test('guards resolve and reject when pendingPromise is already cleared mid-flight', async () => {
  let finishIdp!: () => void;
  const idpReady = new Promise<string>((res) => {
    finishIdp = () => res('user_cred_ok');
  });

  const { consumer, getSettled } = createSimulatedPopupConsumer({
    idpTask: () => idpReady,
  });

  const authEventPromise = consumer.onAuthEvent?.({ type: 'signInViaPopup' });
  // Simulate external cancellation while IDP request is still awaiting
  consumer.reject({ code: 'auth/cancelled-popup-request' });
  assert.deepEqual(getSettled(), {
    type: 'reject',
    value: { code: 'auth/cancelled-popup-request' },
  });

  // Completing the IDP request must not throw Pending promise assertion error
  finishIdp();
  await authEventPromise;
  assert.equal(consumer.pendingPromise, null);
});

test('ignores popup-closed-by-user poll rejection while onAuthEvent is exchanging token', async () => {
  let finishIdp!: () => void;
  const idpReady = new Promise<string>((res) => {
    finishIdp = () => res('user_cred_ok');
  });

  const { consumer, getSettled } = createSimulatedPopupConsumer({
    idpTask: () => idpReady,
  });

  const authEventPromise = consumer.onAuthEvent?.({ type: 'signInViaPopup' });
  // Simulate pollUserCancellation timer firing while _signIn is in flight
  consumer.reject({ code: 'auth/popup-closed-by-user' });
  assert.equal(getSettled(), null);

  finishIdp();
  await authEventPromise;
  assert.deepEqual(getSettled(), { type: 'resolve', value: 'user_cred_ok' });
});

test('patchAuthEventManager patches registered consumers once without throwing on duplicate events', async () => {
  let callCount = 0;
  const registered: PopupConsumerLike[] = [];
  const manager = patchAuthEventManager({
    registerConsumer(c) {
      registered.push(c);
    },
  });

  const { consumer, getSettled } = createSimulatedPopupConsumer({
    idpTask: async () => {
      callCount += 1;
      return `ok_${callCount}`;
    },
  });

  manager.registerConsumer(consumer);
  assert.equal(registered.length, 1);

  await Promise.all([
    consumer.onAuthEvent?.({ type: 'signInViaPopup' }),
    consumer.onAuthEvent?.({ type: 'signInViaPopup' }),
  ]);

  assert.equal(callCount, 1);
  assert.deepEqual(getSettled(), { type: 'resolve', value: 'ok_1' });
});
