'use client';

import { ChallengeUploadForm } from '../challenge-upload-form';

/**
 * Admin challenge upload: the shared upload flow (files → AI-filled fields → AI review → published if
 * valid) against /admin/templates/review, with no community limits. The list of existing challenges
 * (flags, disable, enable, delete) is the "retos" tab (AdminTemplatesTab).
 */
export function AdminUploadTab() {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <ChallengeUploadForm mode="admin" />
    </div>
  );
}
