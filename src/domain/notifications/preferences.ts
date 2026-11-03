/**
 * Smart Notifications V1 — family-level notification preferences.
 *
 * Architectural law:
 *   Engagement Engine decides whether something is worth surfacing.
 *   Notification Engine decides whether, when, and how to deliver it.
 *   Gamification Engine remains the only authority that awards value.
 *
 * This file owns the TYPE contract for family-level preferences. The
 * Firestore Rules validator (`isValidNotificationPreferences`,
 * mirrored from this shape) enforces the closed-key boundary on write
 * so a malicious parent cannot stash random data into a field that the
 * client engine reads. New keys must be added explicitly here AND in
 * the Rules validator.
 *
 * `intensity` is the only knob that drives `maxPerDay`. We never store
 * `maxPerDay` as a derived numeric — it is computed by
 * `intensityToMaxPerDay(intensity)` in `resolver.ts` so a client cannot
 * smuggle a higher cap.
 *
 * Defaults match the authoritative product default (intensity='high',
 * quietHours 20:30→07:00) BUT per rollout policy §28 the rolled-out
 * default for existing families with no explicit preference is
 * `enabled=false`. `DEFAULT_NOTIFICATION_PREFERENCES` therefore
 * deliberately carries `enabled=false`. Parent opt-in flips it.
 */

export type NotificationIntensity = 'off' | 'low' | 'normal' | 'high'

export interface QuietHours {
  /** HH:mm in family-local time. */
  readonly start: string
  /** HH:mm in family-local time. */
  readonly end: string
}

// WeatherLocation is defined in ./types and re-imported here so this
// module can reference it in its interfaces without re-defining it.
// The canonical shape is owned by ./types.
import type { WeatherLocation } from './types'
export type { WeatherLocation }

export interface NotificationPreferences {
  /** Master opt-in. Parent-controlled. */
  readonly enabled: boolean
  /** Drives `maxPerDay` via the resolver. */
  readonly intensity: NotificationIntensity
  readonly quietHours: QuietHours
  readonly morningBrief: boolean
  readonly weather: boolean
  readonly questReminders: boolean
  readonly surgeAlerts: boolean
  readonly streakAlerts: boolean
  readonly familyProgress: boolean
  readonly seasonalEvents: boolean
  readonly weatherLocation?: WeatherLocation
}

/** Rollout-safe default for families with no explicit preference.
 *  Matches spec §28 ("Notifications remain disabled until parent opts
 *  in"). The author-favoured product default (intensity='high', max 3
 *  per day, etc.) is reconstructed only once a parent opts in. */
export const ROLLOUT_DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = Object.freeze({
  enabled: false,
  intensity: 'high',
  quietHours: { start: '20:30', end: '07:00' },
  morningBrief: true,
  weather: true,
  questReminders: true,
  surgeAlerts: true,
  streakAlerts: true,
  familyProgress: true,
  seasonalEvents: true,
}) as NotificationPreferences

/** Product spec author defaults. Applied on explicit parent opt-in. */
export const PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = Object.freeze({
  enabled: true,
  intensity: 'high',
  quietHours: { start: '20:30', end: '07:00' },
  morningBrief: true,
  weather: true,
  questReminders: true,
  surgeAlerts: true,
  streakAlerts: true,
  familyProgress: true,
  seasonalEvents: true,
}) as NotificationPreferences

const VALID_INTENSITIES: readonly NotificationIntensity[] = ['off', 'low', 'normal', 'high']

const ALLOWED_PREFERENCE_KEYS = new Set([
  'enabled',
  'intensity',
  'quietHours',
  'morningBrief',
  'weather',
  'questReminders',
  'surgeAlerts',
  'streakAlerts',
  'familyProgress',
  'seasonalEvents',
  'weatherLocation',
])

const ALLOWED_QUIET_HOURS_KEYS = new Set(['start', 'end'])
const ALLOWED_WEATHER_LOCATION_KEYS = new Set(['countryCode', 'postalArea', 'city', 'timezone'])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isHHmm(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return false
  return true
}

