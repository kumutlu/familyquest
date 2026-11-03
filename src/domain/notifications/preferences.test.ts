/**
 * Regression suite for NotificationPreferences normalization, validation, and
 * Firestore serialization (`notificationPreferences.weatherLocation` must NEVER
 * carry `undefined` into `updateDoc()`).
 */

import { describe, expect, it } from 'vitest'
import {
  PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES,
  ROLLOUT_DEFAULT_NOTIFICATION_PREFERENCES,
  isValidNotificationPreferences,
  normaliseNotificationPreferences,
  normaliseWeatherLocation,
  serializeNotificationPreferencesForFirestore,
  type NotificationPreferences,
} from './preferences'

/** Recursively asserts that no own property anywhere in an object tree has value `undefined`. */
function collectUndefinedPaths(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') return []
  const paths: string[] = []
  for (const key of Object.keys(value as Record<string, unknown>)) {
    const childPath = prefix ? `${prefix}.${key}` : key
    const childValue = (value as Record<string, unknown>)[key]
    if (childValue === undefined) {
      paths.push(childPath)
    } else if (childValue && typeof childValue === 'object') {
      paths.push(...collectUndefinedPaths(childValue, childPath))
    }
  }
  return paths
}

describe('NotificationPreferences — zero-undefined Firestore contract', () => {
  it('defaults omit weatherLocation and contain zero undefined fields', () => {
    expect('weatherLocation' in ROLLOUT_DEFAULT_NOTIFICATION_PREFERENCES).toBe(false)
    expect('weatherLocation' in PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES).toBe(false)
    expect(collectUndefinedPaths(ROLLOUT_DEFAULT_NOTIFICATION_PREFERENCES)).toEqual([])
    expect(collectUndefinedPaths(PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES)).toEqual([])
  })

  it('normaliseNotificationPreferences omits weatherLocation when missing or undefined', () => {
    for (const input of [undefined, null, {}, { enabled: true, weatherLocation: undefined }]) {
      const normalized = normaliseNotificationPreferences(input)
      expect('weatherLocation' in normalized).toBe(false)
      expect(collectUndefinedPaths(normalized)).toEqual([])
      expect(isValidNotificationPreferences(normalized)).toBe(true)
    }
  })

  it('empty weather location (blank or whitespace City and Postal area) omits weatherLocation', () => {
    const blankNormalized = normaliseNotificationPreferences({
      enabled: true,
      weatherLocation: {
        countryCode: 'GB',
        timezone: 'Europe/London',
        city: '   ',
        postalArea: '',
      },
    })
    expect('weatherLocation' in blankNormalized).toBe(false)
    expect(collectUndefinedPaths(blankNormalized)).toEqual([])

    const serialized = serializeNotificationPreferencesForFirestore({
      ...PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES,
      weatherLocation: {
        countryCode: 'GB',
        timezone: 'Europe/London',
        city: '  ',
        postalArea: '   ',
      },
    })
    expect('weatherLocation' in serialized).toBe(false)
    expect(collectUndefinedPaths(serialized)).toEqual([])
    expect(isValidNotificationPreferences(serialized)).toBe(true)
  })

  it('partial weather location (City only) preserves city and omits postalArea without undefined', () => {
    const serialized = serializeNotificationPreferencesForFirestore({
      ...PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES,
      weatherLocation: {
        countryCode: 'GB',
        timezone: 'Europe/London',
        city: '  Nottingham  ',
        postalArea: '',
      },
    })
    expect(serialized.weatherLocation).toEqual({
      countryCode: 'GB',
      timezone: 'Europe/London',
      city: 'Nottingham',
    })
    expect('postalArea' in (serialized.weatherLocation as object)).toBe(false)
    expect(collectUndefinedPaths(serialized)).toEqual([])
    expect(isValidNotificationPreferences(serialized)).toBe(true)
  })

  it('partial weather location (Postal area only) preserves postalArea and omits city without undefined', () => {
    const serialized = serializeNotificationPreferencesForFirestore({
      ...PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES,
      weatherLocation: {
        countryCode: 'GB',
        timezone: 'Europe/London',
        city: '',
        postalArea: ' NG6 ',
      },
    })
    expect(serialized.weatherLocation).toEqual({
      countryCode: 'GB',
      timezone: 'Europe/London',
      postalArea: 'NG6',
    })
    expect('city' in (serialized.weatherLocation as object)).toBe(false)
    expect(collectUndefinedPaths(serialized)).toEqual([])
    expect(isValidNotificationPreferences(serialized)).toBe(true)
  })

  it('completed weather location (both City and Postal area) preserves all fields without undefined', () => {
    const existing = normaliseNotificationPreferences({
      enabled: true,
      intensity: 'normal',
      quietHours: { start: '21:00', end: '07:30' },
      morningBrief: true,
      weather: true,
      questReminders: false,
      surgeAlerts: true,
      streakAlerts: false,
      familyProgress: true,
      seasonalEvents: false,
      weatherLocation: {
        countryCode: 'TR',
        timezone: 'Europe/Istanbul',
        city: 'Istanbul',
        postalArea: '34000',
      },
    })
    const serialized = serializeNotificationPreferencesForFirestore(existing)
    expect(serialized).toEqual({
      enabled: true,
      intensity: 'normal',
      quietHours: { start: '21:00', end: '07:30' },
      morningBrief: true,
      weather: true,
      questReminders: false,
      surgeAlerts: true,
      streakAlerts: false,
      familyProgress: true,
      seasonalEvents: false,
      weatherLocation: {
        countryCode: 'TR',
        timezone: 'Europe/Istanbul',
        city: 'Istanbul',
        postalArea: '34000',
      },
    })
    expect(collectUndefinedPaths(serialized)).toEqual([])
    expect(isValidNotificationPreferences(serialized)).toBe(true)
  })

  it('isValidNotificationPreferences rejects explicit undefined own properties and unknown keys', () => {
    const withUndefinedWeather = {
      ...PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES,
      weatherLocation: undefined,
    } as unknown as NotificationPreferences
    expect(isValidNotificationPreferences(withUndefinedWeather)).toBe(false)

    const withUndefinedCity = {
      ...PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES,
      weatherLocation: {
        countryCode: 'GB',
        timezone: 'Europe/London',
        city: undefined,
      },
    }
    expect(isValidNotificationPreferences(withUndefinedCity)).toBe(false)

    const withSmuggledField = {
      ...PRODUCT_DEFAULT_NOTIFICATION_PREFERENCES,
      extraField: true,
    }
    expect(isValidNotificationPreferences(withSmuggledField)).toBe(false)
  })

  it('normaliseWeatherLocation strips undefined optional subfields and rejects GPS coordinates', () => {
    const partialWithUndefined = normaliseWeatherLocation({
      countryCode: 'GB',
      timezone: 'Europe/London',
      city: 'Nottingham',
      postalArea: undefined,
    })
    expect(partialWithUndefined).toEqual({
      countryCode: 'GB',
      timezone: 'Europe/London',
      city: 'Nottingham',
    })
    expect(collectUndefinedPaths(partialWithUndefined)).toEqual([])

    expect(
      normaliseWeatherLocation({
        countryCode: 'GB',
        timezone: 'Europe/London',
        city: 'Nottingham',
        lat: 52.95,
        lon: -1.15,
      }),
    ).toBeUndefined()
  })
})
