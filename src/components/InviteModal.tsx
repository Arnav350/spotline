import { useState, useEffect } from 'react';
import { X, Copy, Check, UserMinus, Folder } from 'lucide-react';
import { supabase, must, mustChange } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import { useShowStore } from '../store/showStore';
import { colors, fontSize, fontWeight, radius, spacing } from '../lib/theme';
import type { Invitation, ShowMember, Profile, ShowMemberRole, ShowPublicLink } from '../lib/types';
import { colorFromUserId } from '../lib/colors';
import { Spinner } from './ui/Spinner';

interface InviteModalProps {
  // Exactly one of showId or folderId must be provided
  showId?: string;
  showFolderId?: string | null;
  folderId?: string;
  folderTitle?: string;
  folderRole?: ShowMemberRole;
  onClose: () => void;
}

interface MemberWithProfile extends ShowMember {
  profile?: Profile;
}

interface FolderMember {
  id: string;
  folder_id: string;
  user_id: string;
  role: ShowMemberRole;
  profile?: Profile;
}

export default function InviteModal({ showId, showFolderId, folderId, folderTitle, folderRole, onClose }: InviteModalProps) {
  const { user } = useAuthStore();
  const { addToast } = useShowStore();
  const isFolder = !!folderId;

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busyIds, setBusyIds] = useState<string[]>([]); // members and invitations being changed

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [members, setMembers] = useState<MemberWithProfile[]>([]);
  const [folderMembers, setFolderMembers] = useState<FolderMember[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [folderDerivedUserIds, setFolderDerivedUserIds] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [publicLink, setPublicLink] = useState<ShowPublicLink | null>(null);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const myRole = isFolder ? folderRole : members.find(m => m.user_id === user?.id)?.role;
  const isOwner = myRole === 'owner';
  const canInvite = myRole === 'owner' || myRole === 'editor';

  useEffect(() => { loadData(); }, [showId, folderId]);

  const showError = (failure: string) => addToast(`${failure}. Check your connection and try again.`, 'error');

  async function withProfiles<T extends { user_id: string }>(rows: T[]): Promise<(T & { profile?: Profile })[]> {
    const profiles = rows.length ? must(await supabase.from('profiles').select('*').in('id', rows.map(m => m.user_id))) as Profile[] : [];
    return rows.map(m => ({ ...m, profile: profiles.find(p => p.id === m.user_id) }));
  }

  async function loadData() {
    setLoading(true);
    setLoadFailed(false);
    try {
      if (isFolder && folderId) {
        const [memberRes, inviteRes] = await Promise.all([
          supabase.from('folder_members').select('*').eq('folder_id', folderId),
          supabase.from('invitations').select('*').eq('folder_id', folderId).eq('status', 'pending'),
        ]);
        setFolderMembers(await withProfiles(must(memberRes) as FolderMember[]));
        setInvitations(must(inviteRes) as Invitation[]);
      } else if (showId) {
        const [memberRes, inviteRes, linkRes, folderMemberRes] = await Promise.all([
          supabase.from('show_members').select('*').eq('show_id', showId),
          supabase.from('invitations').select('*').eq('show_id', showId).eq('status', 'pending'),
          supabase.from('show_public_links').select('*').eq('show_id', showId).maybeSingle(),
          showFolderId ? supabase.from('folder_members').select('user_id').eq('folder_id', showFolderId) : null,
        ]);
        setMembers(await withProfiles(must(memberRes) as ShowMember[]));
        setInvitations(must(inviteRes) as Invitation[]);
        setPublicLink(must(linkRes));
        setFolderDerivedUserIds(new Set((folderMemberRes ? must(folderMemberRes) ?? [] : []).map(m => m.user_id)));
      }
    } catch {
      setLoadFailed(true);
    }
    setLoading(false);
  }

  // Marks a row as busy until the work is done.
  async function whileBusy(id: string, failure: string, work: () => Promise<void>) {
    setBusyIds(prev => [...prev, id]);
    try {
      await work();
    } catch {
      showError(failure);
    }
    setBusyIds(prev => prev.filter(b => b !== id));
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setInfo(null); setSending(true);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) { setSending(false); return; }

    const insertPayload: any = {
      inviter_id: user!.id,
      invitee_email: trimmedEmail,
      role,
    };
    if (isFolder) {
      insertPayload.folder_id = folderId;
      const already = folderMembers.find(m => (m.profile as any)?.email === trimmedEmail);
      if (already) { setError('This person is already a member.'); setSending(false); return; }
    } else {
      insertPayload.show_id = showId;
      const already = members.find(m => (m.profile as any)?.email === trimmedEmail);
      if (already) { setError('This person is already a member.'); setSending(false); return; }
    }

    const { data, error: err } = await supabase
      .from('invitations')
      .insert(insertPayload)
      .select()
      .single();

    if (err) {
      setError(err.message);
    } else {
      setInvitations(prev => [...prev, data as Invitation]);
      setEmail('');
      setInfo(`Invitation created. Copy the link below to share it with ${trimmedEmail}.`);
    }
    setSending(false);
  }

  const nameOf = (userId: string) =>
    [...folderMembers, ...members].find(m => m.user_id === userId)?.profile?.display_name || 'this member';

  function handleRevoke(inv: Invitation) {
    return whileBusy(inv.id, `Couldn't revoke the invitation to ${inv.invitee_email}`, async () => {
      await mustChange(supabase.from('invitations').update({ status: 'revoked' }, { count: 'exact' }).eq('id', inv.id));
      setInvitations(prev => prev.filter(i => i.id !== inv.id));
    });
  }

  async function handleRemoveMember(memberId: string, userId: string) {
    if (userId === user?.id) return;
    // Access derived from a folder can only be changed at the folder level (DB also enforces this).
    if (!isFolder && folderDerivedUserIds.has(userId)) return;
    const name = nameOf(userId);
    await whileBusy(memberId, `Couldn't remove ${name}`, async () => {
      if (!isFolder) {
        await mustChange(supabase.from('show_members').delete({ count: 'exact' }).eq('id', memberId));
        setMembers(prev => prev.filter(m => m.id !== memberId));
        return;
      }
      await mustChange(supabase.from('folder_members').delete({ count: 'exact' }).eq('id', memberId));
      // Also remove from all shows in this folder
      try {
        const showIds = (must(await supabase.from('shows').select('id').eq('folder_id', folderId)) ?? []).map(s => s.id);
        if (showIds.length > 0) must(await supabase.from('show_members').delete().eq('user_id', userId).in('show_id', showIds));
      } catch {
        addToast(`${name} was removed from the folder, but still has access to its shows. Remove them from each show's Invite window.`, 'error');
      }
      setFolderMembers(prev => prev.filter(m => m.id !== memberId));
    });
  }

  async function handleChangeRole(memberId: string, newRole: ShowMemberRole, userId: string) {
    if (!isFolder && folderDerivedUserIds.has(userId)) return;
    const oldRole = displayMembers.find(m => m.id === memberId)!.role;
    const show = (role: ShowMemberRole) => {
      if (isFolder) setFolderMembers(prev => prev.map(m => m.id === memberId ? { ...m, role } : m));
      else setMembers(prev => prev.map(m => m.id === memberId ? { ...m, role } : m));
    };
    show(newRole);
    await whileBusy(memberId, `Couldn't change the role of ${nameOf(userId)}`, async () => {
      try {
        await mustChange(supabase.from(isFolder ? 'folder_members' : 'show_members').update({ role: newRole }, { count: 'exact' }).eq('id', memberId));
      } catch (err) {
        show(oldRole);
        throw err;
      }
    });
  }

  async function handleTogglePublicLink(enabled: boolean) {
    if (!showId) return;
    setLinkLoading(true);
    const { data, error: err } = await supabase.rpc('upsert_public_link', { p_show_id: showId, p_enabled: enabled });
    if (err || !data?.[0]) showError(`Couldn't turn the public link ${enabled ? 'on' : 'off'}`);
    else setPublicLink(prev => ({ ...(prev ?? { id: '', show_id: showId, created_at: '' }), ...data[0] }));
    setLinkLoading(false);
  }

  async function copyText(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      addToast("Couldn't copy the link. Your browser may be blocking it.", 'error');
      return false;
    }
  }

  async function handleCopyPublicLink() {
    if (!publicLink?.token) return;
    if (!await copyText(`${window.location.origin}/?view=${publicLink.token}`)) return;
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  }

  function getInviteLink(token: string) {
    return `${window.location.origin}/?invite=${token}`;
  }

  async function copyLink(token: string) {
    if (!await copyText(getInviteLink(token))) return;
    setCopied(token);
    setTimeout(() => setCopied(null), 2000);
  }

  const roleColor = (r: ShowMemberRole) =>
    r === 'owner' ? colors.accent : r === 'editor' ? colors.success : colors.textSecondary;

  const displayMembers = isFolder ? folderMembers : members;

  return (
    <div
      style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.7)', zIndex: 200 }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ width: 480, maxHeight: '80vh', display: 'flex', flexDirection: 'column', background: colors.bgPanel, border: `1px solid ${colors.borderMed}`, borderRadius: radius.lg, overflow: 'hidden', boxShadow: '0 24px 64px rgba(0,0,0,0.5)' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `${spacing.lg}px ${spacing.xl}px`, borderBottom: `1px solid ${colors.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>
            {isFolder && <Folder size={15} style={{ color: colors.accent }} />}
            <span style={{ fontSize: fontSize.md, fontWeight: fontWeight.bold, color: colors.text }}>
              {isFolder ? `Share "${folderTitle || 'Folder'}"` : 'Share Show'}
            </span>
          </div>
          <button className="btn-icon" onClick={onClose}><X size={16} /></button>
        </div>

        {isFolder && (
          <div style={{ padding: `${spacing.md}px ${spacing.xl}px`, background: 'rgba(124,58,237,0.08)', borderBottom: `1px solid ${colors.border}`, fontSize: fontSize.sm, color: colors.textSecondary }}>
            Sharing this folder grants access to all current and future shows inside it.
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', padding: `${spacing.lg}px ${spacing.xl}px`, display: 'flex', flexDirection: 'column', gap: spacing.xl }}>
          {loading ? (
            <div role="status" aria-label="Loading" style={{ display: 'flex', justifyContent: 'center', padding: spacing.xl }}>
              <Spinner size={24} color={colors.accent} />
            </div>
          ) : loadFailed ? (
            <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: spacing.md, padding: spacing.xl, fontSize: fontSize.md, color: colors.textSecondary }}>
              Couldn't load who this is shared with.
              <button className="btn-primary" onClick={loadData}>Try again</button>
            </div>
          ) : (<>
          {/* Public link — show only */}
          {!isFolder && (canInvite || publicLink?.enabled) && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: publicLink?.enabled ? spacing.sm : 0 }}>
                <div>
                  <label className="panel-label" style={{ marginBottom: -4 }}>Public link</label>
                  <span style={{ fontSize: fontSize.sm, color: colors.textSecondary }}>Anyone with the link can view</span>
                </div>
                {canInvite && (
                  <button
                    disabled={linkLoading}
                    role="switch"
                    aria-checked={publicLink?.enabled ?? false}
                    aria-label="Public link"
                    aria-busy={linkLoading}
                    onClick={() => handleTogglePublicLink(!(publicLink?.enabled ?? false))}
                    style={{
                      width: 36, height: 20, borderRadius: radius.xl, border: 'none',
                      cursor: linkLoading ? 'wait' : 'pointer',
                      background: publicLink?.enabled ? colors.accent : colors.borderMed,
                      position: 'relative', transition: 'background 0.2s', flexShrink: 0,
                    }}
                  >
                    <div style={{
                      position: 'absolute', top: 2, left: publicLink?.enabled ? 18 : 2,
                      width: 16, height: 16, borderRadius: '50%', background: 'white',
                      transition: 'left 0.2s',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {linkLoading && <Spinner size={12} color={colors.accent} />}
                    </div>
                  </button>
                )}
              </div>
              {publicLink?.enabled && (
                <div style={{ display: 'flex', gap: spacing.sm }}>
                  <input
                    readOnly
                    className="panel-input"
                    value={`${window.location.origin}/?view=${publicLink.token}`}
                    style={{ flex: 1, minWidth: 0, color: colors.textSecondary }}
                    onFocus={e => e.currentTarget.select()}
                  />
                  <button
                    onClick={handleCopyPublicLink}
                    style={{
                      display: 'flex', alignItems: 'center', gap: spacing.xs, padding: `${spacing.sm}px ${spacing.md}px`,
                      background: colors.bgCard, border: `1px solid ${colors.borderMed}`,
                      borderRadius: radius.sm, cursor: 'pointer', fontSize: fontSize.lg,
                      color: linkCopied ? colors.success : colors.textSecondary, flexShrink: 0,
                      transition: 'color 0.15s',
                    }}
                  >
                    {linkCopied ? <Check size={13} /> : <Copy size={13} />}
                    {linkCopied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Invite by email */}
          {canInvite && (
            <div>
              <label className="panel-label">Invite by email</label>
              <form onSubmit={handleInvite} style={{ display: 'flex', gap: spacing.sm }}>
                <input
                  className="panel-input"
                  type="email"
                  placeholder="colleague@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  style={{ flex: 1 }}
                />
                <select
                  className="panel-input"
                  value={role}
                  onChange={e => setRole(e.target.value as 'editor' | 'viewer')}
                  style={{ width: 90 }}
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  type="submit"
                  disabled={sending || !email.trim()}
                  style={{ padding: `0 ${spacing.md}px`, fontSize: fontSize.sm, fontWeight: fontWeight.medium, color: colors.text, border: 'none', borderRadius: radius.sm, cursor: sending ? 'not-allowed' : 'pointer', background: sending ? colors.borderMed : colors.accent, flexShrink: 0, whiteSpace: 'nowrap' }}
                >
                  {sending ? 'Inviting…' : 'Invite'}
                </button>
              </form>
              {error && <div style={{ marginTop: spacing.sm, fontSize: fontSize.sm, color: colors.danger }}>{error}</div>}
              {info && <div style={{ marginTop: spacing.sm, fontSize: fontSize.sm, color: colors.success }}>{info}</div>}
            </div>
          )}

          {/* Pending invitations */}
          {invitations.length > 0 && (
            <div>
              <label className="panel-label" style={{ marginBottom: spacing.sm }}>Pending invitations</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.sm }}>
                {invitations.map(inv => (
                  <div key={inv.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, padding: `${spacing.sm}px ${spacing.md}px`, background: colors.bgCard, borderRadius: radius.sm, border: `1px solid ${colors.border}` }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: fontSize.sm, color: colors.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{inv.invitee_email}</div>
                      <div style={{ fontSize: fontSize.sm, color: colors.textMuted, marginTop: 1 }}>
                        <span style={{ color: roleColor(inv.role as ShowMemberRole) }}>{inv.role}</span>
                        {' · expires '}{new Date(inv.expires_at).toLocaleDateString()}
                      </div>
                    </div>
                    <button className="btn-icon" onClick={() => copyLink(inv.token)} title="Copy invite link" style={{ color: copied === inv.token ? colors.success : colors.textSecondary }}>
                      {copied === inv.token ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                    {canInvite && (
                      <button className="btn-icon" onClick={() => handleRevoke(inv)} disabled={busyIds.includes(inv.id)} title="Revoke invite" style={{ color: colors.textMuted }}>
                        {busyIds.includes(inv.id) ? <Spinner /> : <X size={14} />}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Members list */}
          <div>
            <label className="panel-label" style={{ marginBottom: spacing.sm }}>
              {isFolder ? 'Folder members' : 'Members'} ({displayMembers.length})
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.xs }}>
              {displayMembers.map(m => {
                const p = (m as any).profile as Profile | undefined;
                const name = p?.display_name || 'Unknown';
                const isMe = m.user_id === user?.id;
                const isMemberOwner = m.role === 'owner';
                const isFolderDerived = !isFolder && folderDerivedUserIds.has(m.user_id);
                const canEditThisMember = isOwner && !isMe && !isMemberOwner && !isFolderDerived;
                return (
                  <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md, padding: `${spacing.sm}px ${spacing.md}px`, borderRadius: radius.sm, background: isMe ? 'rgba(124,58,237,0.06)' : 'transparent' }}>
                    <div style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: isMe ? colors.accent : (p ? colorFromUserId(p.id) : colors.borderMed), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: fontSize.sm, fontWeight: fontWeight.bold, color: colors.text }}>
                      {name.slice(0, 2).toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: fontSize.sm, color: colors.text }}>
                        {name}{isMe && <span style={{ marginLeft: spacing.sm, fontSize: fontSize.sm, color: colors.textMuted }}>(you)</span>}
                      </div>
                      {isFolderDerived && (
                        <div style={{ fontSize: fontSize.sm, color: colors.textMuted }}>via folder</div>
                      )}
                    </div>
                    {canEditThisMember ? (
                      <select
                        className="panel-input"
                        value={m.role}
                        disabled={busyIds.includes(m.id)}
                        onChange={e => handleChangeRole(m.id, e.target.value as ShowMemberRole, m.user_id)}
                        style={{ width: 90, padding: `${spacing.xs}px ${spacing.sm}px`, fontSize: fontSize.sm }}
                      >
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    ) : (
                      <span style={{ fontSize: fontSize.sm, color: roleColor(m.role), border: `1px solid ${roleColor(m.role)}`, borderRadius: radius.xs, padding: `1px ${spacing.xs}px`, opacity: 0.8 }}>
                        {m.role}
                      </span>
                    )}
                    {canEditThisMember && (
                      <button className="btn-icon" onClick={() => handleRemoveMember(m.id, m.user_id)} disabled={busyIds.includes(m.id)} title="Remove member" style={{ color: colors.textMuted }}>
                        {busyIds.includes(m.id) ? <Spinner /> : <UserMinus size={14} />}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          </>)}
        </div>
      </div>
    </div>
  );
}
