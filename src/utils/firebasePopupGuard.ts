export interface PopupConsumerLike {
  pendingPromise: {
    resolve: (value: unknown) => void;
    reject: (err: unknown) => void;
  } | null;
  pollId?: number | null;
  resolve: (cred: unknown) => void;
  reject: (err: unknown) => void;
  onAuthEvent?: (event: unknown) => Promise<void> | void;
  onError?: (err: unknown) => void;
}

export interface AuthEventManagerLike {
  registerConsumer: (consumer: PopupConsumerLike) => void;
}

interface InternalPopupRedirectResolverBase {
  new (): {
    _initialize(auth: unknown): Promise<AuthEventManagerLike>;
  };
}

const patchedConsumers = new WeakSet<PopupConsumerLike>();
const patchedManagers = new WeakSet<AuthEventManagerLike>();

export function patchPopupConsumer(consumer: PopupConsumerLike): void {
  if (!consumer || typeof consumer !== 'object' || patchedConsumers.has(consumer)) {
    return;
  }
  patchedConsumers.add(consumer);

  const origResolve = consumer.resolve;
  const origReject = consumer.reject;
  const origOnAuthEvent = consumer.onAuthEvent;
  const origOnError = consumer.onError;

  let authEventStarted = false;
  let authEventProcessing = false;

  const clearPollTimer = () => {
    if (typeof consumer.pollId === 'number') {
      globalThis.clearTimeout(consumer.pollId);
      consumer.pollId = null;
    }
  };

  consumer.resolve = (cred: unknown) => {
    clearPollTimer();
    if (!consumer.pendingPromise) return;
    origResolve.call(consumer, cred);
  };

  consumer.reject = (err: unknown) => {
    const code = (err as { code?: string } | null)?.code;
    // Once OAuth authEvent has started exchanging credentials with Identity Toolkit,
    // ignore late pollUserCancellation rejections triggered by the popup closing itself.
    if ((authEventStarted || authEventProcessing) && code === 'auth/popup-closed-by-user') {
      return;
    }
    clearPollTimer();
    if (!consumer.pendingPromise) return;
    origReject.call(consumer, err);
  };

  if (typeof origOnError === 'function') {
    consumer.onError = (err: unknown) => {
      if (!consumer.pendingPromise) return;
      origOnError.call(consumer, err);
    };
  }

  if (typeof origOnAuthEvent === 'function') {
    consumer.onAuthEvent = async (event: unknown) => {
      if (!consumer.pendingPromise || authEventStarted) {
        return;
      }
      authEventStarted = true;
      authEventProcessing = true;
      clearPollTimer();
      try {
        await origOnAuthEvent.call(consumer, event);
      } catch (err) {
        if (consumer.pendingPromise) {
          consumer.reject(err);
        }
      } finally {
        authEventProcessing = false;
      }
    };
  }
}

export function patchAuthEventManager(manager: AuthEventManagerLike): AuthEventManagerLike {
  if (!manager || typeof manager.registerConsumer !== 'function' || patchedManagers.has(manager)) {
    return manager;
  }
  patchedManagers.add(manager);
  const origRegisterConsumer = manager.registerConsumer;
  manager.registerConsumer = (consumer: PopupConsumerLike) => {
    patchPopupConsumer(consumer);
    origRegisterConsumer.call(manager, consumer);
  };
  return manager;
}

export function createResilientPopupResolverClass(
  baseResolver: unknown,
): InternalPopupRedirectResolverBase | null {
  if (typeof baseResolver !== 'function') {
    return null;
  }
  const BaseClass = baseResolver as InternalPopupRedirectResolverBase;
  return class ResilientPopupRedirectResolver extends BaseClass {
    override async _initialize(auth: unknown): Promise<AuthEventManagerLike> {
      const manager = await super._initialize(auth);
      return patchAuthEventManager(manager);
    }
  };
}
