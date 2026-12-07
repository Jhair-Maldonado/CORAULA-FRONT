'use client';

import { useContext } from 'react';
import { messagingRoleOf } from '@/adapters/messagingAdapter';
import { AuthContext } from '@/contexts/AuthContext';
import type { MessagingRoleApi } from '@/types/messagingApi';

/** Rol de mensajería de la sesión (decide cuáles mensajes son «míos»); null sin sesión o con un rol que no participa. */
export function useMessagingRole(): MessagingRoleApi | null {
  return messagingRoleOf(useContext(AuthContext)?.role);
}
