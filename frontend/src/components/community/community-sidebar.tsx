/* eslint-disable @next/next/no-img-element */
import {
  COMMUNITY_ASSETS,
  COMMUNITY_COLORS,
  MONO_BOLD,
  cq,
  fs,
  sz,
  type CommunityUser,
} from './community-data';

function UserRow({
  user,
  ringColor,
  nameColor,
  showPosts,
}: {
  user: CommunityUser;
  /** Avatar ring: gold for featured users, neon green for active moderators. */
  ringColor: string;
  nameColor: string;
  showPosts: boolean;
}) {
  return (
    <li className="flex items-center" style={{ columnGap: cq(13), minHeight: sz(44, 28) }}>
      <img
        src={user.avatarUrl ?? COMMUNITY_ASSETS.miniAvatar}
        alt=""
        aria-hidden="true"
        className="shrink-0 rounded-full border-[4px] object-cover"
        style={{ width: sz(48, 30), height: sz(44, 28), borderColor: ringColor }}
      />
      <span className="min-w-0 flex-1 truncate leading-normal" style={{ ...MONO_BOLD, fontSize: fs(24, 13), color: nameColor }}>
        {user.name}
      </span>
      {showPosts && (
        <span className="shrink-0 text-center" style={{ ...MONO_BOLD, fontSize: fs(13, 10), color: COMMUNITY_COLORS.muted }}>
          {user.postsCount} posts
        </span>
      )}
    </li>
  );
}

function SidebarSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="leading-normal text-white" style={{ ...MONO_BOLD, fontSize: fs(30, 14) }}>
        {title}
      </h2>
      <ul className="flex flex-col" style={{ marginTop: cq(20), rowGap: cq(10) }}>
        {children}
      </ul>
    </section>
  );
}

/** Right-hand community status panel: featured users (gold-ringed avatars,
 *  post count on the right) and active moderators (green-ringed avatars and
 *  green names). */
export function CommunitySidebar({
  featuredUsers,
  moderators,
}: {
  featuredUsers: CommunityUser[];
  moderators: CommunityUser[];
}) {
  return (
    <aside
      aria-label="Estado de la comunidad"
      style={{ background: COMMUNITY_COLORS.panel, padding: `${cq(12)} ${cq(7)} ${cq(30)} ${cq(17)}` }}
    >
      <SidebarSection title="USUARIOS DESTACADOS">
        {featuredUsers.map((user) => (
          <UserRow key={user.id} user={user} ringColor={COMMUNITY_COLORS.gold} nameColor="#fff" showPosts />
        ))}
      </SidebarSection>

      <div style={{ marginTop: cq(30) }}>
        <SidebarSection title="MODERADORES ACTIVOS">
          {moderators.map((user) => (
            <UserRow
              key={user.id}
              user={user}
              ringColor={COMMUNITY_COLORS.accent}
              nameColor={COMMUNITY_COLORS.accent}
              showPosts={false}
            />
          ))}
        </SidebarSection>
      </div>
    </aside>
  );
}
