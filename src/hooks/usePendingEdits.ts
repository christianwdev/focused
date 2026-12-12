import { useEffect, useState } from 'react';
import { createPendingEdits } from '../utils/pendingEdits';

export function usePendingEdits() {
  const [edits] = useState(createPendingEdits);

  useEffect(() => edits.flush, [edits]);

  return edits;
}
