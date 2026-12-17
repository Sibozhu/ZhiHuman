// Built for the website only. No persistent cache, authentication or analytics.
import { initializeApp } from "@firebase/app";
import { getFirestore, doc, onSnapshot } from "@firebase/firestore";

export function listen(projectId, path, update, failure) {
  const store = getFirestore(initializeApp({ projectId }, projectId));
  return onSnapshot(doc(store, path), { includeMetadataChanges: true }, snap => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) update(undefined);
    else update(snap.exists() ? snap.data() : null);
  }, failure);
}
