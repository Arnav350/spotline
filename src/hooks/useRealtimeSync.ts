import { useEffect, useRef, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useShowStore, applyRemote, applyRemoteRows, applyDatabaseRow, applyDatabaseShow, noteEditedByOthers, withoutRows } from '../store/showStore';
import { noteDeleted, wasJustDeleted, withoutUnsaved } from '../lib/showSync';
import type { ListKey } from '../lib/showSync';
import type { CastKey, CastRow } from '../store/showStore';
import { colorFromUserId } from '../lib/colors';
import { compareFormations } from '../lib/formationOrder';
import type { Formation } from '../lib/types';

// New formations are sent whole; edits carry just the id and the changed fields.
type FormationUpsert = { id: string } & Partial<Formation> & {
  performerPositions?: { performerId: string; formationId: string; x: number; y: number }[];
  propPositions?: { propId: string; formationId: string; x: number; y: number }[];
};

interface PathUpdate {
  key: string;
  path: { cpDx: number; cpDy: number } | null;
}

interface PositionUpdate {
  type: 'performer' | 'prop';
  id: string;
  formationId: string;
  x: number;
  y: number;
}

interface EphemeralPayload {
  userId: string;
  activeFormationId?: string | null;
  formationUpsert?: FormationUpsert;
  formationDelete?: string;
  formationsReorder?: { id: string; order_index: number }[];
  positionUpdates?: PositionUpdate[];
  pathUpdates?: PathUpdate[];
  rowsUpsert?: { key: CastKey; rows: CastRow[] };
  rowsDelete?: { key: ListKey; ids: string[] };
  edited?: string[];
}

interface PresencePayload {
  userId: string;
  name: string;
  color: string;
}

