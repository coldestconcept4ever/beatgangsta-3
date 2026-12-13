/**
 * Finds the index of the last comma outside of JSON string literals.
 */
const findLastTopLevelComma = (str: string): number => {
  let inString = false;
  let escapeNext = false;
  let lastComma = -1;
  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (char === '\\') {
      escapeNext = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString && char === ',') {
      lastComma = i;
    }
  }
  return lastComma;
};

/**
 * Auto-repairs truncated or malformed JSON by balancing unclosed strings, arrays, and objects.
 */
export const repairTruncatedJSON = (jsonStr: string, depth: number = 0): string => {
  let str = jsonStr.trim();
  if (!str) return '{}';

  // 1. If JSON parses directly, return as is
  try {
    JSON.parse(str);
    return str;
  } catch (e) {}

  // Prevent unbounded recursion on severely corrupted strings
  if (depth > 8) {
    return '{}';
  }

  // 2. Remove trailing comma or incomplete tokens at the end
  str = str.replace(/,\s*$/, '');

  // 3. Track string state and stack of open structures ('{' or '[')
  const stack: string[] = [];
  let inString = false;
  let escapeNext = false;

  for (let i = 0; i < str.length; i++) {
    const char = str[i];

    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (char === '\\') {
      escapeNext = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (!inString) {
      if (char === '{' || char === '[') {
        stack.push(char);
      } else if (char === '}') {
        if (stack[stack.length - 1] === '{') stack.pop();
      } else if (char === ']') {
        if (stack[stack.length - 1] === '[') stack.pop();
      }
    }
  }

  // Track raw unclosed state before modifying
  const rawLastComma = findLastTopLevelComma(str);

  // 4. If we ended inside an open string, drop trailing dangling backslash and close quote
  if (inString) {
    if (escapeNext) {
      str = str.slice(0, -1);
    }
    str += '"';
  }

  // 5. Clean up incomplete key-value pairing or truncated numeric/boolean literals
  str = str.replace(/,\s*$/, '');
  str = str.replace(/:\s*$/, ': null');
  str = str.replace(/:\s*(-?\d+)\.\s*$/, ': $1');
  str = str.replace(/:\s*(t|tr|tru|f|fa|fal|fals|n|nu|nul|-)\s*$/i, ': null');

  // If inside an object and the last item is an orphan key without `: value` (e.g. `{ "foo": 1, "bar"`), remove `"bar"`
  if (stack[stack.length - 1] === '{') {
    str = str.replace(/,\s*"[^"\\]*(?:\\.[^"\\]*)*"\s*$/, '');
    str = str.replace(/\{\s*"[^"\\]*(?:\\.[^"\\]*)*"\s*$/, '{');
  }

  // 6. Close all remaining unclosed braces/brackets in reverse order
  let closed = str;
  const closeStack = [...stack];
  while (closeStack.length > 0) {
    const openChar = closeStack.pop();
    if (openChar === '{') closed += '}';
    else if (openChar === '[') closed += ']';
  }

  // 7. Verify if repaired JSON is valid
  try {
    JSON.parse(closed);
    return closed;
  } catch (err) {
    // Slicing strategy: step back to the last comma OUTSIDE strings in the unclosed source string
    if (rawLastComma > 10) {
      return repairTruncatedJSON(jsonStr.trim().substring(0, rawLastComma), depth + 1);
    }
    return closed;
  }
};

/**
 * Returns true when raw text appears truncated mid-JSON (unbalanced braces/brackets or open string).
 */
export const isLikelyTruncatedJSON = (rawText: string): boolean => {
  if (!rawText) return true;
  const trimmed = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = trimmed.indexOf('{');
  if (start === -1) return true;
  let depth = 0;
  let inString = false;
  let escapeNext = false;
  for (let i = start; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\') {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) return false;
      }
    }
  }
  return depth > 0 || inString;
};

/**
 * Sanitizes a JSON string by removing common LLM artifacts like markdown code blocks
 * and repairing any truncated JSON payloads automatically.
 */
export const sanitizeJSON = (jsonString: string): string => {
  if (!jsonString) return '{}';
  
  // Try to extract content inside markdown code blocks first
  const match = jsonString.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  let sanitized = '';
  
  if (match && match[1]) {
    sanitized = match[1];
  } else {
    // Check for an unclosed code block
    const unclosedMatch = jsonString.match(/```(?:json)?\s*([\s\S]*)/);
    if (unclosedMatch && unclosedMatch[1]) {
      sanitized = unclosedMatch[1];
    } else {
      sanitized = jsonString;
    }
  }
  
  // Trim whitespace
  sanitized = sanitized.trim();
  
  // Extract outermost JSON structure starting index
  const firstBrace = sanitized.indexOf('{');
  const firstBracket = sanitized.indexOf('[');

  let startIdx = -1;
  let isOpenBrace = false;

  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    startIdx = firstBrace;
    isOpenBrace = true;
  } else if (firstBracket !== -1) {
    startIdx = firstBracket;
    isOpenBrace = false;
  }

  if (startIdx !== -1) {
    let depth = 0;
    let inString = false;
    let escapeNext = false;
    
    for (let i = startIdx; i < sanitized.length; i++) {
      const char = sanitized[i];
      
      if (escapeNext) {
        escapeNext = false;
        continue;
      }
      if (char === '\\') {
        escapeNext = true;
        continue;
      }
      if (char === '"') {
        inString = !inString;
        continue;
      }
      
      if (!inString) {
        if (isOpenBrace) {
          if (char === '{') depth++;
          else if (char === '}') {
            depth--;
            if (depth === 0) return sanitized.substring(startIdx, i + 1);
          }
        } else {
          if (char === '[') depth++;
          else if (char === ']') {
            depth--;
            if (depth === 0) return sanitized.substring(startIdx, i + 1);
          }
        }
      }
    }
    
    // If it never reaches depth 0 (e.g. truncated response), repair it automatically!
    const substring = sanitized.substring(startIdx);
    return repairTruncatedJSON(substring);
  }
  
  return repairTruncatedJSON(sanitized);
};
