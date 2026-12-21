import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// The page itself is a client component, so its tab title is declared here.
export const metadata: Metadata = { title: 'Elegir nickname' };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
