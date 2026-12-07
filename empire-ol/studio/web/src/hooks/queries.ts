import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorldState } from '@empire/studio-shared';
import { api } from '@/api/client';

export function useStateQuery() {
  return useQuery({
    queryKey: ['studio', 'state'],
    queryFn: api.state,
    staleTime: Infinity,
    retry: 1,
  });
}

export function useMetaQuery() {
  return useQuery({
    queryKey: ['studio', 'meta'],
    queryFn: api.meta,
    staleTime: Infinity,
  });
}

export function useAssetsQuery(enabled = true) {
  return useQuery({
    queryKey: ['studio', 'assets'],
    queryFn: api.assets,
    staleTime: Infinity,
    enabled,
  });
}

export function useValidateMutation() {
  return useMutation({ mutationFn: (state: WorldState) => api.validate(state) });
}

export function useSaveMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (state: WorldState) => api.save(state),
    onSuccess: r => {
      if (r.saved) void qc.invalidateQueries({ queryKey: ['studio', 'state'] });
    },
  });
}

export function useRestoreMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.restore(name),
    onSuccess: r => {
      if (r.restored) void qc.invalidateQueries({ queryKey: ['studio', 'state'] });
    },
  });
}

export function useImportMutation() {
  return useMutation({ mutationFn: (state: WorldState) => api.importState(state) });
}

export function useTestMutation() {
  return useMutation({ mutationFn: () => api.runTests() });
}

export function useRestartMutation() {
  return useMutation({ mutationFn: () => api.restartGameServer() });
}

export function usePreviewR13Mutation() {
  return useMutation({ mutationFn: (map: number) => api.previewR13(map) });
}

export function usePreviewR90Mutation() {
  return useMutation({ mutationFn: (map: number) => api.previewR90(map) });
}
