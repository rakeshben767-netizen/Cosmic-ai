import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectUnintendedSpanishDrift,
  userExplicitlyRequestedSpanish,
} from './languageGuard.ts';

describe('languageGuard Hindi/Badmash anti-Spanish drift detection', () => {
  it('flags unintended Spanish sentences and diacritics', () => {
    assert.equal(
      detectUnintendedSpanishDrift('¡Hola amigo! ¿Cómo estás hoy? En qué puedo ayudarte?', 'kaise ho cosmic'),
      true,
    );
    assert.equal(
      detectUnintendedSpanishDrift('Lo siento, no entiendo lo que dices.', 'kya haal hai bhidu'),
      true,
    );
    assert.equal(
      detectUnintendedSpanishDrift('Claro que si, muchas gracias por preguntar', 'aaj ka weather batao'),
      true,
    );
  });

  it('allows normal Hindi, Hinglish, Marathi, English, and Mumbai Tapori slang without false positives', () => {
    assert.equal(
      detectUnintendedSpanishDrift(
        'Yo, kya bolti public? Apun idharich hai bhidu! Locha mat kar, hawa aane de. Patt se bol!',
        'kya scene hai bhai',
      ),
      false,
    );
    assert.equal(
      detectUnintendedSpanishDrift(
        'Kaay re bawa? Zaau de, traas nako deu! Dokyala taap mat de, seedha point pe aa.',
        'kaay chaltey',
      ),
      false,
    );
    assert.equal(
      detectUnintendedSpanishDrift(
        'Aaj Mumbai mein 31°C garmi hai aur hawa chal rahi hai. Tumhara kaam set ho jayega.',
        'mumbai weather kya hai',
      ),
      false,
    );
  });

  it('permits Spanish replies only when the user explicitly requests Spanish', () => {
    assert.equal(userExplicitlyRequestedSpanish('Mujhe Spanish mein hello bolna sikhao'), true);
    assert.equal(
      detectUnintendedSpanishDrift(
        '¡Hola! Gracias, así se saluda en español.',
        'Speak in Spanish and teach me greetings',
      ),
      false,
    );
  });
});
