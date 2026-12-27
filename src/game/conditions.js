/**
 * Pure weather + theme handling condition model.
 * Affects player and AI identically. Clear on Sunset Cove (beach) is the 1.0 baseline.
 * Time of day and wind remain visual-only.
 */

export const THEME_CONDITIONS = {
  beach: {
    id: 'beach',
    label: 'Dry Tarmac',
    tag: 'BASE',
    grip: 1.0,
    brake: 1.0,
    speed: 1.0,
    accel: 1.0,
    driftCharge: 1.0,
    slideDamp: 1.0,
  },
  jungle: {
    id: 'jungle',
    label: 'Leaf Litter',
    tag: 'LOOSE',
    grip: 0.94,
    brake: 0.93,
    speed: 0.98,
    accel: 0.97,
    driftCharge: 1.08,
    slideDamp: 0.92,
  },
  desert: {
    id: 'desert',
    label: 'Dusty Sand',
    tag: 'SLIP',
    grip: 0.95,
    brake: 0.94,
    speed: 0.97,
    accel: 0.96,
    driftCharge: 1.06,
    slideDamp: 0.94,
  },
  volcano: {
    id: 'volcano',
    label: 'Ash Grit',
    tag: 'LOW GRIP',
    grip: 0.92,
    brake: 0.91,
    speed: 0.96,
    accel: 0.95,
    driftCharge: 1.1,
    slideDamp: 0.89,
  },
  alpine: {
    id: 'alpine',
    label: 'Icy Pass',
    tag: 'ICE',
    grip: 0.87,
    brake: 0.85,
    speed: 0.95,
    accel: 0.93,
    driftCharge: 1.14,
    slideDamp: 0.82,
  },
}

export const WEATHER_CONDITIONS = {
  clear: {
    id: 'clear',
    label: 'Clear',
    icon: '☀',
    grip: 1.0,
    brake: 1.0,
    speed: 1.0,
    accel: 1.0,
    driftCharge: 1.0,
    slideDamp: 1.0,
  },
  rain: {
    id: 'rain',
    label: 'Rain',
    icon: '🌧',
    grip: 0.89,
    brake: 0.86,
    speed: 0.94,
    accel: 0.93,
    driftCharge: 1.1,
    slideDamp: 0.86,
  },
  storm: {
    id: 'storm',
    label: 'Storm',
    icon: '⛈',
    grip: 0.8,
    brake: 0.76,
    speed: 0.89,
    accel: 0.87,
    driftCharge: 1.18,
    slideDamp: 0.76,
  },
}

export function getConditionProfile(themeId = 'beach', weatherId = 'clear') {
  const th = THEME_CONDITIONS[themeId] || THEME_CONDITIONS.beach
  const wt = WEATHER_CONDITIONS[weatherId] || WEATHER_CONDITIONS.clear
  const grip = +(th.grip * wt.grip).toFixed(4)
  const brake = +(th.brake * wt.brake).toFixed(4)
  const speed = +(th.speed * wt.speed).toFixed(4)
  const accel = +(th.accel * wt.accel).toFixed(4)
  const driftCharge = +(th.driftCharge * wt.driftCharge).toFixed(4)
  const slideDamp = +(th.slideDamp * wt.slideDamp).toFixed(4)

  const gripLabel = grip < 0.78 ? 'VERY LOW GRIP' : grip < 0.9 ? 'LOW GRIP' : grip < 0.97 ? 'MEDIUM GRIP' : 'HIGH GRIP'
  return {
    theme: th.id,
    weather: wt.id,
    themeLabel: th.label,
    themeTag: th.tag,
    weatherLabel: wt.label,
    weatherIcon: wt.icon,
    grip,
    brake,
    speed,
    accel,
    driftCharge,
    slideDamp,
    gripLabel,
    badgeText: wt.id === 'clear' && th.id === 'beach' ? 'CLEAR · DRY' : `${wt.label.toUpperCase()} · ${wt.id === 'clear' ? th.tag : gripLabel}`,
  }
}
