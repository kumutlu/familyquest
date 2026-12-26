/**
 * Single approved gamification read model (`src/services/gamification/`).
 *
 * Read-only facade over the existing authoritative Zustand store &
 * `gamificationAdapters` (`gamification_summaries` + `daily_progress` + legacy
 * `users.rewardPoints` / `users.lifetimeXP` fallback mirrors).
 *
 * Hard constraints:
 *   - Performs ZERO new Firestore queries or writes.
 *   - Does NOT activate experimental V4 gamification writers.
 *   - Preserves existing production balances, XP, levels, and streaks verbatim.
 */

import { useCallback, useMemo } from 'react';
import { useStore } from '../../store/useStore';
import {
  findMemberSummary,
  resolveGamificationView,
  type GamificationSummaryView,
} from '../../lib/gamificationAdapters';

export interface MemberGamificationReadModel extends GamificationSummaryView {
  readonly pointsBalance: number;
  readonly lifetimeXpTotal: number;
}

const EMPTY_VIEW: MemberGamificationReadModel = {
  pointsBalance: 0,
  lifetimeXpTotal: 0,
  xpTotal: 0,
  level: 1,
  xpToNextLevel: 1000,
  xpProgressInLevel: 0,
  currentStreak: 0,
  bestStreak: 0,
  perfectDayCount: 0,
  todayProgress: null,
  todayGoalReached: null,
  todayPerfectDay: null,
  isAvailable: false,
  isUpdating: false,
};

function finiteNonNegative(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function readMemberRewardPoints(member: { rewardPoints?: unknown } | null | undefined): number {
  return finiteNonNegative(member?.rewardPoints);
}

export function readMemberLifetimeXp(member: { lifetimeXP?: unknown } | null | undefined): number {
  return finiteNonNegative(member?.lifetimeXP);
}

export function readSummaryXpTotal(summary: { xpTotal?: unknown } | null | undefined): number | undefined {
  return typeof summary?.xpTotal === 'number' && Number.isFinite(summary.xpTotal)
    ? summary.xpTotal
    : undefined;
}

export function readStreakDays(source: { currentStreak?: unknown } | null | undefined): number {
  return finiteNonNegative(source?.currentStreak);
}

export function readOptionalStreak(source: { currentStreak?: unknown } | null | undefined): number | undefined {
  return typeof source?.currentStreak === 'number' && Number.isFinite(source.currentStreak)
    ? source.currentStreak
    : undefined;
}

/**
 * Approved React read-model hook for a single member (defaults to currentUser).
 * Bind as `const gamification = useGamification(...)` so architecture lint
 * recognizes reads through the approved single reader.
 */
export function useGamification(memberId?: string | null): MemberGamificationReadModel {
  const store = (useStore((s: any) => s) ?? {}) as any;
  const currentUser = store.currentUser ?? null;
  const familyMembers = Array.isArray(store.familyMembers) ? store.familyMembers : [];
  const gamificationSummaries = Array.isArray(store.gamificationSummaries) ? store.gamificationSummaries : [];
  const myGamificationSummary = store.myGamificationSummary ?? null;
  const myDailyProgress = store.myDailyProgress ?? null;
  const dailyProgress = Array.isArray(store.dailyProgress) ? store.dailyProgress : [];

  return useMemo(() => {
    const targetId = memberId ?? currentUser?.id ?? currentUser?.uid ?? null;
    if (!targetId) return EMPTY_VIEW;

    const isSelf = Boolean(currentUser && (currentUser.id === targetId || currentUser.uid === targetId));
    const member =
      (isSelf ? currentUser : null) ??
      familyMembers.find((m: any) => m?.id === targetId) ??
      null;

    const summary =
      (isSelf && myGamificationSummary ? myGamificationSummary : null) ??
      findMemberSummary(gamificationSummaries, isSelf ? myGamificationSummary : null, targetId);
    const todayDoc =
      (isSelf && myDailyProgress ? myDailyProgress : null) ??
      dailyProgress.find((d: any) => d?.childId === targetId) ??
      null;
    const view = resolveGamificationView(summary, member);

    return {
      ...view,
      pointsBalance: readMemberRewardPoints(member),
      lifetimeXpTotal: readMemberLifetimeXp(member),
      todayProgress: todayDoc?.progressPercentage ?? view.todayProgress,
      todayGoalReached: todayDoc?.dailyGoalReached ?? view.todayGoalReached,
      todayPerfectDay: todayDoc?.perfectDayReached ?? view.todayPerfectDay,
    };
  }, [memberId, currentUser, familyMembers, gamificationSummaries, myGamificationSummary, myDailyProgress, dailyProgress]);
}

/**
 * Approved React read-model hook for family-level views (e.g. ParentLivingHome).
 * Bind as `const familyGamification = useFamilyGamification()`.
 */
export function useFamilyGamification() {
  const store = (useStore((s: any) => s) ?? {}) as any;
  const familyMembers = Array.isArray(store.familyMembers) ? store.familyMembers : [];
  const gamificationSummaries = Array.isArray(store.gamificationSummaries) ? store.gamificationSummaries : [];

  const getMember = useCallback(
    (memberId: string): MemberGamificationReadModel => {
      const member = familyMembers.find((m: any) => m?.id === memberId) ?? null;
      const summary = findMemberSummary(gamificationSummaries, null, memberId);
      const view = resolveGamificationView(summary, member);
      return {
        ...view,
        pointsBalance: readMemberRewardPoints(member),
        lifetimeXpTotal: readMemberLifetimeXp(member),
      };
    },
    [familyMembers, gamificationSummaries],
  );

  return useMemo(() => ({ getMember }), [getMember]);
}
