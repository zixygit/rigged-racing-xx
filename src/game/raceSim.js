import { Vehicle } from './buggy.js'
import { getBuggy, getDriver, DIFFICULTIES, BUGGIES, DRIVERS, AI_NAMES, ITEM_WEIGHTS } from './data.js'
import { getConditionProfile } from './conditions.js'
import { evaluateHazardState, sampleSurfaceZone } from './trackFeatures.js'
import { normalizeAssists, hasActiveAssists, applyAssists, createTutorialState, stepTutorialState } from './assists.js'
import { createGhostRecorder, resetGhostRecorder, recordGhostSample, sampleGhostAt } from './ghost.js'
import { clamp, lerp, wrapAngle, mulberry32 } from './math.js'

export const FIXED_DT = 1 / 60
export const MAX_SUBSTEPS = 8
const ITEM_KEYS = ['turbo', 'rocket', 'oil', 'shield', 'mine', 'shock']

/**
 * Headless-capable deterministic race simulation.
 * Owns vehicles, race timing, seeded RNG, AI, pickups, items, projectiles,
 * slicks, mines, waves, hazards, drafting, collisions, lap tracking and finish
 * resolution. Zero renderer, audio or DOM access.
 */
export class RaceSim {
  constructor({ track, config = {}, seed = 1337, headless = false, onEvent = null, onVfx = null } = {}) {
    this.track = track
    this.headless = headless
    this.onEvent = onEvent || (() => {})
    this.onVfx = onVfx || (() => {})
    this.seed = seed >>> 0
    this.rng = mulberry32(this.seed)

    this.weather = config.weather || 'clear'
    this.condition = getConditionProfile(track.def?.theme || 'beach', this.weather)
    this.assists = normalizeAssists(config.assists || {})
    this.assistedRun = hasActiveAssists(this.assists)
    this.rookieRun = !!config.rookieRun
    this.timeTrial = config.mode === 'timeTrial'
    this.ghost = config.ghost || null
    this.ghostRec = this.timeTrial ? createGhostRecorder() : null
    this.bestLapGhostSamples = null
    this.bestLapGhostTime = Infinity
    this.cupId = config.cupId || null
    this.roundIdx = config.roundIdx ?? null
    this.dailyDateKey = config.dailyDateKey || null
    this.tutorial = this.rookieRun ? createTutorialState() : null
    const lapCount = this.rookieRun ? 1 : config.laps || 3
    const diffKey = config.difficulty || 'normal'
    const diff = DIFFICULTIES[diffKey] || DIFFICULTIES.normal

    const playerDef = getBuggy(config.buggyId)
    const playerDriver = getDriver(config.driverId)
    const player = new Vehicle(playerDef, playerDriver, track, true, 'You', {
      headless,
      condition: this.condition,
      paintOverride: config.paintOverride || null,
    })
    player.totalLaps = lapCount
    player.bobSeed = this.rng() * 10
    this.player = player
    this.vehicles = [player]

    const noAi = this.rookieRun || this.timeTrial
    if (!noAi) {
      if (Array.isArray(config.cupRoster) && config.cupRoster.length) {
        for (const r of config.cupRoster) {
          const def = getBuggy(r.buggyId)
          const driver = getDriver(r.driverId)
          const ai = new Vehicle(def, driver, track, false, r.name, {
            headless,
            condition: this.condition,
          })
          ai.aiSkill = diff.aiSkill * (r.skillJitter ?? 1)
          ai.aiLane = r.lane ?? 0
          ai.bobSeed = this.rng() * 10
          ai.totalLaps = lapCount
          this.vehicles.push(ai)
        }
      } else {
        const aiCount = diff.aiCount
        const aiPool = BUGGIES.filter((b) => b.id !== playerDef.id)
        const namePool = AI_NAMES.filter((n) => n !== playerDriver.name)
        for (let i = namePool.length - 1; i > 0; i--) {
          const j = Math.floor(this.rng() * (i + 1))
          ;[namePool[i], namePool[j]] = [namePool[j], namePool[i]]
        }
        for (let i = 0; i < aiCount; i++) {
          const def = aiPool[i % aiPool.length]
          const name = namePool[i % namePool.length]
          const driver = DRIVERS.find((d) => d.name === name) || DRIVERS[(i + 2) % DRIVERS.length]
          const ai = new Vehicle(def, driver, track, false, name, {
            headless,
            condition: this.condition,
          })
          ai.aiSkill = diff.aiSkill * (0.97 + this.rng() * 0.06)
          ai.aiLane = (i % 2 === 0 ? -1 : 1) * (1.5 + this.rng() * 3)
          ai.bobSeed = this.rng() * 10
          ai.totalLaps = lapCount
          this.vehicles.push(ai)
        }
      }
    }

    const gridBase = track.N - 18
    let gridSlot = 0
    for (const v of this.vehicles) {
      if (v.isPlayer) continue
      v.placeAt(gridBase - gridSlot * 14, gridSlot % 2 === 0 ? -3.4 : 3.4)
      gridSlot++
    }
    player.placeAt(gridBase - gridSlot * 14, gridSlot % 2 === 0 ? -3.4 : 3.4)

    const disableItems = this.rookieRun || this.timeTrial
    for (const box of track.itemBoxes || []) {
      box.active = !disableItems
      box.respawn = 0
      if (box.mesh) box.mesh.visible = !disableItems
    }

    this.race = {
      phase: 'countdown',
      timer: 3.0,
      lastCount: 4,
      laps: lapCount,
      difficulty: diffKey,
      weather: this.condition.weather,
      finishCount: 0,
      resultsSent: false,
      aiSkill: diff.aiSkill,
      diffCfg: diff,
      seed: this.seed,
    }
    this.raceTime = 0
    this.launchCharge = 0
    this.projectiles = []
    this.slicks = []
    this.mines = []
    this.waves = []
    this.nextEntityId = 1
    this.results = null
    this._tmp = { x: 0, y: 0, z: 0 }
    this._tmp2 = { x: 0, y: 0, z: 0 }
    this.lastPlayerInput = { throttle: 0, brake: 0, steer: 0, drift: false }
  }

