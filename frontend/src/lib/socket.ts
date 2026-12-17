import { io } from 'socket.io-client';
import { BACKEND_URL } from './api';
import { supabase } from './supabaseClient';

export const socket = io(BACKEND_URL, {
  autoConnect: false,
  withCredentials: true,
  // The server only accepts signed-in users. Asked again on every reconnect,
  // so an expired token is replaced by the current one.
  auth: async (send) => {
    const { data } = await supabase.auth.getSession();
    send({ token: data.session?.access_token });
  },
});
