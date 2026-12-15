const EXPLICIT_SPANISH_REQUEST_RE =
  /\b(spanish|espanol|español|spain|madrid|barcelona|latin|mexic[oa]|habla(?:s|r)?\s+español|translate.*spanish|spanish\s+m(?:e|ein)|in\s+spanish)\b/i;

const SPANISH_DIACRITIC_OR_PUNCT_RE = /[¿¡ñÑáéíóúÁÉÍÓÚüÜ]/;

const SPANISH_PHRASE_PATTERNS: RegExp[] = [
  /\bhola\b/i,
  /\bgracias\b/i,
  /\bmuchas\s+gracias\b/i,
  /\bpor\s+favor\b/i,
  /\blo\s+siento\b/i,
  /\bbuenos\s+d[ií]as\b/i,
  /\bbuenas\s+(?:tardes|noches)\b/i,
  /\bc[oó]mo\s+est[aá]s\b/i,
  /\bqu[eé]\s+(?:tal|pasa)\b/i,
  /\bclaro\s+que\s+s[ií]\b/i,
  /\bhabl(?:o|as|ar)\s+español\b/i,
  /\bno\s+(?:entiendo|comprendo|puedo)\b/i,
  /\bperd[oó]n\b/i,
  /\bde\s+nada\b/i,
  /\bmuy\s+bien\b/i,
  /\bhasta\s+luego\b/i,
  /\bpuedo\s+ayudarte\b/i,
  /\ben\s+qu[eé]\s+puedo\b/i,
  /\bamigo\s+m[ií]o\b/i,
  /\bdisculpa\b/i,
  /\bentonces\b/i,
  /\bpor\s+supuesto\b/i,
  /\bvale\s+t[ií]o\b/i,
  /\best[aá]\s+bien\b/i,
];

const SPANISH_TOKEN_CLUSTER_RE =
  /\b(?:amigo|bueno|buenos|buenas|claro|gracias|hola|porque|entonces|perdón|perdon|entiendo|hablas|español|espanol|nosotros|ustedes|siempre|ahora|quiero|puedes|puedo|tengo|tienes|estoy|estás|estas|muy|bien|malo|nada|todo|siento)\b/gi;

export function userExplicitlyRequestedSpanish(userPrompt: string): boolean {
  if (!userPrompt) return false;
  return EXPLICIT_SPANISH_REQUEST_RE.test(userPrompt);
}

/**
 * Detects whether Cosmic AI's output unexpectedly drifted into Spanish (or accented
 * Romance text) when the user was conversing in Hindi, Hinglish, Marathi, or English
 * and did NOT request Spanish.
 */
export function detectUnintendedSpanishDrift(
  assistantOutput: string,
  userPrompt = '',
): boolean {
  const cleaned = assistantOutput.trim();
  if (!cleaned) return false;
  if (userExplicitlyRequestedSpanish(userPrompt)) return false;

  if (SPANISH_DIACRITIC_OR_PUNCT_RE.test(cleaned)) {
    return true;
  }

  for (const pattern of SPANISH_PHRASE_PATTERNS) {
    if (pattern.test(cleaned)) {
      return true;
    }
  }

  const tokenMatches = cleaned.match(SPANISH_TOKEN_CLUSTER_RE);
  if (tokenMatches && new Set(tokenMatches.map((m) => m.toLowerCase())).size >= 2) {
    return true;
  }

  return false;
}

export const LIVE_HINDI_LANGUAGE_LOCK_STEER =
  '[STRICT LANGUAGE LOCK CORRECTION: Stop speaking Spanish or any foreign language immediately! The user is speaking Hindi/Hinglish in Badmash Mumbaiya style. Reply strictly in natural Hindi or Hinglish right now with zero Spanish words.]';
