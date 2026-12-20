export function isResolutionNoteValid(note) {
  return String(note || '').trim().length >= 5;
}

export function sortIssues(items) {
  return [...items].sort((a,b) => (a.type === 'sos' ? -1 : 0) - (b.type === 'sos' ? -1 : 0) || new Date(b.createdAt) - new Date(a.createdAt));
}

export function isSosIssue(issue) {
  return issue?.type === 'sos';
}