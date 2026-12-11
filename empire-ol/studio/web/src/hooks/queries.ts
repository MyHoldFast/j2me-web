import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorldV2 } from '@empire/studio-shared';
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

export function useBrandingQuery() {
  return useQuery({
    queryKey: ['studio', 'branding'],
    queryFn: api.branding,
    staleTime: Infinity,
    retry: 0,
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
  return useMutation({ mutationFn: (state: WorldV2) => api.validate(state) });
}

export function useSaveMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (state: WorldV2) => api.save(state),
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
  return useMutation({ mutationFn: (state: WorldV2) => api.importState(state) });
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

export function useResourcesQuery() {
  return useQuery({
    queryKey: ['studio', 'resources'],
    queryFn: api.resources,
    staleTime: 30_000,
  });
}

export function useImportResourcesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, name, all }: { path: string; name?: string; all?: boolean }) => api.importResourcesPath(path, name, all),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'resources'] }); },
  });
}

export function useUploadApkMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, all }: { file: File; all?: boolean }) => api.uploadApk(file, all),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'resources'] }); },
  });
}

export function useDeleteResourcePackMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteResourcePack(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'resources'] }); },
  });
}

export function useReusePropMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ packId, file }: { packId: string; file: string }) => api.reuseResourceProp(packId, file),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['studio', 'meta'] }); },
  });
}

export function useReuseTileMutation() {
  return useMutation({
    mutationFn: ({ packId, file, tileId }: { packId: string; file: string; tileId: number }) =>
      api.reuseResourceTile(packId, file, tileId),
  });
}
