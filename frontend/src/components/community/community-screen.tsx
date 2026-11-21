'use client';

import { AppHeader, AppSidebar, FIGMA, useShellNavigate, useShellUser } from '@/components/skill-tree/app-shell';
import { CommunitySidebar } from './community-sidebar';
import { CreatePostBox } from './create-post-box';
import { PostFeedCard } from './post-feed-card';
import { COMMUNITY_COLORS, MONO_BOLD, cq, mockFeaturedUsers, mockModerators, mockPosts } from './community-data';

/** /comunidad — "Comunidad" frame of PROTOTIPOS DE BAJA FIDELIDAD. Standalone
 *  like /mapa. Runs on the mock data in community-data.ts.
 *
 *  Layout: app sidebar | feed (~75%) | community panel (~23%). Below `lg` the
 *  community panel stacks under the feed instead of squeezing beside it. */
export function CommunityScreen() {
  const { isAdmin, userInitial } = useShellUser();
  const navigate = useShellNavigate('comunidad');

  return (
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ background: FIGMA.base, color: '#fff' }}>
      <AppHeader userInitial={userInitial} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="comunidad" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="ui-scale ui-scale-fixed min-h-0 min-w-0 flex-1 overflow-y-auto px-[1.4vw] pb-8 pt-2">
          <div className="mx-auto max-w-[2000px] [container-type:inline-size]">
            <h1
              className="text-[clamp(26px,3.33vw,64px)] leading-tight"
              style={{ ...MONO_BOLD, color: FIGMA.accent, textShadow: `0 4px 4px ${COMMUNITY_COLORS.shadow}` }}
            >
              PUBLICACIONES
            </h1>

            <div
              className="mt-2 grid grid-cols-1 items-start lg:grid-cols-[minmax(0,1213fr)_minmax(0,376fr)]"
              style={{ gap: cq(25) }}
            >
              <div className="flex min-w-0 flex-col" style={{ rowGap: cq(15) }}>
                <CreatePostBox />
                {mockPosts.map((post, i) => (
                  <PostFeedCard key={post.id} post={post} index={i} />
                ))}
              </div>

              <div className="min-w-0 lg:sticky lg:top-0">
                <CommunitySidebar featuredUsers={mockFeaturedUsers} moderators={mockModerators} />
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
