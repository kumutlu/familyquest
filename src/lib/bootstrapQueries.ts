import {
  collection,
  doc,
  limit,
  orderBy,
  query,
  where,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Query,
} from 'firebase/firestore'

export type BootstrapRole = 'parent' | 'owner' | 'child'

export type BootstrapResource =
  | 'family'
  | 'members'
  | 'joinRequests'
  | 'childJoinRequests'
  | 'childQrJoinRequests'
  | 'tasks'

  | 'taskCompletions'
  | 'rewards'
  | 'feed'
  | 'walletTransactions'
  | 'savingsGoals'
  | 'goalRequests'
  | 'goalContributions'
  | 'goalLedger'
  | 'goalMatchProposals'
  | 'behaviourEvents'
  | 'challenges'
  | 'funds'
  | 'fundTransactions'
  | 'redemptions'
  | 'transferRequests'
  | 'moneyRequests'
  | 'petboxRequests'
  | 'profileUpdateRequests'
  | 'reversals'
  | 'avatarUnlocks'
  | 'themeShopItems'
  | 'themePurchases'
  | 'wallets'
  | 'gamificationSummaries'
  | 'dailyProgress'

export type BootstrapQueryPlanEntry =
  | {
    resource: BootstrapResource
    key: string
    kind: 'document'
    target: DocumentReference<DocumentData>
  }
  | {
    resource: BootstrapResource
    key: string
    kind: 'query'
    target: Query<DocumentData>
  }

export const bootstrapCompositeIndexes = [
  // Child join requests: the hourly expiry sweep queries every family's pending
  // requests by expiry (collection group), and the Approval Center reads a
  // single family's requests newest-first.
  {
    collectionGroup: 'child_join_requests',
    queryScope: 'COLLECTION_GROUP',
    fields: [
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'expiresAtMs', order: 'ASCENDING' },
    ],
  },
  {
    collectionGroup: 'child_join_requests',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'createdAtMs', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'join_requests',
    queryScope: 'COLLECTION_GROUP',
    fields: [
      { fieldPath: 'uid', order: 'ASCENDING' },
      { fieldPath: 'status', order: 'ASCENDING' },
    ],
  },
  {
    collectionGroup: 'transfer_requests',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'fromChildId', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'petbox_requests',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'childId', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'profile_update_requests',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'childId', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'money_requests',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'requesterId', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'money_requests',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'requestedFromId', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'notifications',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'recipientIds', arrayConfig: 'CONTAINS' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ],
  },
  {
    collectionGroup: 'announcements',
    queryScope: 'COLLECTION',
    fields: [
      { fieldPath: 'audienceType', order: 'ASCENDING' },
      { fieldPath: 'audienceUserIds', arrayConfig: 'CONTAINS' },
    ],
  },
  {
    collectionGroup: 'push_tokens',
    queryScope: 'COLLECTION_GROUP',
    fields: [
      { fieldPath: 'enabled', order: 'ASCENDING' },
      { fieldPath: 'familyId', order: 'ASCENDING' },
      { fieldPath: 'userId', order: 'ASCENDING' },
    ],
  },
] as const

export const bootstrapResources: BootstrapResource[] = [
  'family',
  'members',
  'joinRequests',
  'childJoinRequests',
  'childQrJoinRequests',
  'tasks',
  'taskCompletions',
  'rewards',
  'feed',
  'walletTransactions',
  'savingsGoals',
  'goalRequests',
  'goalContributions',
  'goalLedger',
  'goalMatchProposals',
  'behaviourEvents',
  'challenges',
  'funds',
  'fundTransactions',
  'redemptions',
  'transferRequests',
  'moneyRequests',
  'petboxRequests',
  'profileUpdateRequests',
  'reversals',
  'avatarUnlocks',
  'themeShopItems',
  'themePurchases',
  'wallets',
  'gamificationSummaries',
  'dailyProgress',
  ]

export const criticalBootstrapResources: BootstrapResource[] = [
  'family',
]

const childBootstrapResources = bootstrapResources.filter(
  resource =>
    resource !== 'joinRequests' &&
    resource !== 'reversals' &&
    resource !== 'childJoinRequests' &&
    resource !== 'childQrJoinRequests',
)

export const bootstrapResourcesForRole = (role: BootstrapRole | unknown) =>
  role === 'parent' || role === 'owner' ? bootstrapResources : childBootstrapResources

