import type { ToolDefinition } from "@/types/tool";

/**
 * Normalize text to lowercase alphanumeric words with single spaces.
 */
export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, "");
}

function scoreToolMatch(
  tool: ToolDefinition,
  normalizedQuery: string,
  collapsedQuery: string,
  queryTokens: readonly string[]
): number {
  const normName = normalizeSearchText(tool.name);
  const collapsedName = collapseWhitespace(normName);
  const normDesc = normalizeSearchText(tool.description);
  const normCategory = normalizeSearchText(tool.category);
  const normKeywords = tool.keywords.map(normalizeSearchText);
  const collapsedKeywords = normKeywords.map(collapseWhitespace);

  const combinedNorm = `${normName} ${normCategory} ${normKeywords.join(" ")} ${normDesc}`;
  const combinedCollapsed = collapseWhitespace(combinedNorm);

  let score = 0;

  if (normName === normalizedQuery || collapsedName === collapsedQuery) {
    score += 100;
  } else if (normName.startsWith(normalizedQuery)) {
    score += 60;
  } else if (
    normName.includes(normalizedQuery) ||
    (collapsedQuery.length >= 2 && collapsedName.includes(collapsedQuery))
  ) {
    score += 40;
  }

  for (let i = 0; i < normKeywords.length; i += 1) {
    const kw = normKeywords[i];
    const collapsedKw = collapsedKeywords[i];
    if (kw === normalizedQuery || collapsedKw === collapsedQuery) {
      score += 35;
      break;
    }
    if (
      kw.includes(normalizedQuery) ||
      (collapsedQuery.length >= 2 && collapsedKw.includes(collapsedQuery))
    ) {
      score += 25;
      break;
    }
  }

  if (normCategory === normalizedQuery || normCategory.includes(normalizedQuery)) {
    score += 15;
  }

  if (normDesc.includes(normalizedQuery)) {
    score += 10;
  }

  // Multi-word / collapsed fallback: all tokens must match somewhere in the tool metadata
  if (score === 0) {
    const allTokensMatch =
      queryTokens.length > 0 &&
      queryTokens.every(
        (token) =>
          combinedNorm.includes(token) ||
          (token.length >= 2 && combinedCollapsed.includes(token))
      );

    if (
      allTokensMatch ||
      (collapsedQuery.length >= 2 && combinedCollapsed.includes(collapsedQuery))
    ) {
      score += 10 + queryTokens.length * 5;
    }
  }

  return score;
}

/**
 * Filter and rank tools client-side across name, description, keywords, and category.
 */
export function searchTools(
  allTools: readonly ToolDefinition[],
  rawQuery: string
): readonly ToolDefinition[] {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) {
    return [];
  }

  const collapsedQuery = collapseWhitespace(normalizedQuery);
  const queryTokens = normalizedQuery.split(" ").filter(Boolean);

  const scored: { tool: ToolDefinition; score: number }[] = [];

  for (const tool of allTools) {
    const score = scoreToolMatch(
      tool,
      normalizedQuery,
      collapsedQuery,
      queryTokens
    );
    if (score > 0) {
      scored.push({ tool, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.tool);
}

