import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createUser,
  generatePasswordResetLink,
  getUserDeletionImpact,
  listUsers,
  removeUser,
  resendClientAccess,
  type UserPayload,
  updateUser
} from '../api/users';
import { queryKeys } from './queryKeys';

export function useUsers(group?: 'internal' | 'client', enabled = true) {
  return useQuery({
    queryKey: queryKeys.users(group),
    queryFn: () => listUsers(group),
    enabled
  });
}

export function useUserMutations() {
  const queryClient = useQueryClient();

  function invalidateUsers() {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.users('internal') }),
      queryClient.invalidateQueries({ queryKey: queryKeys.users('client') }),
      queryClient.invalidateQueries({ queryKey: queryKeys.users(undefined) })
    ]);
  }

  const createMutation = useMutation({
    mutationFn: (payload: UserPayload) => createUser(payload),
    onSuccess: invalidateUsers
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<UserPayload> }) => updateUser(id, payload),
    onSuccess: invalidateUsers
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => removeUser(id),
    onSuccess: invalidateUsers
  });

  const deletionImpactMutation = useMutation({
    mutationFn: (id: string) => getUserDeletionImpact(id)
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) => resendClientAccess(id)
  });

  const passwordResetLinkMutation = useMutation({
    mutationFn: (id: string) => generatePasswordResetLink(id)
  });

  return {
    createUser: createMutation,
    updateUser: updateMutation,
    deletionImpact: deletionImpactMutation,
    removeUser: removeMutation,
    resendClientAccess: resendMutation,
    passwordResetLink: passwordResetLinkMutation
  };
}