export function useRealtimeSync(showId: string | null) {
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const knownUserIdsRef = useRef<Set<string>>(new Set());
  const wasDisconnectedRef = useRef(false);
  const hadPeersDuringDisconnectRef = useRef(false);
  // Set on reconnect; consumed by the next presence sync so the peer-check below
  // sees post-reconnect presence data, not the stale pre-disconnect snapshot.
  const pendingReconnectCatchUpRef = useRef(false);

  // Only broadcast when other collaborators are online — skip if solo.
  const broadcastEphemeral = useCallback((data: Omit<EphemeralPayload, 'userId'>) => {
    if (!channelRef.current) return;
    const state = useShowStore.getState();
    if (state.collaborators.filter(c => c.user_id !== state.localUserId).length === 0) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'ephemeral',
      payload: { userId: state.localUserId, ...data } satisfies EphemeralPayload,
    });
  }, []);

  // Expose formation broadcast globals so store actions can call them directly.
  useEffect(() => {
    const senders = {
      __spotlineBroadcastFormation: (formationId: string | null) => broadcastEphemeral({ activeFormationId: formationId }),
      __spotlineBroadcastFormationUpsert: (f: FormationUpsert) => broadcastEphemeral({ formationUpsert: f }),
      __spotlineBroadcastFormationDelete: (formationId: string) => broadcastEphemeral({ formationDelete: formationId }),
      __spotlineBroadcastFormationsReorder: (order: { id: string; order_index: number }[]) => broadcastEphemeral({ formationsReorder: order }),
      __spotlineBroadcastPositions: (updates: PositionUpdate[]) => {
        // Chunked: a big show's worth in one message would exceed Realtime's size limit.
        for (let i = 0; i < updates.length; i += 500) broadcastEphemeral({ positionUpdates: updates.slice(i, i + 500) });
      },
      __spotlineBroadcastPaths: (pathUpdates: PathUpdate[]) => broadcastEphemeral({ pathUpdates }),
      __spotlineBroadcastRows: (key: CastKey, rows: CastRow[]) => broadcastEphemeral({ rowsUpsert: { key, rows } }),
      __spotlineBroadcastRowsDelete: (key: ListKey, ids: string[]) => broadcastEphemeral({ rowsDelete: { key, ids } }),
      __spotlineBroadcastEdited: (ids: string[]) => broadcastEphemeral({ edited: ids }),
    };
    const target = (window as any);
    Object.assign(target, senders);
    return () => {
      for (const name of Object.keys(senders)) delete target[name];
    };
  }, [broadcastEphemeral]);

  // Broadcast activeFormationId only when it actually changes.
  useEffect(() => {
    let prev = useShowStore.getState().activeFormationId;
    const unsub = useShowStore.subscribe((state) => {
      if (state.activeFormationId !== prev) {
        prev = state.activeFormationId;
        broadcastEphemeral({ activeFormationId: state.activeFormationId });
      }
    });
    return unsub;
  }, [broadcastEphemeral]);

  // Re-track presence whenever our identity actually resolves/changes. The channel can
  // subscribe (and send its one-time initial track()) before auth + profile finish loading,
  // in which case that track() goes out under the placeholder identity — a throwaway
  // localUserId and the literal name 'Anonymous' — and nothing corrects it afterward. This
  // catches that: the moment setLocalUser fills in the real id/name, re-send presence so
  // collaborators (and our own self-exclusion filter, which keys off the current localUserId)
  // see the right identity instead of a permanent "Anonymous" ghost.
  useEffect(() => {
    let prevId = useShowStore.getState().localUserId;
    let prevName = useShowStore.getState().localUserName;
    const unsub = useShowStore.subscribe((state) => {
      if (state.localUserId !== prevId || state.localUserName !== prevName) {
        prevId = state.localUserId;
        prevName = state.localUserName;
        channelRef.current?.track({
          userId: state.localUserId,
          name: state.localUserName,
          color: colorFromUserId(state.localUserId),
        });
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!showId || !isSupabaseConfigured()) return;

    knownUserIdsRef.current = new Set();
    wasDisconnectedRef.current = false;
    hadPeersDuringDisconnectRef.current = false;
    pendingReconnectCatchUpRef.current = false;

    // Only process DB events when others are online — avoids echo-processing our own saves when solo
    function hasPeers(): boolean {
      const { collaborators, localUserId } = useShowStore.getState();
      return collaborators.some(c => c.user_id !== localUserId);
    }

    function onRowChange(key: ListKey, payload: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) {
      if (!hasPeers()) return;
      if (payload.eventType === 'DELETE') {
        // Our own delete coming back: an undo may have restored it since.
        if (wasJustDeleted(payload.old.id as string)) return;
        applyRemote(s => withoutRows(s, key, [payload.old.id as string]));
      } else {
        applyDatabaseRow(key, payload.new, payload.eventType === 'INSERT');
      }
    }

    const channel = supabase.channel(`show-${showId}`, {
      config: { broadcast: { self: false } },
    });

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shows', filter: `id=eq.${showId}` }, payload => {
        if (hasPeers() && payload.eventType === 'UPDATE' && payload.new) applyDatabaseShow(payload.new);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'formations', filter: `show_id=eq.${showId}` }, payload => onRowChange('formations', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'performers', filter: `show_id=eq.${showId}` }, payload => onRowChange('performers', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'props', filter: `show_id=eq.${showId}` }, payload => onRowChange('props', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'audio_segments', filter: `show_id=eq.${showId}` }, payload => onRowChange('audioSegments', payload))
      // Presence: who is currently online in this show
      .on('presence', { event: 'sync' }, () => {
        const presenceState = channel.presenceState<PresencePayload>();
        const localId = useShowStore.getState().localUserId;
        // Preserve ephemeral active_formation_id values set by broadcast
        const existingById = new Map(useShowStore.getState().collaborators.map(c => [c.user_id, c]));
        const collaborators = Object.values(presenceState)
          .flat()
          .filter(p => p.userId !== localId)
          .map(p => ({
            user_id: p.userId,
            name: p.name,
            color: p.color,
            active_formation_id: existingById.get(p.userId)?.active_formation_id ?? null,
          }));
        useShowStore.setState({ collaborators });

        // Resolve any pending post-reconnect catch-up decision now that presence has
        // actually caught up — covers a collaborator joining while we were disconnected
        // and never noticed, which a check made at the instant of reconnecting would miss.
        if (pendingReconnectCatchUpRef.current) {
          pendingReconnectCatchUpRef.current = false;
          if (hadPeersDuringDisconnectRef.current || collaborators.length > 0) {
            useShowStore.getState().loadShow(showId, { silent: true });
          }
          hadPeersDuringDisconnectRef.current = false;
        }
      })
      .on('presence', { event: 'join' }, ({ newPresences }) => {
        const localId = useShowStore.getState().localUserId;
        for (const p of newPresences as unknown as PresencePayload[]) {
          if (p.userId === localId) continue;
          if (!knownUserIdsRef.current.has(p.userId)) {
            knownUserIdsRef.current.add(p.userId);
            useShowStore.getState().addToast(`${p.name} joined the session`, 'info');
          }
        }
      })
      .on('presence', { event: 'leave' }, ({ leftPresences }) => {
        const localId = useShowStore.getState().localUserId;
        for (const p of leftPresences as unknown as PresencePayload[]) {
          if (p.userId === localId) continue;
          useShowStore.getState().addToast(`${p.name} left the session`, 'info');
          knownUserIdsRef.current.delete(p.userId);
        }
      })
      // Receive ephemeral updates from other clients via Broadcast.
      .on('broadcast', { event: 'ephemeral' }, ({ payload }: { payload: EphemeralPayload }) => {
        if (!payload?.userId) return;
        const localId = useShowStore.getState().localUserId;
        if (payload.userId === localId) return;

        // Update active formation indicator
        if (payload.activeFormationId !== undefined) {
          useShowStore.setState(s => ({
            collaborators: s.collaborators.map(c =>
              c.user_id === payload.userId
                ? { ...c, active_formation_id: payload.activeFormationId }
                : c
            ),
          }));
        }

        // Formation upsert (add or update)
        if (payload.formationUpsert) {
          const { performerPositions: pp, propPositions: prp, ...formation } = payload.formationUpsert as any;
          applyRemote(s => {
            const existing = s.formations.find(f => f.id === formation.id);
            // An edit to a formation we don't have (it was just deleted).
            if (!existing && !formation.show_id) return {};
            const newFormations = (existing
              ? s.formations.map(f => f === existing ? { ...f, ...withoutUnsaved('formations', f, formation) } : f)
              : [...s.formations, formation]).sort(compareFormations);
            let newPerformerPositions = s.performerPositions;
            let newPropPositions = s.propPositions;
            if (pp) {
              newPerformerPositions = { ...s.performerPositions };
              for (const p of pp) {
                const k = `${p.performerId}-${p.formationId}`;
                newPerformerPositions[k] = { ...newPerformerPositions[k], performer_id: p.performerId, formation_id: p.formationId, x: p.x, y: p.y };
              }
            }
            if (prp) {
              newPropPositions = { ...s.propPositions };
              for (const p of prp) {
                const k = `${p.propId}-${p.formationId}`;
                newPropPositions[k] = { ...newPropPositions[k], prop_id: p.propId, formation_id: p.formationId, x: p.x, y: p.y };
              }
            }
            return { formations: newFormations, performerPositions: newPerformerPositions, propPositions: newPropPositions };
          });
        }

        // Formation delete
        if (payload.formationDelete) {
          const id = payload.formationDelete;
          noteDeleted([id]);
          // No renumbering here: the sender follows up with the new order.
          applyRemote(s => withoutRows(s, 'formations', [id]));
        }

        // Formation reorder
        if (payload.formationsReorder) {
          const orderMap = new Map(payload.formationsReorder.map(f => [f.id, f.order_index]));
          applyRemote(s => ({
            formations: s.formations
              .map(f => orderMap.has(f.id) ? { ...f, order_index: orderMap.get(f.id)! } : f)
              .sort(compareFormations),
          }));
        }

        if (payload.rowsUpsert) applyRemoteRows(payload.rowsUpsert.key, payload.rowsUpsert.rows);

        // Rows deleted by a collaborator. Not left to the database's delete events, which
        // can't be filtered by show and so may never arrive.
        if (payload.rowsDelete) {
          const { key, ids } = payload.rowsDelete;
          noteDeleted(ids); // the database's own delete event may arrive after an undo has restored them
          applyRemote(s => withoutRows(s, key, ids));
        }

        if (payload.edited) noteEditedByOthers(payload.edited);

        // Curve changes
        if (payload.pathUpdates) {
          applyRemote(s => {
            const performerPaths = { ...s.performerPaths };
            for (const { key, path } of payload.pathUpdates!) {
              if (path) performerPaths[key] = path; else delete performerPaths[key];
            }
            return { performerPaths };
          });
        }

        // Position updates (drag end)
        if (payload.positionUpdates?.length) {
          applyRemote(s => {
            const newPerfPositions = { ...s.performerPositions };
            const newPropPositions = { ...s.propPositions };
            for (const u of payload.positionUpdates!) {
              const k = `${u.id}-${u.formationId}`;
              if (u.type === 'performer') {
                newPerfPositions[k] = { ...newPerfPositions[k], performer_id: u.id, formation_id: u.formationId, x: u.x, y: u.y };
              } else {
                newPropPositions[k] = { ...newPropPositions[k], prop_id: u.id, formation_id: u.formationId, x: u.x, y: u.y };
              }
            }
            return { performerPositions: newPerfPositions, propPositions: newPropPositions };
          });
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (wasDisconnectedRef.current) {
            wasDisconnectedRef.current = false;
            // A brief socket blip (WiFi roam, laptop wake, a throttled background tab missing a
            // heartbeat) is common and usually self-heals. Solo, nobody else could have changed
            // shared data while we were out, so skip the reload entirely — it was only ever a
            // safety net for catching up on other collaborators' edits. Don't decide here, though:
            // our `collaborators` state is whatever it was before we dropped, and a collaborator
            // could have joined during the outage without us seeing it yet. Defer to the presence
            // sync handler below, which fires right after (re-)subscribing with fresh data.
            pendingReconnectCatchUpRef.current = true;
          }
          useShowStore.getState().setRealtimeConnected(true);

          // Announce our presence to others
          const state = useShowStore.getState();
          channel.track({
            userId: state.localUserId,
            name: state.localUserName,
            color: colorFromUserId(state.localUserId),
          });

          // Broadcast our current formation so late-joiners see us immediately
          broadcastEphemeral({ activeFormationId: useShowStore.getState().activeFormationId });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          wasDisconnectedRef.current = true;
          hadPeersDuringDisconnectRef.current = hadPeersDuringDisconnectRef.current || hasPeers();
          useShowStore.getState().setRealtimeConnected(false);
        }
      });

    channelRef.current = channel;

    return () => {
      channel.untrack();
      // supabase.removeChannel (not channel.unsubscribe()) — it synchronously drops the channel
      // from the client's internal registry instead of just firing an async leave message. That
      // matters under React StrictMode's dev-only mount→cleanup→mount: without it, the second
      // mount can open a new connection to the same topic before the first one's leave has
      // actually finished, leaving a stale presence entry (tracked under whatever placeholder
      // identity was current at the time) behind — which shows up as a permanent "Anonymous" ghost.
      supabase.removeChannel(channel);
      channelRef.current = null;
      knownUserIdsRef.current = new Set();
      useShowStore.setState({ collaborators: [] });
    };
  }, [showId, broadcastEphemeral]);
}
