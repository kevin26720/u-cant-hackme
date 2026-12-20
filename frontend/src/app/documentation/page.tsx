import type { Metadata } from 'next';
import { DocumentationScreen } from '@/components/documentation/documentation-screen';

export const metadata: Metadata = { title: 'Documentación y ayuda · U can’t hackme' };

/**
 * User guide (/documentation). Public like the landing (see middleware.ts): it can be read before signing up and
 * needs no session. The route is `/documentation` as requested: the app's other routes are Spanish nouns, but a
 * second alias would only duplicate the page and its tests.
 */
export default function DocumentationPage() {
  return <DocumentationScreen />;
}
