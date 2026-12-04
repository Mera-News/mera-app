// Detail-screen hrefs for a row's zoom Link (Apple's zoom on iOS 18+), which needs its route before the tap.
// RN-free and database-free on purpose: cards build these, and the card graph must not reach the database.

/** A row that holds only an article: the article screen, which shows Mera's reason instead when the phone
 *  holds a readable one for it (`preferReason`, resolved by `ReasonFirstArticle` under openArticle's deadline). */
export function articleHref(o: {
  articleId: string;
  stableClusterId?: string | null;
  trackedStoryId?: string | null;
  from?: string | null;
}) {
  return {
    pathname: '/logged-in/article-detail' as const,
    params: {
      articleId: o.articleId,
      preferReason: '1',
      ...(o.stableClusterId ? { stableClusterId: o.stableClusterId } : {}),
      ...(o.trackedStoryId ? { trackedStoryId: o.trackedStoryId } : {}),
      ...(o.from ? { from: o.from } : {}),
    },
  };
}

/** A row that holds a suggestion: its reasoned screen, the same route `useOpenSuggestion` pushes. */
export function suggestionHref(o: { suggestionId: string; trackedStoryId?: string | null; from?: string | null }) {
  return {
    pathname: '/logged-in/suggestion-detail' as const,
    params: {
      articleSuggestionId: o.suggestionId,
      ...(o.trackedStoryId ? { trackedStoryId: o.trackedStoryId } : {}),
      ...(o.from ? { from: o.from } : {}),
    },
  };
}