export function createBootstrapQueryPlan(
  db: Firestore,
  options: { familyId: string; userId: string; role: BootstrapRole },
): BootstrapQueryPlanEntry[] {
  const { familyId, userId, role } = options
  const familyPath = `families/${familyId}`
  const parentPlan = role === 'parent' || role === 'owner'
  const plan: BootstrapQueryPlanEntry[] = [
    { resource: 'family', key: 'family', kind: 'document', target: doc(db, 'families', familyId) },
    { resource: 'tasks', key: 'tasks', kind: 'query', target: collection(db, `${familyPath}/tasks`) },
    { resource: 'rewards', key: 'rewards', kind: 'query', target: collection(db, `${familyPath}/rewards`) },
    {
      resource: 'wallets',
      key: 'wallets',
      kind: parentPlan ? 'query' : 'document',
      target: parentPlan
        ? collection(db, `${familyPath}/wallets`)
        : doc(db, `${familyPath}/wallets/${userId}`),
    } as BootstrapQueryPlanEntry,
    {
      resource: 'members',
      key: 'members',
      kind: 'query',
      target: query(collection(db, 'users'), where('familyId', '==', familyId)),
    },
  ]

  if (parentPlan) {
    plan.push(
      { resource: 'joinRequests', key: 'joinRequests', kind: 'query', target: collection(db, `${familyPath}/join_requests`) },
      // Child join requests are parent-only by rule; the documents contain no
      // credential material (see functions/src/childJoinRequest.ts).
      { resource: 'childJoinRequests', key: 'childJoinRequests', kind: 'query', target: collection(db, `${familyPath}/child_join_requests`) },
      { resource: 'childQrJoinRequests', key: 'childQrJoinRequests', kind: 'query', target: collection(db, `${familyPath}/child_qr_join_requests`) },

      { resource: 'taskCompletions', key: 'taskCompletions', kind: 'query', target: collection(db, `${familyPath}/task_completions`) },
      { resource: 'redemptions', key: 'redemptions', kind: 'query', target: collection(db, `${familyPath}/redemptions`) },
      { resource: 'walletTransactions', key: 'walletTransactions', kind: 'query', target: collection(db, `${familyPath}/wallet_transactions`) },
      { resource: 'savingsGoals', key: 'savingsGoals', kind: 'query', target: collection(db, `${familyPath}/savings_goals`) },
      { resource: 'goalRequests', key: 'goalRequests', kind: 'query', target: query(collection(db, `${familyPath}/goal_requests`), orderBy('createdAt', 'desc')) },
      { resource: 'transferRequests', key: 'transferRequests', kind: 'query', target: query(collection(db, `${familyPath}/transfer_requests`), orderBy('createdAt', 'desc')) },
      { resource: 'moneyRequests', key: 'moneyRequests', kind: 'query', target: query(collection(db, `${familyPath}/money_requests`), orderBy('createdAt', 'desc')) },
      { resource: 'petboxRequests', key: 'petboxRequests', kind: 'query', target: query(collection(db, `${familyPath}/petbox_requests`), orderBy('createdAt', 'desc')) },
      { resource: 'profileUpdateRequests', key: 'profileUpdateRequests', kind: 'query', target: query(collection(db, `${familyPath}/profile_update_requests`), orderBy('createdAt', 'desc')) },
      { resource: 'reversals', key: 'reversals', kind: 'query', target: query(collection(db, `${familyPath}/reversals`), orderBy('completedAt', 'desc')) },
    )
  } else {
      plan.push(
      { resource: 'taskCompletions', key: 'taskCompletions', kind: 'query', target: collection(db, `${familyPath}/task_completions`) },
      { resource: 'redemptions', key: 'redemptions', kind: 'query', target: query(collection(db, `${familyPath}/redemptions`), where('userId', '==', userId)) },
      { resource: 'walletTransactions', key: 'walletTransactions', kind: 'query', target: query(collection(db, `${familyPath}/wallet_transactions`), where('childId', '==', userId)) },
      // Family-wide on purpose: family goals carry a `kind === 'family'`
      // marker instead of the viewer's childId, and the store renders those
      // for every child (it re-filters to family goals + own goals from this
      // snapshot). A childId-constrained query would silently hide every
      // family goal from children — pinned by bootstrapQueries.rules.
      { resource: 'savingsGoals', key: 'savingsGoals', kind: 'query', target: collection(db, `${familyPath}/savings_goals`) },
      // NOTE: intentionally NO orderBy here for goalRequests or transferRequests.
      // A `where('childId','==',uid)` plus `orderBy('createdAt','desc')` requires a composite
      // index. Filtering by the childId alone uses the automatic single-field index,
      // and we sort client-side in the store.
      { resource: 'goalRequests', key: 'goalRequests', kind: 'query', target: query(collection(db, `${familyPath}/goal_requests`), where('childId', '==', userId)) },
      // NOTE: intentionally NO orderBy here. A `where('fromChildId','==',uid)
      // plus `orderBy('createdAt','desc')` requires the composite index
      // `fromChildId ASC, createdAt DESC`. If that index is missing or still
      // building in production the query fails with `failed-precondition` and
      // the whole Pending-transfers section errors out. Filtering by the sender
      // alone only needs the automatic single-field index, and we sort the
      // results client-side (see useStore normalisation) — so the feature works
      // regardless of composite-index deployment state.
      { resource: 'transferRequests', key: 'transferRequests', kind: 'query', target: query(collection(db, `${familyPath}/transfer_requests`), where('fromChildId', '==', userId)) },
      { resource: 'petboxRequests', key: 'petboxRequests', kind: 'query', target: query(collection(db, `${familyPath}/petbox_requests`), where('childId', '==', userId), orderBy('createdAt', 'desc')) },
      { resource: 'profileUpdateRequests', key: 'profileUpdateRequests', kind: 'query', target: query(collection(db, `${familyPath}/profile_update_requests`), where('childId', '==', userId), orderBy('createdAt', 'desc')) },
      { resource: 'moneyRequests', key: 'moneyRequests:requester', kind: 'query', target: query(collection(db, `${familyPath}/money_requests`), where('requesterId', '==', userId), orderBy('createdAt', 'desc')) },
      { resource: 'moneyRequests', key: 'moneyRequests:requestedFrom', kind: 'query', target: query(collection(db, `${familyPath}/money_requests`), where('requestedFromId', '==', userId), orderBy('createdAt', 'desc')) },
    )
  }

  plan.push(
    {
      resource: 'feed',
      key: 'feed',
      kind: 'query',
      target: query(collection(db, `${familyPath}/feed`), orderBy('timestamp', 'desc'), limit(100)),
    },
    { resource: 'behaviourEvents', key: 'behaviourEvents', kind: 'query', target: collection(db, `${familyPath}/behaviour_events`) },
    { resource: 'challenges', key: 'challenges', kind: 'query', target: query(collection(db, `${familyPath}/challenges`), orderBy('createdAt', 'desc')) },
    { resource: 'funds', key: 'funds', kind: 'query', target: collection(db, `${familyPath}/funds`) },
    { resource: 'fundTransactions', key: 'fundTransactions', kind: 'query', target: query(collection(db, `${familyPath}/fund_transactions`), orderBy('createdAt', 'desc')) },
    // Current user's own avatar unlocks (premium ownership records). Scoped to
    // the user so a child only ever sees their own collection.
    { resource: 'avatarUnlocks', key: 'avatarUnlocks', kind: 'query', target: query(collection(db, `${familyPath}/users/${userId}/avatar_unlocks`)) },
    // THEME SHOP — catalog rows (price/promo authority) and this child's
    // ownership records. Both are plain single-collection queries, so they
    // need no composite index. Family-wide availability keeps the parent
    // seasonal-preference gate cheap on the client.
    { resource: 'themeShopItems', key: 'themeShopItems', kind: 'query', target: collection(db, `${familyPath}/themes`) },
    // THEME SHOP ownership is hydrated from the per-child mirror collection
    // (families/{id}/users/{childId}/theme_purchases), mirroring how
    // avatar_unlocks is scoped. The canonical immutable purchase records live
    // under families/{id}/themes/{item}/purchases/{childId}, but a
    // collection-group query over them cannot satisfy rules-are-not-filters
    // scoping on this rules version, so the purchase commit mirrors each
    // record into the directly scoppable per-child subcollection atomically.
    { resource: 'themePurchases', key: 'themePurchases', kind: 'query', target: collection(db, `${familyPath}/users/${userId}/theme_purchases`) },
  )

  // Gamification queries: parent/owner reads all family summaries/progress,
  // child reads only own summary and today's progress
  if (parentPlan) {
    plan.push(
      { resource: 'gamificationSummaries', key: 'gamificationSummaries', kind: 'query', target: collection(db, `${familyPath}/gamification_summaries`) },
      { resource: 'dailyProgress', key: 'dailyProgress', kind: 'query', target: collection(db, `${familyPath}/daily_progress`) },
    )
  } else {
    // Child: read own summary and today's progress
    // Note: today's day key is computed client-side; we query the collection
    // and filter client-side for the current day
    plan.push(
      { resource: 'gamificationSummaries', key: 'gamificationSummaries', kind: 'document', target: doc(db, `${familyPath}/gamification_summaries/${userId}`) },
      { resource: 'dailyProgress', key: 'dailyProgress', kind: 'query', target: query(collection(db, `${familyPath}/daily_progress`), where('childId', '==', userId)) },
    )
  }

  return plan
}
