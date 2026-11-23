/**
 * Shared profile ownership verification.
 *
 * Verifies that the target subject (from headers, query, or body) is either:
 *  - the authenticated user themselves (ownerId === req.userId), or
 *  - a family profile owned by the authenticated user (profile.ownerId === ownerId).
 *
 * Any attempt to access another user's root data or an unowned profile rejects with 403.
 */
export async function resolveTargetId(req, store) {
  const ownerId = req.userId;
  const targetId =
    req.headers["x-profile-id"] ||
    req.query?.profileId ||
    req.body?.profileId ||
    ownerId;

  if (targetId === ownerId) {
    return ownerId;
  }

  const profile = await store.getProfile(targetId);
  if (!profile || profile.ownerId !== ownerId) {
    const error = new Error("Not authorized for this profile");
    error.status = 403;
    throw error;
  }

  return targetId;
}