function isValidQuietHours(value: unknown): value is QuietHours {
  if (!isPlainRecord(value)) return false
  for (const key of Object.keys(value)) {
    if (!ALLOWED_QUIET_HOURS_KEYS.has(key) || value[key] === undefined) return false
  }
  return isHHmm(value.start) && isHHmm(value.end)
}

function isValidWeatherLocation(value: unknown): value is WeatherLocation {
  if (!isPlainRecord(value)) return false
  for (const key of Object.keys(value)) {
    if (!ALLOWED_WEATHER_LOCATION_KEYS.has(key) || value[key] === undefined) return false
  }
  if (typeof value.countryCode !== 'string' || value.countryCode.length === 0 || value.countryCode.length > 8) {
    return false
  }
  if (typeof value.timezone !== 'string' || value.timezone.length === 0) return false
  if ('postalArea' in value && (typeof value.postalArea !== 'string' || value.postalArea.length > 24)) {
    return false
  }
  if ('city' in value && (typeof value.city !== 'string' || value.city.length > 80)) {
    return false
  }
  return true
}

/** Closed-shape validator (client-side mirror of Rules + Firestore no-undefined contract). */
export function isValidNotificationPreferences(value: unknown): value is NotificationPreferences {
  if (!isPlainRecord(value)) return false
  for (const key of Object.keys(value)) {
    if (!ALLOWED_PREFERENCE_KEYS.has(key) || value[key] === undefined) return false
  }
  if (typeof value.enabled !== 'boolean') return false
  if (typeof value.intensity !== 'string' || !VALID_INTENSITIES.includes(value.intensity as NotificationIntensity)) {
    return false
  }
  if (!isValidQuietHours(value.quietHours)) return false
  for (const k of ['morningBrief', 'weather', 'questReminders', 'surgeAlerts', 'streakAlerts', 'familyProgress', 'seasonalEvents'] as const) {
    if (typeof value[k] !== 'boolean') return false
  }
  if ('weatherLocation' in value && !isValidWeatherLocation(value.weatherLocation)) return false
  return true
}

/**
 * Normalise a possibly-partial `weatherLocation` read from Firestore or memory.
 * Never produces own properties with `undefined` values, and omits the object
 * completely when both `city` and `postalArea` are blank.
 */
export function normaliseWeatherLocation(raw: unknown): WeatherLocation | undefined {
  if (!isPlainRecord(raw)) return undefined
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_WEATHER_LOCATION_KEYS.has(key)) return undefined
  }
  const countryCode = typeof raw.countryCode === 'string' ? raw.countryCode.trim() : ''
  const timezone = typeof raw.timezone === 'string' ? raw.timezone.trim() : ''
  if (countryCode.length === 0 || countryCode.length > 8) return undefined
  if (timezone.length === 0) return undefined

  if (raw.postalArea !== undefined && typeof raw.postalArea !== 'string') return undefined
  if (raw.city !== undefined && typeof raw.city !== 'string') return undefined

  const postalArea = typeof raw.postalArea === 'string' ? raw.postalArea.trim() : ''
  const city = typeof raw.city === 'string' ? raw.city.trim() : ''
  if (postalArea.length > 24 || city.length > 80) return undefined

  if (postalArea.length === 0 && city.length === 0) {
    return undefined
  }

  return Object.freeze({
    countryCode,
    timezone,
    ...(postalArea.length > 0 ? { postalArea } : {}),
    ...(city.length > 0 ? { city } : {}),
  })
}

/** Defensively merge a possibly-partial Firestore read. A missing/partial
 *  field never causes a feature to silently disable — rollout default is
 *  `enabled=false` which is the conservative direction. Optional fields are
 *  omitted when absent so `undefined` is never serialized into Firestore. */
