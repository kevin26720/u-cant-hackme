'use client';

import { useAuth } from '@/lib/auth';
import { canPublishOfficialPosts } from '@/lib/roles';
import { AppHeader, AppSidebar, FIGMA, useShellNavigate, useShellUser } from '@/components/skill-tree/app-shell';
import { CommunitySidebar } from './community-sidebar';
import { CreatePostBox } from './create-post-box';
import { PostFeedCard } from './post-feed-card';
import { COMMUNITY_COLORS, MONO_BOLD, cq, fs } from './community-data';
import { useCommunity } from './use-community';

/** /foro — the "Foro" (renamed from Comunidad in Phase 15A): official posts from the admins, automatic
 *  notices of uploaded challenges, reactions and comments. Standalone like /mapa. Everything shown comes from the
 *  API (see use-community.ts). The publish box only exists for admins.
 *
 *  Layout: app sidebar | feed (~75%) | community panel (~23%). Below `lg` the
 *  community panel stacks under the feed instead of squeezing beside it. */
export function CommunityScreen() {
  const { isAdmin, userInitial } = useShellUser();
  const navigate = useShellNavigate('foro');
  const user = useAuth((s) => s.user);
  const { posts, featured, moderators, error, publish, toggleReaction, loadComments, comment } = useCommunity();

  return (
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ background: FIGMA.base, color: '#fff' }}>
      <AppHeader userInitial={userInitial} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="foro" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="ui-scale ui-scale-fixed min-h-0 min-w-0 flex-1 overflow-y-auto px-[1.4vw] pb-8 pt-2">
          <div className="mx-auto max-w-[2000px] [container-type:inline-size]">
            <h1
              className="text-[clamp(26px,3.33vw,64px)] leading-tight"
              style={{ ...MONO_BOLD, color: FIGMA.accent, textShadow: `0 4px 4px ${COMMUNITY_COLORS.shadow}` }}
            >
              FORO
            </h1>

            <div
              className="mt-2 grid grid-cols-1 items-start lg:grid-cols-[minmax(0,1213fr)_minmax(0,376fr)]"
              style={{ gap: cq(25) }}
            >
              <div className="flex min-w-0 flex-col" style={{ rowGap: cq(15) }}>
                {canPublishOfficialPosts(user) && <CreatePostBox onPublish={publish} />}
                {posts?.map((post) => (
                  <PostFeedCard
                    key={post.id}
                    post={post}
                    onToggleReaction={toggleReaction}
                    loadComments={loadComments}
                    onComment={comment}
                  />
                ))}
                {posts && posts.length === 0 && (
                  <p
                    role="status"
                    className="text-center"
                    style={{ ...MONO_BOLD, background: COMMUNITY_COLORS.panel, color: COMMUNITY_COLORS.muted, fontSize: fs(26, 13), padding: `${cq(40)} ${cq(20)}` }}
                  >
                    Aún no hay publicaciones en el foro.
                  </p>
                )}
                {error && (
                  <p role="alert" style={{ ...MONO_BOLD, color: '#FF6B6B', fontSize: fs(22, 12) }}>
                    No se pudieron cargar las publicaciones. Se reintentará en unos segundos.
                  </p>
                )}
              </div>

              <div className="min-w-0 lg:sticky lg:top-0">
                <CommunitySidebar featuredUsers={featured} moderators={moderators} />
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
