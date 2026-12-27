import { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { useShowStore, flushPendingAutoSave } from './store/showStore';
import { useAuthStore } from './store/authStore';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { colors, fontSize, fontWeight, radius } from './lib/theme';
import { useRealtimeSync } from './hooks/useRealtimeSync';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import TopBar from './components/TopBar';
import { Notice } from './components/ui/Notice';
import StageCanvas from './components/StageCanvas';
import Stage3D from './components/Stage3D';
import FormationTimeline from './components/FormationTimeline';
import PropertyPanel, { NAV_WIDTH, CONTENT_WIDTH } from './components/PropertyPanel';
import type { NavPanel } from './components/PropertyPanel';
import ShortcutsModal from './components/ShortcutsModal';
import AuthModal from './components/AuthModal';
import Dashboard from './components/Dashboard';
import { SONG_ROW_HEIGHT, TIMELINE_HEIGHT, TOPBAR_HEIGHT } from './components/timeline/constants';

function useWindowSize() {
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const handler = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);
  return size;
}

// Reads the iOS/Android "safe area" (notch, Dynamic Island, home indicator) in px.
// env() itself isn't readable from JS — index.css mirrors it into --safe-top/--safe-bottom
// custom properties on :root, which getComputedStyle can read back as resolved px values.
function useSafeAreaInsets() {
  const [insets, setInsets] = useState({ top: 0, bottom: 0 });
  useEffect(() => {
    function measure() {
      const style = getComputedStyle(document.documentElement);
      const top = parseFloat(style.getPropertyValue('--safe-top')) || 0;
      const bottom = parseFloat(style.getPropertyValue('--safe-bottom')) || 0;
      setInsets({ top, bottom });
    }
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, []);
  return insets;
}


export default function App() {
  const { show, loadShow, loadPublicShow, isPublicView, isLoading, viewMode, formations, songs, activeFormationId, pendingTransitionDuration, setSelectedAudioSegment, setLocalUser, toasts, removeToast, saveFailed, isSaving, persistAll, realtimeConnected, setAnimationState, setRawAnimProgress, endAnimation } = useShowStore();
  const { session, loading: authLoading, initialize, user, profile } = useAuthStore();
  const { width, height } = useWindowSize();
  const safeArea = useSafeAreaInsets();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [sidebarPanel, setSidebarPanel] = useState<NavPanel | null>('formation');
  const [view, setView] = useState<'loading' | 'auth' | 'dashboard' | 'show'>('loading');
  const [currentShowId, setCurrentShowId] = useState<string | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(true);

  const animFrameRef = useRef<number>(0);
  const prevActiveIdRef = useRef<string | null>(null);
  const pendingTransitionDurationRef = useRef(pendingTransitionDuration);
  pendingTransitionDurationRef.current = pendingTransitionDuration;

  useKeyboardShortcuts(() => setShowShortcuts(true));

  useEffect(() => {
    initialize();
  }, []);

  // Flush any pending debounced autosave before the tab closes/refreshes/backgrounds —
  // otherwise an edit made just before a refresh can be silently lost.
  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') flushPendingAutoSave();
    }
    function onOnline() {
      const { saveFailed, persistAll } = useShowStore.getState();
      if (saveFailed) persistAll();
    }
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', flushPendingAutoSave);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', flushPendingAutoSave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Sync auth identity into showStore so collaborator presence uses real user
  useEffect(() => {
    if (user && profile) {
      setLocalUser(user.id, profile.display_name, colors.accent);
    }
  }, [user, profile]);

  useEffect(() => {
    if (sidebarPanel !== 'audio') setSelectedAudioSegment(null);
  }, [sidebarPanel]);

  useEffect(() => {
    function onMouseDown() { setSelectedAudioSegment(null); }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [setSelectedAudioSegment]);

  // Main routing logic
  useEffect(() => {
    if (authLoading) return;

    const params = new URLSearchParams(window.location.search);
    const showId = params.get('show');
    const inviteToken = params.get('invite');

    const viewToken = params.get('view');
    if (viewToken) {
      loadPublicShow(viewToken);
      setView('show');
      // Deliberately leave currentShowId unset: useRealtimeSync(showId) below bails out
      // immediately when showId is null, so public viewers never open a realtime channel.
      // They get zero benefit from it (no live-edit UI, no presence display), and opening one
      // anyway would only add reconnect churn — including a reconnect-triggered reload whose
      // role lookup doesn't know about public/token-based viewers and would resolve their
      // currentUserRole to null instead of 'viewer'. If you ever wire this up, that path needs
      // to call loadPublicShow(viewToken), not loadShow(showId).
      return;
    }

    if (inviteToken && isSupabaseConfigured() && !session) {
      setView('auth');
      return;
    }

    if (isSupabaseConfigured() && !session) {
      setView('auth');
      return;
    }

    if (showId) {
      setCurrentShowId(showId);
      setView('show');
    } else {
      setView('dashboard');
    }
  }, [authLoading, session]);

  // Accept invite once authenticated
  useEffect(() => {
    if (!user || !isSupabaseConfigured()) return;
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get('invite');
    if (!inviteToken) return;

    supabase.rpc('accept_invite', { invite_token: inviteToken }).then(async ({ data, error }) => {
      if (!error && data && !data.error && data.show_id) {
        window.history.replaceState({}, '', `/?show=${data.show_id}`);
        setCurrentShowId(data.show_id);
        setView('show');
      } else {
        // May be a folder invite — try the folder RPC
        const { error: folderErr } = await supabase.rpc('accept_folder_invite', { invite_token: inviteToken });
        if (!folderErr) {
          window.history.replaceState({}, '', '/');
          setView('dashboard');
        }
      }
    });
  }, [user]);

  // Load show when entering show view (skip for public view — loadPublicShow handles that)
  useEffect(() => {
    if (view === 'show' && currentShowId && show?.id !== currentShowId && !isPublicView) {
      loadShow(currentShowId);
    }
  }, [view, currentShowId, isPublicView]);

  useRealtimeSync(view === 'show' ? currentShowId : null);

  useLayoutEffect(() => {
    const currentActiveId = activeFormationId;
    if (currentActiveId !== prevActiveIdRef.current && prevActiveIdRef.current !== null) {
      const prev = prevActiveIdRef.current;
      // When audio is playing, tick drives animation directly — skip wall-clock animation
      if (!useShowStore.getState().isPlaying) {
        const transDuration = pendingTransitionDurationRef.current !== null ? pendingTransitionDurationRef.current * 1000 : 200;

        setAnimationState(prev, 0);

        const startTime = performance.now();
        function animate(now: number) {
          const elapsed = now - startTime;
          const progress = Math.min(elapsed / transDuration, 1);
          setRawAnimProgress(progress);
          if (progress < 1) {
            animFrameRef.current = requestAnimationFrame(animate);
          } else {
            endAnimation();
          }
        }

        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = requestAnimationFrame(animate);
      }
    }
    prevActiveIdRef.current = currentActiveId;
    return () => { cancelAnimationFrame(animFrameRef.current); };
  }, [activeFormationId]); // useLayoutEffect: fires before paint so the initial frame is never visible

  function handleOpenShow(showId: string) {
    setCurrentShowId(showId);
    setView('show');
  }

  function handleBackToDashboard() {
    window.history.pushState({}, '', '/');
    setCurrentShowId(null);
    setView('dashboard');
  }

  // Public-view-only mobile mode — the authenticated editor stays desktop-only for now.
  // Covers both a narrow portrait phone and a short landscape phone.
  const isCompact = isPublicView && (width < 640 || height < 560);
  const TIMELINE_HANDLE_HEIGHT = 22;

  // Public-view-only: account for the iOS/Android safe area so the top bar and timeline
  // aren't rendered underneath the phone's status bar / home-indicator area.
  const safeTop = isPublicView ? safeArea.top : 0;
  const safeBottom = isPublicView ? safeArea.bottom : 0;

  const sidebarWidth = isPublicView ? 0 : NAV_WIDTH + (sidebarPanel !== null ? CONTENT_WIDTH : 0);
  const canvasWidth = width - sidebarWidth;
  const timelineHeight = TIMELINE_HEIGHT + (songs.length > 0 ? SONG_ROW_HEIGHT : 0);
  const timelineRowHeight = (isCompact
    ? (timelineOpen ? timelineHeight + TIMELINE_HANDLE_HEIGHT : TIMELINE_HANDLE_HEIGHT)
    : timelineHeight) + safeBottom;
  const canvasHeight = height - (TOPBAR_HEIGHT + safeTop) - timelineRowHeight;

  if (view === 'loading') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', background: colors.bg }}>
        <div style={{ width: 32, height: 32, borderRadius: '50%', border: `3px solid ${colors.border}`, borderTopColor: colors.accent, animation: 'spin 0.8s linear infinite' }} />
      </div>
    );
  }

  if (view === 'auth') {
    return <AuthModal />;
  }

  if (view === 'dashboard') {
    return <Dashboard onOpenShow={handleOpenShow} />;
  }

  if (isLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', background: colors.bg }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 32, height: 32, borderRadius: '50%', border: `3px solid ${colors.border}`, borderTopColor: colors.accent, animation: 'spin 0.8s linear infinite' }} />
          <span style={{ color: colors.textFaint, fontSize: fontSize.md }}>Loading show…</span>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', overflow: 'hidden', background: colors.bg }}>
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} viewerOnly={isPublicView} />}

      {/* Reconnecting banner */}
      {!realtimeConnected && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1000,
          background: colors.danger, color: 'white',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: 8, padding: '6px 16px', fontSize: fontSize.sm, fontWeight: fontWeight.medium,
        }}>
          <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'white', animation: 'pulse 1s infinite' }} />
          Reconnecting…
        </div>
      )}

      {/* Toast notifications */}
      <div style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 999, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none' }}>
        {toasts.filter(t => !t.actions).map(toast => (
          <div
            key={toast.id}
            style={{
              background: colors.bgCard, border: `1px solid ${colors.borderMed}`,
              borderRadius: radius.md, padding: '8px 14px',
              fontSize: fontSize.sm, color: colors.text,
              boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
              display: 'flex', alignItems: 'center', gap: 8,
              animation: 'slideInRight 0.2s ease',
              pointerEvents: 'auto',
            }}
          >
            <div style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: toast.type === 'error' ? colors.danger : toast.type === 'warning' ? colors.dangerLight : toast.type === 'success' ? colors.success : colors.accent }} />
            {toast.message}
            <button
              onClick={() => removeToast(toast.id)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: colors.textFaint, padding: 0, marginLeft: 4, lineHeight: 1 }}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Notices that shouldn't be missed: large, and up until dealt with */}
      <div role="alert" style={{ position: 'fixed', top: 64, left: sidebarWidth + 16, right: 16, zIndex: 1000, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, pointerEvents: 'none' }}>
        {saveFailed && (
          <Notice danger message="Some changes aren't saved yet. Keep this tab open while we keep trying.">
            <button className="btn-danger" onClick={() => persistAll()} disabled={isSaving} style={{ whiteSpace: 'nowrap', minWidth: 92, opacity: isSaving ? 0.6 : 1 }}>
              {isSaving ? 'Saving…' : 'Try again'}
            </button>
          </Notice>
        )}
        {toasts.filter(t => t.actions).map(toast => (
          <Notice key={toast.id} message={toast.message}>
            {toast.actions!.map((action, i) => (
              <button
                key={action.label}
                className={i === 0 ? 'btn-primary' : 'btn-ghost'}
                onClick={() => { action.run(); removeToast(toast.id); }}
                style={{ whiteSpace: 'nowrap', ...(i > 0 && { border: `1px solid ${colors.borderStrong}`, color: colors.text, padding: '7px 12px' }) }}
              >
                {action.label}
              </button>
            ))}
            <button className="btn-ghost" aria-label="Close" onClick={() => removeToast(toast.id)} style={{ padding: '4px 8px', fontSize: 26, lineHeight: 1 }}>
              ×
            </button>
          </Notice>
        ))}
      </div>

      <TopBar onShowShortcuts={() => setShowShortcuts(true)} onBackToDashboard={handleBackToDashboard} compact={isCompact} />

      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {!isPublicView && (
          <div style={{ width: sidebarWidth, flexShrink: 0, borderRight: `1px solid ${colors.border}`, display: 'flex' }}>
            <PropertyPanel activePanel={sidebarPanel} onPanelChange={setSidebarPanel} />
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
          <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
            {viewMode === '2d' ? (
              <StageCanvas
                width={canvasWidth}
                height={canvasHeight}
                showStageDimensions={sidebarPanel === 'stage'}
              />
            ) : (
              <Stage3D
                width={canvasWidth}
                height={canvasHeight}
              />
            )}

            {formations.length === 0 && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ color: colors.textGhost, fontSize: fontSize.md, marginBottom: 4 }}>No formations yet</div>
                  <div style={{ color: colors.borderSubtle, fontSize: fontSize.sm }}>Add a formation below to start choreographing</div>
                </div>
              </div>
            )}
          </div>

          {isCompact ? (
            <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
              {/* Bottom-sheet-style handle — lets a phone viewer reclaim stage height in
                  landscape, where the fixed top bar + timeline otherwise leave little room. */}
              <button
                onClick={() => setTimelineOpen(v => !v)}
                title={timelineOpen ? 'Hide timeline' : 'Show timeline'}
                style={{
                  minHeight: TIMELINE_HANDLE_HEIGHT, flexShrink: 0, width: '100%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: colors.bgNav, border: 'none', borderTop: `1px solid ${colors.bgCardHover}`,
                  color: colors.textFaint, cursor: 'pointer', padding: 0,
                  paddingBottom: 'env(safe-area-inset-bottom)', boxSizing: 'border-box',
                }}
              >
                {timelineOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
              {timelineOpen && (
                <div style={{ height: timelineHeight }}>
                  <FormationTimeline showAudioSegments={sidebarPanel === 'audio'} showSongs={sidebarPanel === 'songs'} />
                </div>
              )}
            </div>
          ) : (
            <div style={{ paddingBottom: isPublicView ? 'env(safe-area-inset-bottom)' : undefined }}>
              <div style={{ height: timelineHeight }}>
                <FormationTimeline showAudioSegments={sidebarPanel === 'audio'} showSongs={sidebarPanel === 'songs'} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
