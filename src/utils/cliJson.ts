export function parseCliJsonOutput(output: string): unknown {
  const trimmed = output.trim();
  if (trimmed.length === 0) {
    throw new Error('No CLI JSON output found.');
  }

  const direct = tryParseJson(trimmed);
  if (direct !== undefined) {
    return direct;
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const lineParsed = tryParseJson(lines[index]);
    if (lineParsed !== undefined) {
      return lineParsed;
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  const startCandidates = [firstBrace, firstBracket].filter((value) => value >= 0);

  if (startCandidates.length > 0) {
    const start = Math.min(...startCandidates);
    const fragment = trimmed.slice(start);
    const fragmentParsed = tryParseJson(fragment);
    if (fragmentParsed !== undefined) {
      return fragmentParsed;
    }
  }

  throw new Error('Unable to parse CLI JSON output.');
}

function tryParseJson(value: string): unknown | undefined {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
