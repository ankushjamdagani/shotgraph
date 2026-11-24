import { useEffect, useState } from 'react';
import { apiJson } from '../../../services/api';
export function usePromptReferences(projectId: string, nodeId: string, revision?: number) {
  const [info, setInfo] = useState<{ references: string[]; direction: Record<string, string> }>({ references: [], direction: {} });
  useEffect(() => {
    let current = true;
    setInfo({ references: [], direction: {} });
    void apiJson<typeof info>(`/api/projects/${projectId}/nodes/${nodeId}/prompt-references`, { errorToast: false })
      .then(value => { if (current) setInfo(value); }).catch(() => {});
    return () => { current = false; };
  }, [projectId, nodeId, revision]);
  return info;
}
