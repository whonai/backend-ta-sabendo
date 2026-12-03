import { CollectionCycleSummary, emptyCollectionSummary } from './collectionCycleTypes';

export function mergeCollectionSummaries(
  into: CollectionCycleSummary,
  part: CollectionCycleSummary
): void {
  into.profilesActive = Math.max(into.profilesActive, part.profilesActive);
  into.profilesChecked = Math.max(into.profilesChecked, part.profilesChecked);
  into.profilesFailed = Math.max(into.profilesFailed, part.profilesFailed);
  into.storiesFromApi = Math.max(into.storiesFromApi, part.storiesFromApi);
  into.storiesNew += part.storiesNew;
  into.storiesProcessed += part.storiesProcessed;
  into.pendingEventsCreated += part.pendingEventsCreated;
  into.storiesIgnoredNotEvent += part.storiesIgnoredNotEvent;
  into.storiesIgnoredLowConfidence += part.storiesIgnoredLowConfidence;
  into.storiesSkippedDuplicate += part.storiesSkippedDuplicate;
  into.storyProcessingErrors += part.storyProcessingErrors;
  if (part.targetUsername) into.targetUsername = part.targetUsername;
  if (part.lastProfileError) into.lastProfileError = part.lastProfileError;
}

export function emptyMutableSummary(): CollectionCycleSummary {
  return { ...emptyCollectionSummary() };
}