import type {
  AdResolutionOutcome,
  AdTriggerType,
  CosmicMode,
  RewardedAdRuleEvent,
} from '../types/cosmic.ts';

export const INITIAL_APP_AD_DELAY_MS = 180_000;
export const INITIAL_APP_AD_DELAY_SEC = 180 as const;
export const AD_INTERVAL_MS = 240_000;
export const AD_INTERVAL_SEC = 240 as const;
export const BADMASH_AD_INTERVAL_MS = 180_000;
export const BADMASH_AD_INTERVAL_SEC = 180 as const;

export interface AdTriggerState {
  appLoadTriggered: boolean;
  elapsedActiveMs: number;
  isAdActive: boolean;
  activeTrigger: AdTriggerType | null;
  pendingPowerOn: boolean;
  lastEvent: RewardedAdRuleEvent | null;
}

export function getAdIntervalForMode(mode: CosmicMode): {
  intervalMs: number;
  intervalSec: 180 | 240;
  trigger: 'interval_3m' | 'interval_4m';
} {
  if (mode === 'badmash') {
    return {
      intervalMs: BADMASH_AD_INTERVAL_MS,
      intervalSec: BADMASH_AD_INTERVAL_SEC,
      trigger: 'interval_3m',
    };
  }
  return {
    intervalMs: AD_INTERVAL_MS,
    intervalSec: AD_INTERVAL_SEC,
    trigger: 'interval_4m',
  };
}

export function createInitialAdTriggerState(): AdTriggerState {
  return {
    appLoadTriggered: false,
    elapsedActiveMs: 0,
    isAdActive: false,
    activeTrigger: null,
    pendingPowerOn: false,
    lastEvent: null,
  };
}

export function evaluateAppLoadTrigger(
  state: AdTriggerState,
  isPremium = false,
): {
  state: AdTriggerState;
  shouldTriggerAd: boolean;
  trigger?: 'app_load';
} {
  if (isPremium) {
    return {
      state: {
        ...state,
        appLoadTriggered: true,
        isAdActive: false,
        activeTrigger: null,
      },
      shouldTriggerAd: false,
    };
  }
  // Initial app-open ad is delayed until 3 minutes (INITIAL_APP_AD_DELAY_MS) of active visible time.
  return { state, shouldTriggerAd: false };
}

export function advanceActiveTime(
  state: AdTriggerState,
  deltaMs: number,
  isVisible: boolean,
  mode: CosmicMode = 'normal',
  isPremium = false,
): {
  state: AdTriggerState;
  shouldTriggerAd: boolean;
  trigger?: 'app_load' | 'interval_4m' | 'interval_3m';
} {
  if (isPremium) {
    return {
      state:
        state.elapsedActiveMs === 0
          ? state
          : { ...state, elapsedActiveMs: 0, isAdActive: false, activeTrigger: null },
      shouldTriggerAd: false,
    };
  }

  if (!isVisible || state.isAdActive || deltaMs <= 0) {
    return { state, shouldTriggerAd: false };
  }

  const nextElapsed = state.elapsedActiveMs + deltaMs;

  if (!state.appLoadTriggered) {
    if (nextElapsed >= INITIAL_APP_AD_DELAY_MS) {
      return {
        state: {
          ...state,
          appLoadTriggered: true,
          elapsedActiveMs: INITIAL_APP_AD_DELAY_MS,
          isAdActive: true,
          activeTrigger: 'app_load',
        },
        shouldTriggerAd: true,
        trigger: 'app_load',
      };
    }
    return {
      state: {
        ...state,
        elapsedActiveMs: nextElapsed,
      },
      shouldTriggerAd: false,
    };
  }

  const { intervalMs, trigger } = getAdIntervalForMode(mode);
  if (nextElapsed >= intervalMs) {
    return {
      state: {
        ...state,
        elapsedActiveMs: intervalMs,
        isAdActive: true,
        activeTrigger: trigger,
      },
      shouldTriggerAd: true,
      trigger,
    };
  }

  return {
    state: {
      ...state,
      elapsedActiveMs: nextElapsed,
    },
    shouldTriggerAd: false,
  };
}

export function evaluatePowerOnRequest(
  state: AdTriggerState,
  isPremium = false,
): {
  state: AdTriggerState;
  action: 'grant_instant_power_on' | 'trigger_rewarded_ad' | 'ignore_already_pending';
  trigger?: 'power_on';
} {
  if (isPremium) {
    return {
      state: {
        ...state,
        isAdActive: false,
        activeTrigger: null,
        pendingPowerOn: false,
      },
      action: 'grant_instant_power_on',
    };
  }

  if (state.pendingPowerOn) {
    return {
      state,
      action: 'ignore_already_pending',
    };
  }

  return {
    state: {
      ...state,
      isAdActive: true,
      activeTrigger: 'power_on',
      pendingPowerOn: true,
    },
    action: 'trigger_rewarded_ad',
    trigger: 'power_on',
  };
}

export function shouldGrantExtraTimeForOutcome(
  trigger: AdTriggerType,
  outcome: AdResolutionOutcome,
  hasNativeBridge = true,
): boolean {
  if (trigger !== 'extra_time') return false;
  return hasNativeBridge
    ? outcome === 'completed'
    : outcome === 'completed' || outcome === 'fallback_no_fill_or_error';
}

export function resolveRewardedAdOutcome(
  state: AdTriggerState,
  trigger: AdTriggerType,
  outcome: AdResolutionOutcome,
  hasNativeBridge = true,
  mode: CosmicMode = 'normal',
): {
  state: AdTriggerState;
  event: RewardedAdRuleEvent;
} {
  // Strict rule on Android APK (hasNativeBridge=true):
  // Power On is granted ONLY when the Rewarded Ad finishes with 'completed'.
  // Never power on when ad is not loaded, fails to load, fails to show, or is skipped.
  const grantPowerOn =
    trigger === 'power_on' &&
    (hasNativeBridge
      ? outcome === 'completed'
      : outcome === 'completed' || outcome === 'fallback_no_fill_or_error');

  const { intervalSec } = getAdIntervalForMode(mode);

  const event: RewardedAdRuleEvent = {
    ad_type: 'rewarded',
    trigger,
    grant_power_on: grantPowerOn,
    grant_badmash_mode: false,
    next_interval_sec: intervalSec,
  };

  return {
    state: {
      ...state,
      elapsedActiveMs: 0,
      isAdActive: false,
      activeTrigger: null,
      pendingPowerOn: false,
      lastEvent: event,
    },
    event,
  };
}
