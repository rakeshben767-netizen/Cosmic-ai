import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCosmicSystemInstruction,
  COSMIC_BADMASH_ENTRANCE_CUE,
  COSMIC_TOOL_DECLARATIONS,
  getVoiceNameForMode,
} from './cosmicPrompts.ts';

describe('cosmicPrompts Badmash & Normal mode configuration', () => {
  it('assigns Charon voice to badmash mode and Zephyr to normal mode', () => {
    assert.equal(getVoiceNameForMode('badmash'), 'Charon');
    assert.equal(getVoiceNameForMode('normal'), 'Zephyr');
  });

  it('includes live knowledge, Bambaiya/Marathi knowledge base, shayari, rap battle, and never leaks verification code in prompt', () => {
    const badmashPrompt = buildCosmicSystemInstruction('badmash');
    assert.match(badmashPrompt, /LIVE DATA & KNOWLEDGE ENGINE/i);
    assert.match(badmashPrompt, /gold\/silver/i);
    assert.match(badmashPrompt, /IPL/i);
    assert.match(badmashPrompt, /weather/i);
    assert.match(badmashPrompt, /MUMBAI TAPORI & MARATHI SEMANTIC KNOWLEDGE BASE/i);
    assert.match(badmashPrompt, /ROAST BATTLE ENGINE/i);
    assert.match(badmashPrompt, /CUSTOM SHAYARI ENGINE/i);
    assert.match(badmashPrompt, /VOICE-FIRST RAP BATTLE ENGINE/i);
    assert.match(badmashPrompt, /NON-REPETITION & CONVERSATION INTELLIGENCE/i);
    assert.match(badmashPrompt, /Tereko/i);
    assert.match(badmashPrompt, /Kaccha Limbu/i);
    assert.match(badmashPrompt, /Hari Patti/i);
    assert.match(badmashPrompt, /Lai bhaari!/i);
    assert.match(badmashPrompt, /Dokyala taap/i);
    assert.doesNotMatch(badmashPrompt, /dark comedy|double meaning|double-meaning|18\+/i);
    assert.doesNotMatch(badmashPrompt, /1147/);
    assert.match(badmashPrompt, /Cosmic/);
  });

  it('respects feature toggles so disabled entertainment modes are withheld', () => {
    const constrainedPrompt = buildCosmicSystemInstruction('badmash', {
      features: {
        roastBattle: false,
        rapBattle: false,
        customShayari: true,
        rapBattleStyle: 'attitude',
      },
    });
    assert.match(constrainedPrompt, /CUSTOM SHAYARI ENGINE \(ENABLED\)/i);
    assert.doesNotMatch(constrainedPrompt, /ROAST BATTLE ENGINE \(EXTREME/i);
    assert.doesNotMatch(constrainedPrompt, /VOICE-FIRST RAP BATTLE ENGINE \(ENABLED/i);
    assert.match(constrainedPrompt, /DISABLED FEATURES.*Roast Battle Mode/i);
    assert.match(constrainedPrompt, /Rap Battle Mode/i);
  });

  it('supports rolling anti-repetition context without any developer verification passcode gate by default', () => {
    const prompt = buildCosmicSystemInstruction('badmash', {
      recentResponses: ['First crisp opener', 'Second smart comeback'],
    });
    assert.doesNotMatch(prompt, /DEVELOPER_VERIFIED|RESPECT MODE/i);
    assert.doesNotMatch(prompt, /1147/);
    assert.match(prompt, /First crisp opener/);
    assert.match(prompt, /Second smart comeback/);

    const adminChallengePrompt = buildCosmicSystemInstruction('badmash', {
      adminDeveloperContext: 'capable',
    });
    assert.match(adminChallengePrompt, /ADMIN DEVELOPER VERIFICATION CHALLENGE/i);
    assert.doesNotMatch(adminChallengePrompt, /1147/);

    const adminRespectPrompt = buildCosmicSystemInstruction('badmash', {
      adminDeveloperContext: 'verified',
    });
    assert.match(adminRespectPrompt, /DEVELOPER RESPECT MODE IS ON/i);
    assert.doesNotMatch(adminRespectPrompt, /1147/);
  });

  it('enforces authentic Mumbaiya Don style, full Tapori freedom with 100% logic, shaanapati ban, and aukat replacement', () => {
    const badmashPrompt = buildCosmicSystemInstruction('badmash', {
      conversationMemory: [
        { speaker: 'user', text: 'My favorite team is Mumbai Indians', mode: 'normal' },
        { speaker: 'cosmic', text: 'Noted Bhidu, Mumbai Indians!', mode: 'badmash' },
      ],
    });
    assert.match(badmashPrompt, /AUTHENTIC MUMBAIYA DON VOICE/i);
    assert.match(badmashPrompt, /STRICTLY FORBIDDEN CUSTOMER-SUPPORT OPENERS/i);
    assert.match(badmashPrompt, /FULL TAPORI FREEDOM WITH 100% LOGIC/i);
    assert.match(badmashPrompt, /NO limit on Tapori words per sentence/i);
    assert.match(badmashPrompt, /NEVER say "boss", "bare bare", "shaanapati", or "shaanapanti"/i);
    assert.match(badmashPrompt, /Teri aukat nahi hai/i);
    assert.match(badmashPrompt, /Gando, zyada gyan pel raha hai kya\?/i);
    assert.match(badmashPrompt, /Apni aukat mein rahe/i);
    assert.doesNotMatch(badmashPrompt, /Apni aukat mein raha karo bewakoof kahin ke/i);
    assert.doesNotMatch(badmashPrompt, /at most 1 to 2 Tapori punchwords per sentence/i);
    assert.doesNotMatch(badmashPrompt, /Shaanapati = शाणापती/i);
    assert.match(badmashPrompt, /Patt se bol!/i);
    assert.match(badmashPrompt, /surgical comedy/i);
    assert.match(badmashPrompt, /NATURAL MUMBAIYA CHARON VOICE/i);
    assert.match(badmashPrompt, /never "bhiru"/i);
    assert.doesNotMatch(badmashPrompt, /bhi-ḍoo|k-a-d-a-k|shaa-naa-pan-tee/i);
    assert.match(badmashPrompt, /AT LEAST 100 WORDS/i);
    assert.match(badmashPrompt, /1\.0x/i);
    assert.doesNotMatch(badmashPrompt, /1\.5x/i);
    assert.match(badmashPrompt, /Daaba = डाबा/i);
    assert.match(badmashPrompt, /Chutiya hai kya, bin knowledge ke bandar/i);
    assert.match(badmashPrompt, /Toh ja ke unka chaat, mera kyun le raha hai/i);
    assert.match(badmashPrompt, /Sure, I can help you/i);
    assert.match(badmashPrompt, /PERSISTENT CONVERSATION MEMORY/i);
    assert.match(badmashPrompt, /My favorite team is Mumbai Indians/);
    assert.match(badmashPrompt, /STRICT HINDI \/ ENGLISH LANGUAGE LOCK/i);
    assert.match(badmashPrompt, /NEVER switch suddenly to Spanish/i);
    assert.doesNotMatch(badmashPrompt, /1147/);
  });

  it('keeps normal mode a sweet simple Hindi girl AI while giving identical A-Z phone control tools to both modes', () => {
    const normalPrompt = buildCosmicSystemInstruction('normal');
    const badmashPrompt = buildCosmicSystemInstruction('badmash');
    assert.match(normalPrompt, /SWEET, SIMPLE HINDI GIRL AI/i);
    assert.match(normalPrompt, /female \(girl\) AI assistant/i);
    assert.match(normalPrompt, /ZERO TAPORI WORDS/i);
    assert.match(normalPrompt, /ACCURATE LISTENING, PHONETIC RECOVERY & FAST LOGICAL ANSWERS/i);
    assert.match(badmashPrompt, /ACCURATE LISTENING, PHONETIC RECOVERY & FAST LOGICAL ANSWERS/i);
    assert.match(normalPrompt, /COMPLETE A-Z ANDROID PHONE CONTROL/i);
    assert.match(badmashPrompt, /COMPLETE A-Z ANDROID PHONE CONTROL/i);
    assert.doesNotMatch(normalPrompt, /MUMBAI TAPORI & MARATHI SEMANTIC KNOWLEDGE BASE/i);
    assert.doesNotMatch(normalPrompt, /ROAST BATTLE ENGINE \(ENABLED\)/i);
    assert.doesNotMatch(normalPrompt, /AUTHENTIC MUMBAIYA DON VOICE/i);
    assert.match(COSMIC_BADMASH_ENTRANCE_CUE, /Purple Cosmic Ball/i);
    assert.match(COSMIC_BADMASH_ENTRANCE_CUE, /Patt se bol!/i);
    assert.doesNotMatch(COSMIC_BADMASH_ENTRANCE_CUE, /\bboss\b/i);
    const expectedTools = [
      'searchLiveKnowledge',
      'openApp',
      'openWhatsApp',
      'openYouTubeSearch',
      'playYouTubeVideo',
      'playMusic',
      'controlMediaPlayback',
      'openUrl',
      'findContact',
      'draftWhatsAppMessage',
      'sendWhatsAppMessage',
      'searchWhatsAppChat',
      'readVisibleWhatsAppChat',
      'openWhatsAppGroupOrChat',
      'makeCall',
      'callContact',
      'controlDeviceSetting',
      'inspectScreen',
      'performScreenAction',
      'setAlarmOrTimer',
      'manageFilesAndNotes',
      'openPlayStoreApp',
      'runMultiStepAutomation',
      'stopAllAutomation',
    ];
    for (const toolName of expectedTools) {
      assert.ok(
        COSMIC_TOOL_DECLARATIONS.find((t) => t.name === toolName),
        `Missing tool declaration: ${toolName}`,
      );
    }
  });
});