export function normaliseNotificationPreferences(
  raw: Partial<NotificationPreferences> | null | undefined,
): NotificationPreferences {
  const base = ROLLOUT_DEFAULT_NOTIFICATION_PREFERENCES
  const weatherLocation = normaliseWeatherLocation(raw?.weatherLocation)
  return Object.freeze({
    enabled: raw?.enabled === true,
    intensity:
      typeof raw?.intensity === 'string' && VALID_INTENSITIES.includes(raw.intensity as NotificationIntensity)
        ? (raw.intensity as NotificationIntensity)
        : base.intensity,
    quietHours:
      raw?.quietHours &&
      isPlainRecord(raw.quietHours) &&
      isHHmm(raw.quietHours.start) &&
      isHHmm(raw.quietHours.end)
        ? Object.freeze({ start: raw.quietHours.start, end: raw.quietHours.end })
        : Object.freeze({ start: base.quietHours.start, end: base.quietHours.end }),
    morningBrief: raw?.morningBrief !== false,
    weather: raw?.weather !== false,
    questReminders: raw?.questReminders !== false,
    surgeAlerts: raw?.surgeAlerts !== false,
    streakAlerts: raw?.streakAlerts !== false,
    familyProgress: raw?.familyProgress !== false,
    seasonalEvents: raw?.seasonalEvents !== false,
    ...(weatherLocation ? { weatherLocation } : {}),
  }) as NotificationPreferences
}

/**
 * Prepare a `NotificationPreferences` draft for Firestore `updateDoc()`.
 * Guarantees zero `undefined` values at every nesting level:
 *  - When `weatherLocation` is absent OR both `city` and `postalArea` are blank
 *    after trimming, `weatherLocation` is omitted (which clears any previously
 *    stored `notificationPreferences.weatherLocation` when replacing the map).
 *  - When only `city` or only `postalArea` is provided, only that optional key
 *    is included alongside `countryCode` and `timezone`.
 *  - Over-length or invalid user inputs are preserved as strings so
 *    `isValidNotificationPreferences` rejects them explicitly rather than
 *    silently dropping user input.
 */
export function serializeNotificationPreferencesForFirestore(
  prefs: NotificationPreferences,
): NotificationPreferences {
  let serializedLocation: WeatherLocation | undefined
  if (prefs.weatherLocation) {
    const countryCode =
      typeof prefs.weatherLocation.countryCode === 'string'
        ? prefs.weatherLocation.countryCode.trim()
        : ''
    const timezone =
      typeof prefs.weatherLocation.timezone === 'string'
        ? prefs.weatherLocation.timezone.trim()
        : ''
    const postalArea =
      typeof prefs.weatherLocation.postalArea === 'string'
        ? prefs.weatherLocation.postalArea.trim()
        : ''
    const city =
      typeof prefs.weatherLocation.city === 'string'
        ? prefs.weatherLocation.city.trim()
        : ''

    if (postalArea.length > 0 || city.length > 0) {
      serializedLocation = {
        countryCode,
        timezone,
        ...(postalArea.length > 0 ? { postalArea } : {}),
        ...(city.length > 0 ? { city } : {}),
      }
    }
  }

  return {
    enabled: Boolean(prefs.enabled),
    intensity: prefs.intensity,
    quietHours: {
      start: prefs.quietHours.start,
      end: prefs.quietHours.end,
    },
    morningBrief: Boolean(prefs.morningBrief),
    weather: Boolean(prefs.weather),
    questReminders: Boolean(prefs.questReminders),
    surgeAlerts: Boolean(prefs.surgeAlerts),
    streakAlerts: Boolean(prefs.streakAlerts),
    familyProgress: Boolean(prefs.familyProgress),
    seasonalEvents: Boolean(prefs.seasonalEvents),
    ...(serializedLocation ? { weatherLocation: serializedLocation } : {}),
  }
}

/** Map intensity → max-per-day cap. The resolver never trusts a
 *  client-provided numeric. */
export function intensityToMaxPerDay(intensity: NotificationIntensity): number {
  switch (intensity) {
    case 'off': return 0
    case 'low': return 1
    case 'normal': return 2
    case 'high': return 3
  }
}