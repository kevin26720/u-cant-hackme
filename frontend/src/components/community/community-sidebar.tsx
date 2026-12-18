/* eslint-disable @next/next/no-img-element */
import { ProfileAvatar } from '@/components/profile-avatar';
import { BadgeMark } from './badge-mark';
import {
  COMMUNITY_COLORS,
  MONO_BOLD,
  cq,
  fs,
  sz,
} from './community-data';
import type { CommunityUser } from './community-model';

function UserRow({
  user,
  ringColor,
  nameColor,
  showChallenges,
}: {
  user: CommunityUser;
  /** Avatar ring: gold for featured users, neon green for active moderators. */
  ringColor: string;
  nameColor: string;
  showChallenges: boolean;
}) {
  return (
    <li className="flex items-center" style={{ columnGap: cq(13), minHeight: sz(44, 28) }}>
      <div className="relative shrink-0" style={{ width: sz(48, 30), height: sz(44, 28) }}>
        <ProfileAvatar
          name={user.name}
          src={user.avatarUrl}
          className="h-full w-full border-[4px]"
          style={{ borderColor: ringColor }}
        />
        <BadgeMark id={user.badgeId} className="absolute block" style={{ left: '58%', top: '62%', width: '42%', aspectRatio: '1 / 1' }} />
      </div>
      <span className="min-w-0 flex-1 truncate leading-normal" style={{ ...MONO_BOLD, fontSize: fs(24, 13), color: nameColor }}>
        {user.name}
      </span>
      {showChallenges && (
        <span className="shrink-0 text-center" style={{ ...MONO_BOLD, fontSize: fs(13, 10), color: COMMUNITY_COLORS.muted }}>
          {user.challengesCount} {user.challengesCount === 1 ? 'reto' : 'retos'}
        </span>
      )}
    </li>
  );
}

function SidebarSection({ title, subtitle, empty, children }: { title: string; subtitle?: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section aria-label={title}>
      <h2 className="leading-normal text-white" style={{ ...MONO_BOLD, fontSize: fs(30, 14) }}>
        {title}
      </h2>
      {subtitle && (
        <p className="leading-normal" style={{ ...MONO_BOLD, fontSize: fs(15, 10), color: COMMUNITY_COLORS.muted }}>
          {subtitle}
        </p>
      )}
      {children.length === 0 ? (
        <p className="leading-normal" style={{ ...MONO_BOLD, marginTop: cq(20), fontSize: fs(18, 11), color: COMMUNITY_COLORS.muted }}>
          {empty}
        </p>
      ) : (
        <ul className="flex flex-col" style={{ marginTop: cq(20), rowGap: cq(10) }}>
          {children}
        </ul>
      )}
    </section>
  );
}

/** Right-hand Foro panel: featured users = who uploaded most challenges (gold-ringed avatars, challenge count on
 *  the right) and active moderators (green-ringed avatars and green names). */
export function CommunitySidebar({
  featuredUsers,
  moderators,
}: {
  featuredUsers: CommunityUser[];
  moderators: CommunityUser[];
}) {
  return (
    <aside
      aria-label="Estado del foro"
      style={{ background: COMMUNITY_COLORS.panel, padding: `${cq(12)} ${cq(7)} ${cq(30)} ${cq(17)}` }}
    >
      <SidebarSection title="USUARIOS DESTACADOS" subtitle="por retos subidos" empty="Aún nadie ha subido un reto.">
        {featuredUsers.map((user) => (
          <UserRow key={user.id} user={user} ringColor={COMMUNITY_COLORS.gold} nameColor="#fff" showChallenges />
        ))}
      </SidebarSection>

      <div style={{ marginTop: cq(30) }}>
        <SidebarSection title="MODERADORES ACTIVOS" empty="No hay moderadores conectados ahora.">
          {moderators.map((user) => (
            <UserRow
              key={user.id}
              user={user}
              ringColor={COMMUNITY_COLORS.accent}
              nameColor={COMMUNITY_COLORS.accent}
              showChallenges={false}
            />
          ))}
        </SidebarSection>
      </div>
    </aside>
  );
}