  sampleVec(idx, lat, out) {
    if (this.track.samplePos && out && typeof out.set === 'function') {
      return this.track.samplePos(idx, lat, out)
    }
    const i = ((idx % this.track.N) + this.track.N) % this.track.N
    const c = this.track.centers[i]
    const r = this.track.rights[i]
    out.x = c.x + r.x * lat
    out.y = c.y
    out.z = c.z + r.z * lat
    return out
  }

  rollItemFor(car) {
    const active = this.rankedVehicles().filter((v) => !v.finished)
    const count = Math.max(1, active.length)
    const rankIdx = active.indexOf(car)
    const posRatio = count <= 1 || rankIdx < 0 ? 0.5 : rankIdx / (count - 1)
    const bucket = posRatio <= 0.34 ? 'front' : posRatio <= 0.67 ? 'mid' : 'back'
    const table = ITEM_WEIGHTS[bucket] || ITEM_WEIGHTS.mid
    let total = 0
    for (const k of ITEM_KEYS) total += table[k] || 0
    let r = this.rng() * Math.max(1, total)
    for (const k of ITEM_KEYS) {
      r -= table[k] || 0
      if (r <= 0) return k
    }
    return 'turbo'
  }

  rankedVehicles() {
    return [...this.vehicles].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime
      if (a.finished) return -1
      if (b.finished) return 1
      return b.validatedProgress() - a.validatedProgress()
    })
  }

  useItemFor(car) {
    if (this.race.phase !== 'racing' || !car || !car.item || car.finished) return false
    const item = car.item
    car.item = null
    const fx = Math.sin(car.heading)
    const fz = Math.cos(car.heading)

    if (item === 'turbo') {
      car.boost = Math.max(car.boost, 2.6)
      if (car.isPlayer) {
        this.onVfx({ type: 'boostAudio' })
        this.onEvent({ type: 'useItem', item })
      }
      return true
    }

    if (item === 'shield') {
      car.shieldTimer = 8
      if (car.isPlayer) {
        this.onVfx({ type: 'tone', freq: 520, dur: 0.3, wave: 'sine', vol: 0.15, slide: 260 })
        this.onEvent({ type: 'useItem', item })
      }
      return true
    }

    if (item === 'oil') {
      const ent = {
        id: this.nextEntityId++,
        kind: 'oil',
        x: car.pos.x - fx * 3.4,
        y: car.pos.y + 0.08,
        z: car.pos.z - fz * 3.4,
        life: 14,
        radius: 2.1,
        owner: car,
        armed: 0.4,
        mesh: null,
      }
      this.slicks.push(ent)
      this.onVfx({ type: 'spawnSlick', entity: ent })
      if (car.isPlayer) {
        this.onVfx({ type: 'tone', freq: 160, dur: 0.25, wave: 'sine', vol: 0.12, slide: -60 })
        this.onEvent({ type: 'useItem', item })
      }
      return true
    }

    if (item === 'rocket') {
      const startX = car.pos.x + fx * 2.8
      const startY = car.pos.y + 0.95
      const startZ = car.pos.z + fz * 2.8

      const myProg = car.validatedProgress()
      let target = null
      let bestScore = Infinity
      for (const other of this.vehicles) {
        if (other === car || other.finished || other.fallingOut) continue
        const dx = other.pos.x - car.pos.x
        const dy = other.pos.y - car.pos.y
        const dz = other.pos.z - car.pos.z
        const d = Math.hypot(dx, dy, dz)
        if (d > 150) continue
        const ahead = other.validatedProgress() >= myProg
        const dot = (dx * fx + dz * fz) / Math.max(0.01, Math.hypot(dx, dz))
        if (!ahead && dot < 0.25) continue
        const score = d + (ahead ? 0 : 80) + (1 - dot) * 20
        if (score < bestScore) {
          bestScore = score
          target = other
        }
      }

      const ent = {
        id: this.nextEntityId++,
        kind: 'rocket',
        x: startX,
        y: startY,
        z: startZ,
        prevX: startX,
        prevY: startY,
        prevZ: startZ,
        heading: car.heading,
        speed: 68,
        life: 5.2,
        armTimer: 0.45,
        owner: car,
        target,
        lockLost: false,
        trackIdx: car.idx,
        mesh: null,
      }
      this.projectiles.push(ent)
      this.onVfx({ type: 'spawnProjectile', entity: ent })
      if (car.isPlayer) {
        this.onVfx({ type: 'boostAudio' })
        this.onEvent({ type: 'useItem', item, targetName: target ? target.name : null })
      } else if (target && target.isPlayer) {
        this.onVfx({ type: 'warnAudio' })
        this.onEvent({ type: 'incomingRocket', attacker: car.name })
      }
      return true
    }

    if (item === 'mine') {
      const ent = {
        id: this.nextEntityId++,
        kind: 'mine',
        x: car.pos.x - fx * 3.2,
        y: car.pos.y + 0.45,
        baseY: car.pos.y + 0.45,
        z: car.pos.z - fz * 3.2,
        life: 25,
        radius: 1.9,
        owner: car,
        arm: 0.8,
        mesh: null,
      }
      this.mines.push(ent)
      this.onVfx({ type: 'spawnMine', entity: ent })
      if (car.isPlayer) {
        this.onVfx({ type: 'tone', freq: 190, dur: 0.25, wave: 'square', vol: 0.12, slide: -70 })
        this.onEvent({ type: 'useItem', item })
      }
      return true
    }

    if (item === 'shock') {
      for (const other of this.vehicles) {
        if (other === car) continue
        const dx = other.pos.x - car.pos.x
        const dy = other.pos.y - car.pos.y
        const dz = other.pos.z - car.pos.z
        if (dx * dx + dy * dy + dz * dz < 18 * 18) {
          const res = other.applyHit(1)
          if (res === 'hit') {
            this.onVfx({ type: 'explode', x: other.pos.x, y: other.pos.y, z: other.pos.z })
            if (car.isPlayer || other.isPlayer) this.onVfx({ type: 'hitAudio' })
            if (other.isPlayer) this.onVfx({ type: 'shake', amount: 0.45, vibrate: 45 })
          } else if (res === 'blocked') {
            this.onVfx({ type: 'shieldBurst', x: other.pos.x, y: other.pos.y, z: other.pos.z })
            if (car.isPlayer || other.isPlayer) {
              this.onVfx({ type: 'tone', freq: 820, dur: 0.22, wave: 'sine', vol: 0.18, slide: 280 })
              if (other.isPlayer) this.onEvent({ type: 'shieldBlock', source: 'shockwave' })
            }
          }
        }
      }
      const ent = {
        id: this.nextEntityId++,
        kind: 'wave',
        x: car.pos.x,
        y: car.pos.y + 0.25,
        z: car.pos.z,
        life: 0.7,
        max: 0.7,
        radius: 17,
        mesh: null,
      }
      this.waves.push(ent)
      this.onVfx({ type: 'spawnWave', entity: ent })
      if (car.isPlayer) {
        this.onVfx({ type: 'boostAudio' })
        this.onEvent({ type: 'useItem', item })
      }
      return true
    }

    return false
  }

  aiInput(car) {
    const track = this.track
    const N = track.N
    const diff = this.race?.diffCfg || DIFFICULTIES.normal
    const sampleLen = Math.max(0.5, (track.length || N * 2.15) / N)
    const look = clamp(Math.round((12 + Math.abs(car.speed) * 0.42) / sampleLen), 5, 22)

    const nearPos = this.sampleVec(car.idx + look, 0, this._tmp)
    const farPos = this.sampleVec(car.idx + look + 10, 0, this._tmp2)
    const hNear = Math.atan2(nearPos.x - car.pos.x, nearPos.z - car.pos.z)
    const hFar = Math.atan2(farPos.x - nearPos.x, farPos.z - nearPos.z)
    const cornerTurn = wrapAngle(hFar - hNear)
    const apexDir = Math.abs(cornerTurn) > 0.14 ? Math.sign(cornerTurn) : 0
    const apexOffset = apexDir * Math.max(0, track.halfWidth - 3.6) * (diff.apexCut ?? 0.5)

    const sway = Math.sin(this.raceTime * 0.55 + car.bobSeed) * (apexDir ? 0.5 : 1.6)
    const laneTarget = clamp(
      apexDir ? apexOffset + sway * 0.3 : car.aiLane + sway,
      -track.halfWidth + 2.8,
      track.halfWidth - 2.8
    )

    const curve = Math.max(track.curvatureAt(car.idx + 8), track.curvatureAt(car.idx + 30) * 0.9)
    const totalRaceDist = Math.max(1, (this.race?.laps || 3) * N)
    const carProg = Math.max(0, car.validatedProgress())
    const playerProg = Math.max(0, this.player.validatedProgress())
    const raceFrac = clamp(carProg / totalRaceDist, 0, 1)

    const fadeOut = raceFrac >= 0.85 ? 0 : raceFrac > 0.7 ? (0.85 - raceFrac) / 0.15 : 1
    const gap = carProg - playerProg
    const deadZone = N * 0.08
    let catchupBias = 0
    if (Math.abs(gap) > deadZone) {
      const normGap = clamp((Math.abs(gap) - deadZone) / (N * 0.65), 0, 1)
      catchupBias = (gap < 0 ? 1 : -1) * normGap * (diff.rubberMax ?? 0.1) * fadeOut
    }

    const avoidStrength = clamp(((diff.level || 2) - 1) / 4, 0.2, 1)
    let avoidOffset = 0
    const right = track.rights[car.idx]
    for (const other of this.vehicles) {
      if (other === car || other.finished) continue
      const dx = other.pos.x - car.pos.x
      const dz = other.pos.z - car.pos.z
      const d = Math.hypot(dx, dz)
      if (d > 1 && d < 18 && other.speed < car.speed * 0.82) {
        const side = dx * right.x + dz * right.z
        avoidOffset += (side >= 0 ? -1 : 1) * 3.6 * avoidStrength * (1 - d / 18)
      }
    }
    for (const h of track.hazards || []) {
      const st = evaluateHazardState(h, this.raceTime)
      if (!st.active && !st.telegraphed) continue
      const hp = this.sampleVec(h.idx, st.lat, this._tmp)
      const dx = hp.x - car.pos.x
      const dz = hp.z - car.pos.z
      const d = Math.hypot(dx, dz)
      if (d < 18) {
        const side = dx * right.x + dz * right.z
        avoidOffset += (side >= 0 ? -1 : 1) * 4.6 * avoidStrength * (1 - d / 18)
      }
    }
    // Slight avoidance away from slow sand/tide zones ahead
    const zoneAhead = sampleSurfaceZone(track.surfaceZones, (car.idx + 10) % N, laneTarget, N)
    if (zoneAhead && zoneAhead.speed < 0.9) {
      avoidOffset += (zoneAhead.latCenter >= 0 ? -1 : 1) * 3.0 * avoidStrength
    }

    const finalTarget = this.sampleVec(
      car.idx + look,
      clamp(laneTarget + avoidOffset, -track.halfWidth + 2.2, track.halfWidth - 2.2),
      this._tmp2
    )
    const desired = Math.atan2(finalTarget.x - car.pos.x, finalTarget.z - car.pos.z)
    const steer = clamp(wrapAngle(desired - car.heading) * (2.5 + (diff.level || 2) * 0.18), -1, 1)

    // AI accounts for the exact same weather & theme multipliers (no hidden grip bonuses!)
    const condGrip = this.condition.grip
    const condBrake = this.condition.brake
    const condSpeed = this.condition.speed
    const baseCornerPenalty = lerp(0.68, 0.38, clamp(((diff.level || 2) - 1) / 4, 0, 1))
    const cornerPenalty = clamp(baseCornerPenalty + (1 - condGrip) * 0.65 - catchupBias * 0.55, 0.25, 0.88)
    let targetSpeed = car.stats.maxSpeed * condSpeed * car.aiSkill * (1 - curve * cornerPenalty)
    if (this.race.phase === 'countdown') targetSpeed = 0
    else targetSpeed = Math.max(10, targetSpeed)

    const throttle = car.speed < targetSpeed ? 1 : 0.12
    const brakeThreshold = (1.15 + catchupBias * 0.15) * (0.85 + 0.15 * condBrake)
    const brake = car.speed > targetSpeed * brakeThreshold ? 0.75 : 0
    const wantDrift = !!diff.driftBoost && curve > (condGrip < 0.88 ? 0.5 : 0.44) && car.speed > 13.5
    return { throttle, brake, steer, drift: wantDrift }
  }

  step(dt, playerInput = null) {
    const race = this.race
    const player = this.player
    if (!race || race.phase === 'finished') return

    const rawInput = playerInput || { throttle: 0, brake: 0, steer: 0, drift: false }
    const track = this.track
    const aheadTarget = this.sampleVec((player.idx + 12) % track.N, 0, this._tmp)
    const desiredHeading = Math.atan2(aheadTarget.x - player.pos.x, aheadTarget.z - player.pos.z)
    const assistCtx = {
      phase: race.phase,
      speed: player.speed,
      maxSpeed: player.stats.maxSpeed * this.condition.speed,
      lateral: player.lateral,
      halfWidth: track.halfWidth,
      curveAhead: Math.max(track.curvatureAt(player.idx + 8), track.curvatureAt(player.idx + 18) * 0.9),
      headingError: wrapAngle(desiredHeading - player.heading),
      grip: this.condition.grip,
    }
    const processedInput = applyAssists(rawInput, this.assists, assistCtx)
    this.lastPlayerInput = processedInput

    if (race.phase === 'countdown') {
      // Raw input ONLY for launch charge so autoThrottle can never trigger/charge launch boost!
      if (rawInput.throttle > 0.2) this.launchCharge = Math.min(1.5, this.launchCharge + dt * 0.72)
      else this.launchCharge = Math.max(0, this.launchCharge - dt * 1.1)

      race.timer -= dt
      const count = Math.ceil(race.timer)
      if (count < race.lastCount) {
        race.lastCount = count
        if (count > 0) this.onVfx({ type: 'countdownBeep', go: false })
      }
      if (race.timer <= 0) {
        race.phase = 'racing'
        race.timer = 0
        this.onVfx({ type: 'countdownBeep', go: true })
        const bonusWin = player.driverBonus?.launchWindowBonus || 0
        if (this.launchCharge >= 0.65 - bonusWin && this.launchCharge <= 1.2 + bonusWin) {
          player.boost = 1.45 * (player.driverBonus?.boostDurationMul || 1)
          player.speed = Math.max(player.speed, player.stats.maxSpeed * 0.42)
          this.onVfx({ type: 'shake', amount: 0.34, vibrate: 40 })
          this.onVfx({ type: 'boostAudio' })
          this.onEvent({ type: 'launchBoost' })
        } else {
          this.onEvent({ type: 'go' })
        }
        this.launchCharge = 0
      }
    }

    if (race.phase === 'racing') this.raceTime += dt

    const activeInput = race.phase === 'racing' ? processedInput : { throttle: 0, brake: 0, steer: 0, drift: false }
    player.update(dt, activeInput)
    if (player.cutDetected) {
      this.onVfx({ type: 'warnAudio' })
      this.onEvent({ type: 'cutDetected' })
    } else if (player.justRespawned) {
      this.onVfx({ type: 'warnAudio' })
      this.onEvent({ type: 'respawn' })
    }
    if (player.driftJustBoosted) {
      this.onVfx({ type: 'boostAudio' })
      this.onVfx({ type: 'shake', amount: 0.08, vibrate: 25 })
    }
    if (this.tutorial) {
      stepTutorialState(this.tutorial, {
        phase: race.phase,
        brake: activeInput.brake,
        speed: Math.abs(player.speed),
        driftJustBoosted: player.driftJustBoosted,
        justRespawned: player.justRespawned,
        finished: player.finished,
      })
    }

    for (const car of this.vehicles) {
      if (car.isPlayer) continue
      car.update(dt, this.aiInput(car))
      if (!car.finished && race.phase !== 'countdown') {
        if (car.speed < 2) car.aiStuck = (car.aiStuck || 0) + dt
        else car.aiStuck = 0
        if (car.aiStuck > 3) {
          car.resetToTrack({ force: true })
          car.aiStuck = 0
        }
      }
    }

    if (this.timeTrial && race.phase === 'racing' && this.ghostRec) {
      recordGhostSample(this.ghostRec, Math.max(0, this.raceTime - player.lapStart), player.pos, player.heading)
    }

    this.resolveCarCollisions()
    this.updateDrafting(dt)
    this.updatePickups(dt)
    this.updateAiItems(dt)
    this.updateProjectiles(dt)
    this.updateSlicks(dt)
    this.updateMines(dt)
    this.updateWaves(dt)
    this.updateHazards()
    this.updateLapTimes()

    for (const car of this.vehicles) {
      if (car.finished && car.finishTime == null) {
        car.finishTime = this.raceTime
        car.finishPlace = ++race.finishCount
        if (car.isPlayer && !race.resultsSent) {
          this.finishRace()
          return
        }
      }
    }
  }

  updateDrafting(dt) {
    if (!this.race || this.race.phase !== 'racing') return
    for (const car of this.vehicles) {
      let inWake = false
      if (!car.finished && !car.fallingOut && car.speed > 12) {
        const fx = Math.sin(car.heading)
        const fz = Math.cos(car.heading)
        const rx = fz
        const rz = -fx
        for (const lead of this.vehicles) {
          if (lead === car || lead.finished || lead.fallingOut) continue
          const dx = lead.pos.x - car.pos.x
          const dz = lead.pos.z - car.pos.z
          const ahead = dx * fx + dz * fz
          if (ahead < 6 || ahead > 38) continue
          if (Math.abs(dx * rx + dz * rz) < 4.2) {
            inWake = true
            break
          }
        }
      }
      car.drafting = inWake
      car.draft = clamp(car.draft + (inWake ? 0.85 : -1.2) * dt, 0, 1)
    }
  }

  resolveCarCollisions() {
    const cars = this.vehicles
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i]
        const b = cars[j]
        const dx = b.pos.x - a.pos.x
        const dz = b.pos.z - a.pos.z
        const d2 = dx * dx + dz * dz
        const minD = 3.1
        if (d2 > minD * minD || d2 < 1e-5) continue
        const d = Math.sqrt(d2)
        const nx = dx / d
        const nz = dz / d
        const overlap = minD - d
        a.pos.x -= nx * overlap * 0.5
        a.pos.z -= nz * overlap * 0.5
        b.pos.x += nx * overlap * 0.5
        b.pos.z += nz * overlap * 0.5
        a.speed *= 0.97
        b.speed *= 0.97
        if ((a.isPlayer || b.isPlayer) && overlap > 0.25) {
          this.onVfx({ type: 'shake', amount: 0.12, vibrate: 20 })
        }
        if (overlap > 0.5 && !this.headless) {
          this.onVfx({ type: 'clashSpark', x: a.pos.x + nx * 1.4, y: a.pos.y + 0.7, z: a.pos.z + nz * 1.4 })
        }
      }
    }
  }

  updatePickups(dt) {
    if (this.rookieRun || this.timeTrial) return
    const track = this.track
    for (const box of track.itemBoxes || []) {
      if (!box.active) {
        box.respawn -= dt
        if (box.respawn <= 0) {
          box.active = true
          if (box.mesh) box.mesh.visible = true
        }
        continue
      }
      if (this.race.phase !== 'racing') continue
      const bx = box.mesh ? box.mesh.position.x : box.x
      const bz = box.mesh ? box.mesh.position.z : box.z
      for (const car of this.vehicles) {
        if (car.finished || car.item) continue
        const dx = bx - car.pos.x
        const dz = bz - car.pos.z
        if (dx * dx + dz * dz < 3.2 * 3.2) {
          box.active = false
          box.respawn = 7
          if (box.mesh) box.mesh.visible = false
          car.item = this.rollItemFor(car)
          if (car.isPlayer) {
            this.onVfx({ type: 'pickupAudio' })
            this.onEvent({ type: 'pickup', item: car.item })
          }
          break
        }
      }
    }

    for (const car of this.vehicles) {
      if (car.padCooldown > 0) car.padCooldown -= dt
    }

    if (this.race.phase === 'racing') {
      for (const pad of track.boostPads || []) {
        const p = this.sampleVec(pad.idx, pad.lat, this._tmp)
        for (const car of this.vehicles) {
          if (car.finished || Math.abs(car.speed) <= 2 || car.padCooldown > 0) continue
          const d = Math.hypot(p.x - car.pos.x, p.z - car.pos.z)
          if (d < pad.radius) {
            car.boost = Math.max(car.boost, 1.5)
            car.padCooldown = 2
            if (car.isPlayer) this.onVfx({ type: 'boostAudio' })
            this.onVfx({ type: 'padSpark', x: p.x, y: p.y + 0.4, z: p.z })
          }
        }
      }
    }
  }

  updateAiItems(dt) {
    if (this.race.phase !== 'racing') return
    const track = this.track
    const diff = this.race.diffCfg || DIFFICULTIES.normal
    const thinkInterval = lerp(1.6, 0.55, clamp(((diff.level || 2) - 1) / 4, 0, 1))

    for (const car of this.vehicles) {
      if (car.isPlayer || car.finished || !car.item) continue
      car.aiItemCooldown = Math.max(0, (car.aiItemCooldown || 0) - dt)
      if (car.aiItemCooldown > 0) continue

      const item = car.item
      const curve = Math.max(track.curvatureAt(car.idx + 8), track.curvatureAt(car.idx + 20))
      const fx = Math.sin(car.heading)
      const fz = Math.cos(car.heading)
      let rivalAheadDist = Infinity
      let rivalBehindDist = Infinity
      let nearbyCount = 0

      for (const other of this.vehicles) {
        if (other === car || other.finished || other.fallingOut) continue
        const dx = other.pos.x - car.pos.x
        const dz = other.pos.z - car.pos.z
        const d = Math.hypot(dx, dz)
        if (d < 17) nearbyCount++
        const proj = dx * fx + dz * fz
        if (proj > 6 && d < rivalAheadDist) rivalAheadDist = d
        if (proj < -2 && d < rivalBehindDist) rivalBehindDist = d
      }
      const threatened = this.projectiles.some((pr) => pr.target === car && !pr.lockLost)

      let shouldUse = false
      if (item === 'turbo') shouldUse = curve < 0.28 && car.boost <= 0.1
      else if (item === 'rocket') shouldUse = rivalAheadDist < 125
      else if (item === 'oil' || item === 'mine') shouldUse = rivalBehindDist < 24
      else if (item === 'shield') shouldUse = threatened || rivalBehindDist < 14
      else if (item === 'shock') shouldUse = nearbyCount >= 2 || rivalBehindDist < 12 || rivalAheadDist < 12

      if (shouldUse) {
        this.useItemFor(car)
        car.aiItemCooldown = thinkInterval
      } else {
        car.aiItemCooldown = 0.25
      }
    }
  }

  updateProjectiles(dt) {
    const track = this.track
    const segDistSq = (ax, ay, az, bx, by, bz, px, py, pz) => {
      const abx = bx - ax
      const aby = by - ay
      const abz = bz - az
      const abLenSq = abx * abx + aby * aby + abz * abz
      const t = abLenSq > 1e-6 ? clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLenSq, 0, 1) : 0
      const cx = ax + abx * t - px
      const cy = ay + aby * t - py
      const cz = az + abz * t - pz
      return cx * cx + cy * cy + cz * cz
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]
      p.life -= dt
      if (p.armTimer > 0) p.armTimer = Math.max(0, p.armTimer - dt)
      p.prevX = p.x
      p.prevY = p.y
      p.prevZ = p.z

      let aimX = null
      let aimY = null
      let aimZ = null
      if (p.target && !p.lockLost && !p.target.finished && !p.target.fallingOut) {
        aimX = p.target.pos.x
        aimY = p.target.pos.y + 0.95
        aimZ = p.target.pos.z
        const angleToTarget = Math.abs(wrapAngle(Math.atan2(aimX - p.x, aimZ - p.z) - p.heading))
        if (p.armTimer <= 0 && angleToTarget > 1.2) {
          p.lockLost = true
          if (p.target.isPlayer) this.onEvent({ type: 'rocketDodged' })
        }
      }
      if (aimX == null || p.lockLost) {
        p.trackIdx = track.nearestIndex({ x: p.x, y: p.y, z: p.z }, p.trackIdx)
        const ap = this.sampleVec(p.trackIdx + 16, 0, this._tmp)
        aimX = ap.x
        aimY = ap.y + 0.95
        aimZ = ap.z
      }

      const desiredHeading = Math.atan2(aimX - p.x, aimZ - p.z)
      const turn = wrapAngle(desiredHeading - p.heading)
      const maxTurnRate = p.armTimer > 0 ? 1.8 : p.lockLost ? 2.6 : 4.2
      p.heading += clamp(turn, -maxTurnRate * dt, maxTurnRate * dt)

      const step = p.speed * dt
      p.x += Math.sin(p.heading) * step
      p.z += Math.cos(p.heading) * step
      p.y = lerp(p.y, aimY, clamp(dt * 8, 0, 1))
      p.aimY = aimY

      let hitSomething = false
      const hitRadSq = 3.2 * 3.2
      for (const car of this.vehicles) {
        if (car === p.owner) continue
        const d2 = segDistSq(p.prevX, p.prevY, p.prevZ, p.x, p.y, p.z, car.pos.x, car.pos.y + 0.9, car.pos.z)
        if (d2 < hitRadSq) {
          const res = car.applyHit(1)
          if (res === 'hit') {
            this.onVfx({ type: 'hitAudio' })
            if (car.isPlayer) this.onVfx({ type: 'shake', amount: 0.35, vibrate: 50 })
            this.onVfx({ type: 'explode', x: car.pos.x, y: car.pos.y, z: car.pos.z })
            if (p.owner.isPlayer) this.onEvent({ type: 'hit', name: car.name })
          } else {
            this.onVfx({ type: 'shieldBurst', x: car.pos.x, y: car.pos.y, z: car.pos.z })
            this.onVfx({ type: 'tone', freq: 860, dur: 0.22, wave: 'sine', vol: 0.18, slide: 280 })
            if (car.isPlayer) this.onEvent({ type: 'shieldBlock', source: 'rocket' })
            else if (p.owner.isPlayer) this.onEvent({ type: 'shieldBlockOther', name: car.name })
          }
          hitSomething = true
          break
        }
      }

      if (hitSomething || p.life <= 0) {
        this.onVfx({ type: 'explode', x: p.x, y: p.y, z: p.z })
        this.onVfx({ type: 'removeProjectile', entity: p })
        this.projectiles.splice(i, 1)
      }
    }
  }

  updateSlicks(dt) {
    for (let i = this.slicks.length - 1; i >= 0; i--) {
      const s = this.slicks[i]
      s.life -= dt
      s.armed -= dt
      if (s.life <= 0) {
        this.onVfx({ type: 'removeSlick', entity: s })
        this.slicks.splice(i, 1)
        continue
      }
      if (s.armed > 0) continue
      for (const car of this.vehicles) {
        if (car === s.owner) continue
        const dx = car.pos.x - s.x
        const dz = car.pos.z - s.z
        if (dx * dx + dz * dz < (s.radius + 1) ** 2 && car.spin <= 0) {
          const res = car.applyHit(0.8)
          if (res === 'hit') {
            if (car.isPlayer || s.owner.isPlayer) this.onVfx({ type: 'hitAudio' })
            if (car.isPlayer) this.onVfx({ type: 'shake', amount: 0.4, vibrate: 30 })
          }
          s.life = 0
        }
      }
    }
  }

  updateMines(dt) {
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i]
      m.life -= dt
      m.arm -= dt
      m.y = m.baseY + Math.sin(m.life * 4) * 0.06
      if (m.life <= 0) {
        this.onVfx({ type: 'removeMine', entity: m })
        this.mines.splice(i, 1)
        continue
      }
      if (m.arm > 0) continue
      for (const car of this.vehicles) {
        if (car === m.owner || car.spin > 0) continue
        const dx = car.pos.x - m.x
        const dz = car.pos.z - m.z
        if (dx * dx + dz * dz < (m.radius + 1.1) ** 2) {
          const res = car.applyHit(1)
          if (res === 'hit') {
            this.onVfx({ type: 'explode', x: car.pos.x, y: car.pos.y, z: car.pos.z })
            if (car.isPlayer || m.owner.isPlayer) this.onVfx({ type: 'hitAudio' })
            if (car.isPlayer) this.onVfx({ type: 'shake', amount: 0.4, vibrate: 45 })
          }
          this.onVfx({ type: 'removeMine', entity: m })
          this.mines.splice(i, 1)
          break
        }
      }
    }
  }

  updateWaves(dt) {
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i]
      w.life -= dt
      if (w.life <= 0) {
        this.onVfx({ type: 'removeWave', entity: w })
        this.waves.splice(i, 1)
      }
    }
  }

  updateHazards() {
    for (const h of this.track.hazards || []) {
      const st = evaluateHazardState(h, this.raceTime)
      if (!st.active) continue
      const hp = this.sampleVec(h.idx, st.lat, this._tmp)
      for (const car of this.vehicles) {
        if (car.spin > 0) continue
        const dx = car.pos.x - hp.x
        const dz = car.pos.z - hp.z
        if (dx * dx + dz * dz < (st.radius + 1.1) ** 2) {
          const res = car.applyHit(1)
          if (res === 'hit') {
            this.onVfx({ type: 'explode', x: car.pos.x, y: car.pos.y, z: car.pos.z })
            if (car.isPlayer) {
              this.onVfx({ type: 'hitAudio' })
              this.onVfx({ type: 'shake', amount: 0.4, vibrate: 45 })
            }
          }
        }
      }
    }
  }

  updateLapTimes() {
    for (const car of this.vehicles) {
      if (car.justCrossed > 0) {
        const lapTime = this.raceTime - car.lapStart
        if (lapTime > 4) {
          car.lastLap = lapTime
          car.bestLap = car.bestLap == null ? lapTime : Math.min(car.bestLap, lapTime)
          if (car.isPlayer && this.timeTrial && this.ghostRec && !this.ghostRec.invalidated && lapTime < this.bestLapGhostTime) {
            this.bestLapGhostTime = lapTime
            this.bestLapGhostSamples = [...this.ghostRec.samples]
          }
        }
        car.lapStart = this.raceTime
        if (car.isPlayer && this.timeTrial && this.ghostRec) {
          resetGhostRecorder(this.ghostRec, this.raceTime)
        }
        if (car.isPlayer && this.race.phase === 'racing') {
          this.onVfx({ type: 'lapAudio' })
          this.onEvent({ type: 'lap', lap: Math.min(car.lap, this.race.laps), laps: this.race.laps, lastLap: car.lastLap })
        }
      }
    }
  }

  getGhostPose() {
    if (!this.timeTrial || !this.ghost || this.race?.phase !== 'racing') return null
    const lapElapsed = Math.max(0, this.raceTime - this.player.lapStart)
    return sampleGhostAt(this.ghost, lapElapsed)
  }

  getGhostDelta() {
    if (!this.timeTrial || !this.ghost?.duration) return null
    const lapElapsed = Math.max(0, this.raceTime - this.player.lapStart)
    const progFrac = clamp((this.player.validatedProgress() % this.track.N) / Math.max(1, this.track.N), 0, 1)
    if (progFrac < 0.05) return null
    const expected = this.ghost.duration * progFrac
    return lapElapsed - expected
  }

  resolveRemainingCars() {
    const race = this.race
    const track = this.track
    const N = track.N
    const totalDist = race.laps * N
    const stepDt = 1 / 30
    const MAX_STEPS = 4500
    let simTime = this.raceTime

    for (let step = 0; step < MAX_STEPS; step++) {
      let anyRunning = false
      simTime += stepDt
      for (const car of this.vehicles) {
        if (car.finished) continue
        anyRunning = true
        car.update(stepDt, this.aiInput(car))
        if (car.justCrossed > 0) {
          const lapTime = simTime - car.lapStart
          if (lapTime > 4) {
            car.lastLap = lapTime
            car.bestLap = car.bestLap == null ? lapTime : Math.min(car.bestLap, lapTime)
          }
          car.lapStart = simTime
        }
        if (car.finished && car.finishTime == null) {
          car.finishTime = simTime
          car.finishPlace = ++race.finishCount
        }
      }
      if (!anyRunning) break
    }

    for (const car of this.vehicles) {
      if (car.finishTime == null) {
        const remainingIdx = Math.max(0, totalDist - Math.max(0, car.validatedProgress()))
        const remainingMeters = (remainingIdx / N) * track.length
        const pace = clamp(car.avgSpeed || car.stats.maxSpeed * 0.72, 12, car.stats.maxSpeed)
        car.finishTime = simTime + remainingMeters / pace
        car.finished = true
        car.finishPlace = ++race.finishCount
      }
      if (car.bestLap == null || !Number.isFinite(car.bestLap) || car.bestLap <= 0) {
        car.bestLap = car.finishTime / Math.max(1, race.laps)
      }
    }
  }

  finishRace() {
    const race = this.race
    if (!race || race.resultsSent) return null
    race.resultsSent = true
    race.phase = 'finished'

    this.resolveRemainingCars()

    const ranked = [...this.vehicles].sort((a, b) => (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity))
    const winnerTime = ranked[0]?.finishTime ?? this.player.finishTime
    const fastestLap = Math.min(...ranked.map((v) => v.bestLap).filter((t) => Number.isFinite(t) && t > 0))
    const results = {
      trackId: this.track.def?.id || 'cove',
      trackName: this.track.def?.name || 'Track',
      theme: this.condition.theme,
      weather: this.condition.weather,
      conditionLabel: this.condition.badgeText,
      laps: race.laps,
      difficulty: race.difficulty,
      carClass: this.player.def?.tier || 'S',
      buggyId: this.player.def?.id || 'agera',
      driverId: this.player.driver?.id || 'kai',
      assisted: this.assistedRun,
      rookieRun: this.rookieRun,
      mode: this.timeTrial ? 'timeTrial' : this.dailyDateKey ? 'daily' : this.cupId ? 'cup' : 'race',
      cupId: this.cupId,
      roundIdx: this.roundIdx,
      dailyDateKey: this.dailyDateKey,
      ghostSamples: this.bestLapGhostSamples,
      ghostLapTime: Number.isFinite(this.bestLapGhostTime) ? this.bestLapGhostTime : null,
      position: ranked.indexOf(this.player) + 1,
      total: this.vehicles.length,
      time: this.player.finishTime,
      bestLap: this.player.bestLap,
      fastestLap,
      seed: this.seed,
      racers: ranked.map((v, i) => ({
        position: i + 1,
        name: v.name,
        color: '#' + v.def.color.toString(16).padStart(6, '0'),
        isPlayer: v.isPlayer,
        time: v.finishTime,
        gap: Math.max(0, v.finishTime - winnerTime),
        bestLap: v.bestLap,
        isFastestLap: Number.isFinite(fastestLap) && Math.abs(v.bestLap - fastestLap) < 0.005,
      })),
    }
    this.results = results
    this.onVfx({ type: 'finishAudio' })
    this.onEvent({ type: 'finish', results })
    return results
  }
}
