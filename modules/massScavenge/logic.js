(function () {
  'use strict';

  const DSGuards = window.DSGuards || null;
  const DS_BotGuard = window.DS_BotGuard || null;
  const guardAction = DSGuards?.guardAction ? DSGuards.guardAction.bind(DSGuards) : (fn) => fn();
  const isBotGuardActive = () => !!DS_BotGuard?.isActive?.();

  const ROOT = (window.DSTools ||= {});
  const NS = (ROOT.massScavenge ||= {});

  const { parseMassConfig, getVillageById } = NS.massConfig;
  const { getVillageConfig, loadSettings } = NS.settings;
  const { DEBUG } = NS.constants;
  const logDebug = (...args) => {
    if (DEBUG) console.log(...args);
  };

  const DEFAULT_RATIOS = [0.10, 0.25, 0.50, 0.75];
  const MIN_POPULATION = 10;
  const FALLBACK_POP = { light: 4, marcher: 5, heavy: 6, knight: 10 };
  const FALLBACK_CARRY = {
    spear: 25,
    sword: 15,
    axe: 10,
    archer: 10,
    scout: 0,
    light: 80,
    heavy: 50,
    marcher: 50,
    knight: 100,
    ram: 0,
    catapult: 0,
    snob: 0,
  };

  function getOptionById(cfg, optionId) {
    // The game supplies an object keyed by option ID, older pages used arrays.
    if (!Array.isArray(cfg?.options)) return cfg?.options?.[optionId] ?? null;
    const id = Number(optionId);
    let opt = cfg.options.find(o =>
      o && (o.id === id || o.option_id === id || o.scavenge_option_id === id)
    );
    if (opt) return opt;
    if (Number.isFinite(id)) {
      if (cfg.options[id]) return cfg.options[id];
      if (id > 0 && cfg.options[id - 1]) return cfg.options[id - 1];
    }
    return null;
  }

  function getOptionBase(opt) {
    return opt?.base || opt || null;
  }

  function getOptionRatio(cfg, optionId) {
    const opt = getOptionById(cfg, optionId);
    const base = getOptionBase(opt);
    const candidates = [
      opt?.ratio, opt?.scavenge_factor, opt?.loot_factor,
      base?.ratio, base?.scavenge_factor, base?.loot_factor, base?.factor,
    ];
    for (const v of candidates) {
      if (Number.isFinite(v) && v > 0) return v;
    }
    const idx = Number(optionId);
    if (Number.isFinite(idx)) {
      if (idx >= 1 && idx <= DEFAULT_RATIOS.length && DEFAULT_RATIOS[idx - 1] != null) return DEFAULT_RATIOS[idx - 1];
      if (idx >= 0 && idx < DEFAULT_RATIOS.length && DEFAULT_RATIOS[idx] != null) return DEFAULT_RATIOS[idx];
    }
    return 1;
  }

  function getOptionDurationParams(cfg, optionId) {
    const opt = getOptionById(cfg, optionId);
    const base = getOptionBase(opt);
    return {
      duration_factor: base?.duration_factor,
      duration_exponent: base?.duration_exponent,
      duration_initial_seconds: base?.duration_initial_seconds,
    };
  }

  function getUnitCarry(unitDefs, unit) {
    const def = unitDefs?.[unit] || {};
    const candidates = [def.carry, def.carry_capacity, def.capacity, def.carrying_capacity];
    for (const v of candidates) {
      if (Number.isFinite(v) && v >= 0) return v;
    }
    if (FALLBACK_CARRY[unit] != null) return FALLBACK_CARRY[unit];
    return 0;
  }

  function computeTotalCarry(pool, enabledUnits, unitDefs) {
    let total = 0;
    enabledUnits.forEach(unit => {
      const amount = pool[unit] || 0;
      if (amount <= 0) return;
      const carry = getUnitCarry(unitDefs, unit);
      total += amount * carry;
    });
    return total;
  }

  function computeEqualTimeFractions(optionIds, ratioByOption) {
    const weights = optionIds.map(id => {
      const r = ratioByOption[id] || 1;
      return r > 0 ? (1 / r) : 0;
    });
    const sum = weights.reduce((s, v) => s + v, 0) || 1;
    const out = {};
    optionIds.forEach((id, i) => { out[id] = weights[i] / sum; });
    return out;
  }

  function computeEvenSplitFractions(optionIds) {
    const count = optionIds.length || 1;
    const out = {};
    optionIds.forEach(id => { out[id] = 1 / count; });
    return out;
  }

  function computeSameDurationFractions(totalCarry, optionIds, cfg, ratioByOption) {
    if (!Number.isFinite(totalCarry) || totalCarry <= 0) {
      return computeEqualTimeFractions(optionIds, ratioByOption);
    }

    const paramsByOption = {};
    let allParamsOk = true;
    optionIds.forEach(id => {
      const p = getOptionDurationParams(cfg, id);
      paramsByOption[id] = p;
      if (!Number.isFinite(p.duration_factor) || !Number.isFinite(p.duration_exponent) || !Number.isFinite(p.duration_initial_seconds)) {
        allParamsOk = false;
      }
    });

    if (!allParamsOk) return computeEqualTimeFractions(optionIds, ratioByOption);

    const initials = optionIds.map(id => paramsByOption[id].duration_initial_seconds || 0);
    let lo = Math.max(0, ...initials);
    let hi = Math.max(lo + 60, 3600);
    let guard = 0;

    const carryForTime = (id, timeSeconds) => {
      const p = paramsByOption[id];
      const ratio = ratioByOption[id] || 1;
      if (ratio <= 0 || !Number.isFinite(p.duration_factor) || !Number.isFinite(p.duration_exponent)) return 0;
      if (p.duration_factor <= 0 || p.duration_exponent <= 0) return 0;
      const t = timeSeconds - (p.duration_initial_seconds || 0);
      if (t <= 0) return 0;
      const base = t / p.duration_factor;
      if (base <= 0) return 0;
      const haul = Math.pow(base, 1 / p.duration_exponent) / 100;
      return haul / ratio;
    };

    const sumCarryAt = (timeSeconds) => {
      let sum = 0;
      optionIds.forEach(id => { sum += carryForTime(id, timeSeconds); });
      return sum;
    };

    while (sumCarryAt(hi) < totalCarry && guard++ < 40) {
      hi *= 2;
      if (hi > 1e8) break;
    }

    if (sumCarryAt(hi) <= 0) return computeEqualTimeFractions(optionIds, ratioByOption);

    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (sumCarryAt(mid) >= totalCarry) hi = mid;
      else lo = mid;
    }

    const sum = sumCarryAt(hi) || 1;
    const out = {};
    optionIds.forEach(id => {
      out[id] = carryForTime(id, hi) / sum;
    });
    return out;
  }

  function computeOptimalFractions(totalCarry, optionIds, ratioByOption) {
    if (!Number.isFinite(totalCarry) || totalCarry <= 0) {
      return computeEqualTimeFractions(optionIds, ratioByOption);
    }

    if (optionIds.length === 1) return { [optionIds[0]]: 1 };

    const ratios = optionIds.map(id => ratioByOption[id] || 1);
    const a = optionIds.map(() => 1 / optionIds.length);

    const revPerHour = (cap, ai, ratio) => {
      if (ai <= 0) return 0;
      const load = cap * ai;
      const denom = Math.pow((load * load) * 100 * (ratio * ratio), 0.45) + 1800;
      return (load * ratio) / denom;
    };

    const totalRev = () => {
      let s = 0;
      for (let i = 0; i < optionIds.length; i++) {
        s += revPerHour(totalCarry, a[i] || 0, ratios[i] || 1);
      }
      return s;
    };

    let improved = true;
    let guard = 0;
    while (improved && guard++ < 200) {
      improved = false;
      for (let k = 0; k < optionIds.length - 1; k++) {
        const cur = totalRev();
        if (a[k] > 0) {
          const d = a[k] * 0.5;
          a[k] -= d; a[k + 1] += d;
          const v1 = totalRev();
          if (v1 <= cur) { a[k + 1] -= d; a[k] += d; } else { improved = true; continue; }
        }
        if (a[k + 1] > 0) {
          const d = a[k + 1] * 0.5;
          a[k + 1] -= d; a[k] += d;
          const v2 = totalRev();
          if (v2 <= cur) { a[k] -= d; a[k + 1] += d; } else { improved = true; }
        }
      }
    }

    const sum = a.reduce((s, v) => s + v, 0) || 1;
    const out = {};
    optionIds.forEach((id, i) => { out[id] = a[i] / sum; });
    return out;
  }

  function splitByFractions(amount, optionIds, fractionsByOption) {
    const res = {};
    let assigned = 0;
    optionIds.forEach(id => {
      const f = fractionsByOption[id] || 0;
      const v = Math.floor((amount || 0) * f);
      res[id] = v;
      assigned += v;
    });
    let remainder = (amount || 0) - assigned;
    if (remainder > 0) {
      for (let i = optionIds.length - 1; i >= 0; i--) {
        const id = optionIds[i];
        if ((fractionsByOption[id] || 0) > 0) {
          res[id] += remainder;
          break;
        }
      }
    }
    return res;
  }

  function buildPerOptionUnitDistribution(pool, enabledUnits, optionIds, fractionsByOption) {
    const perOption = {};
    optionIds.forEach(id => { perOption[id] = {}; });

    enabledUnits.forEach(unit => {
      const amount = pool[unit] || 0;
      const split = splitByFractions(amount, optionIds, fractionsByOption);
      optionIds.forEach(id => { perOption[id][unit] = split[id] || 0; });
    });

    return perOption;
  }

  // Keep the selected strategy's split where possible. Rounding can leave a
  // squad below the minimum even if the village has enough population.
  function distributeSquads(pool, units, ids, cfg, mode) {
    const pop = {};
    for (const unit of units) {
      const def = cfg.unitDefs[unit];
      const cost = Number(def?.pop ?? def?.population);
      pop[unit] = cost > 0 ? cost : FALLBACK_POP[unit] || 1;
    }
    const population = squad => units.reduce((sum, u) => sum + squad[u] * pop[u], 0);
    const slots = Math.floor(population(pool) / MIN_POPULATION);
    if (!slots) return {};
    const active = ids.slice(-slots);
    const ratios = {};
    active.forEach(id => { ratios[id] = getOptionRatio(cfg, id); });
    const carry = computeTotalCarry(pool, units, cfg.unitDefs);

    while (active.length) {
      const fractions = mode === 'sameDuration'
        ? computeSameDurationFractions(carry, active, cfg, ratios)
        : mode === 'evenSplit'
          ? computeEvenSplitFractions(active)
          : computeOptimalFractions(carry, active, ratios);
      const squads = buildPerOptionUnitDistribution(pool, units, active, fractions);
      const sizes = {};
      active.forEach(id => { sizes[id] = population(squads[id]); });
      for (const id of active) {
        while (sizes[id] < MIN_POPULATION) {
          const donor = active.find(other => units.some(u =>
            squads[other][u] > 0 && sizes[other] - pop[u] >= MIN_POPULATION));
          if (donor == null) break;
          const unit = units.find(u => squads[donor][u] > 0 && sizes[donor] - pop[u] >= MIN_POPULATION);
          squads[donor][unit]--;
          squads[id][unit]++;
          sizes[donor] -= pop[unit];
          sizes[id] += pop[unit];
        }
      }
      if (active.every(id => sizes[id] >= MIN_POPULATION)) return squads;
      // Indivisible units, e.g. five light cavalry, may need fewer squads.
      active.shift();
    }
    return {};
  }

  // Recalculate limits after edits without reusing troops from earlier batches.
  const plannedUnits = new Map();
  const villagePools = new Map(); // key: village_id -> { unit: remaining }
  const reservedSlots = new Set();
  let pendingPlan = null;

  function collectEnabledUnitsForVillage(villageId) {
    const cfg = parseMassConfig();
    if (!cfg || !cfg.unitDefs) return [];

    const allUnits = Object.keys(cfg.unitDefs);
    const vCfg = getVillageConfig(villageId);
    const result = vCfg.units ?? allUnits;
    return result.filter(u => allUnits.includes(u));
  }

  function getMaxConfigForVillage(villageId) {
    return getVillageConfig(villageId).max || {};
  }

  const unavailable = '.option-locked, .option-unlocking, .option-active, .option-unavailable';
  function isFreeCell(cell) {
    return cell?.classList.contains('option-inactive') && !cell.matches(unavailable);
  }

  function findAllInactiveCells() {
    if (DEBUG) console.group('[DSMassScavenger][DEBUG] findAllInactiveCells()');

    const cells = [];
    const rows = document.querySelectorAll('#scavenge_mass_screen .mass-scavenge-table tr[id^="scavenge_village_"]');

    rows.forEach(row => {
      const villageId = row.getAttribute('data-id') || row.id.replace('scavenge_village_', '');
      const optCells = row.querySelectorAll('td.option[data-id]');

      if (DEBUG) console.log(`\n▶ Dorf ${villageId}: Prüfe ${optCells.length} Slots`);

      optCells.forEach(cell => {
        const optId = parseInt(cell.getAttribute('data-id'), 10);
        if (!Number.isFinite(optId)) return;

        const slot = villageId + ':' + optId;
        if (!isFreeCell(cell) || reservedSlots.has(slot)) return;
        cells.push({ rowId: row.id, villageId: String(villageId), optionId: optId, slot });
      });
    });

    if (DEBUG) {
      console.log(`\nErgebnis → ${cells.length} echte freie Slots`);
      cells.forEach(c => console.log(`  ✔ Dorf ${c.villageId}, Slot ${c.optionId}`));
      console.groupEnd();
    }

    return cells;
  }

  function collectActiveScavengeUnits(village, enabledUnits) {
    const out = {};
    enabledUnits.forEach(u => { out[u] = 0; });

    const opts = village?.options;
    if (!opts) return out;

    const entries = Array.isArray(opts) ? opts : Object.values(opts);
    entries.forEach(o => {
      const squad = o?.scavenging_squad || o?.squad || o?.scavenge_squad;
      if (!squad) return;

      const unitsObj =
        squad.units ||
        squad.unit_counts ||
        squad.unitCounts ||
        squad.unit_counts_home ||
        squad.unitCountsHome;

      if (!unitsObj || typeof unitsObj !== 'object') return;

      enabledUnits.forEach(unit => {
        const n = Number(unitsObj[unit]);
        if (Number.isFinite(n) && n > 0) out[unit] += n;
      });
    });

    return out;
  }

  function getVillagePool(village, enabledUnits, maxCfg) {
    const key = String(village.village_id);
    const planned = plannedUnits.get(key) || {};
    const active = collectActiveScavengeUnits(village, enabledUnits);
    const pool = {};
    for (const unit of enabledUnits) {
      const home = village.unit_counts_home?.[unit] || 0;
      const limit = maxCfg[unit] > 0 ? maxCfg[unit] - active[unit] : Infinity;
      pool[unit] = Math.max(0, Math.floor(Math.min(home, limit)) - (planned[unit] || 0));
    }
    villagePools.set(key, pool);
    return pool;
  }

  function getTemplateInputs() {
    const root = document.querySelector('#scavenge_mass_screen');
    if (!root) return null;
    const defs = parseMassConfig()?.unitDefs;
    if (!defs) return null;

    // Only use game fields. Some layouts put the inputs outside the widget.
    const fields = Array.from(root.querySelectorAll('input.unitsInput, .candidate-squad-widget input[name]'))
      .filter(el => !el.closest('.ds-mass-config') && ['text', 'number', 'tel'].includes(el.type));
    const native = fields.filter(el => el.closest('.candidate-squad-widget'));
    const inputs = new Map();
    for (const el of native.length ? native : fields) {
      const unit = [el.name, el.dataset.unit].find(key => key && Object.hasOwn(defs, key));
      if (!unit) continue;
      if (inputs.has(unit)) return null;
      inputs.set(unit, el);
    }
    return inputs.size ? inputs : null;
  }

  function normalizePerUnit(perUnit, enabledUnits, inputUnits) {
    const normalized = {};
    inputUnits.forEach(unit => {
      if (enabledUnits.includes(unit)) normalized[unit] = perUnit[unit] || 0;
      else normalized[unit] = 0;
    });
    return normalized;
  }

  function buildTemplateKey(perUnit, inputUnits) {
    return inputUnits.map(u => `${u}:${perUnit[u] || 0}`).join('|');
  }

  function applyTemplateInputs(perUnit, inputs) {
    for (const [unit, el] of inputs) {
      if (isBotGuardActive()) return;
      const val = perUnit[unit] || 0;
      el.value = val > 0 ? String(val) : '';
      for (const type of ['input', 'keyup', 'change']) {
        if (isBotGuardActive()) return;
        el.dispatchEvent(new Event(type, { bubbles: true }));
      }
    }
  }

  function clearAllSelections() {
    if (isBotGuardActive()) return;
    const table = document.querySelector('#scavenge_mass_screen .mass-scavenge-table');
    if (!table) return;
    for (const cls of ['status-inactive', 'select-all-col', 'select-all-row']) {
      table.querySelectorAll('input.' + cls + ':checked').forEach(input => {
        guardAction(() => input.click());
      });
    }
  }

  // Rows can be replaced when a preceding batch is sent. Resolve by ID at click time.
  function resolveCell(target) {
    const row = document.getElementById(target.rowId);
    if (!row?.closest('#scavenge_mass_screen .mass-scavenge-table') ||
        (row.dataset.id && row.dataset.id !== target.villageId)) return null;
    return row.querySelector('td.option[data-id="' + target.optionId + '"]');
  }

  function selectCell(target) {
    if (isBotGuardActive()) return false;
    const cell = resolveCell(target);
    if (!isFreeCell(cell)) return false;
    const cb = cell.querySelector('input.status-inactive');
    if (!cb) return false;
    guardAction(() => {
      cb.disabled = false;
      if (!cb.checked) cb.click();
    });
    return cb.checked;
  }

  function collectEnabledUnitsForFillAll() {
    const st = loadSettings();

    // Legacy global
    if (Array.isArray(st.enabledUnits) && st.enabledUnits.length) return [...st.enabledUnits];

    const units = new Set();
    const allVillageToggles = document.querySelectorAll('.ds-mass-village-units input.villageUnitToggle');

    document.querySelectorAll('.ds-mass-village-units input.villageUnitToggle:checked').forEach(cb => {
      const u = cb.dataset.unit;
      if (u) units.add(u);
    });

    // Wenn UI noch nicht da ist, fall back auf alle Units.
    if (!allVillageToggles.length) {
      const cfgLocal = parseMassConfig();
      if (cfgLocal && cfgLocal.unitDefs) return Object.keys(cfgLocal.unitDefs);
    }

    // Wenn UI existiert und nichts angehakt ist: wirklich "keine".
    return Array.from(units);
  }

  // Calculate every village before touching the shared game template. Keep the
  // original split for subsequent clicks instead of re-splitting the remainder.
  function buildBatches(cfg, inputUnits, settings) {
    const cellsByVillage = new Map();
    findAllInactiveCells().forEach(c => {
      const key = String(c.villageId);
      const arr = cellsByVillage.get(key) || [];
      arr.push(c);
      cellsByVillage.set(key, arr);
    });

    const groups = new Map();
    const mode = settings.scavengeMode;

    for (const [villageId, cells] of cellsByVillage.entries()) {
      const village = getVillageById(villageId);
      if (!village) {
        console.warn('[DSMassScavenger] Dorf nicht in JSON gefunden:', villageId);
        continue;
      }

      const { units, max: maxCfg } = getVillageConfig(villageId, settings);
      const enabledUnits = inputUnits.filter(unit => !units || units.includes(unit));
      if (!enabledUnits.length) {
        logDebug('[DSMassScavenger] Dorf', villageId, 'hat keine aktivierten Units → übersprungen.');
        continue;
      }

      const pool = getVillagePool(village, enabledUnits, maxCfg);
      const optionIds = Array.from(new Set(cells.map(c => c.optionId))).sort((a, b) => a - b);
      const perOptionUnit = distributeSquads(pool, enabledUnits, optionIds, cfg, mode);

      logDebug('[DSMassScavenger] perOption (Pool/Mode) für Dorf', village.village_id, {
        mode,
        pool: { ...pool },
        maxCfg: { ...maxCfg },
        perOptionUnit,
      });

      // One slot per village per click. Other villages using the same troop
      // amounts can join the same click, even at a different option number.
      const occurrences = new Map();
      cells.forEach(cellObj => {
        const perUnit = perOptionUnit[cellObj.optionId];
        if (!perUnit) return;
        const perUnitAll = normalizePerUnit(perUnit, enabledUnits, inputUnits);
        const key = buildTemplateKey(perUnitAll, inputUnits);

        const index = occurrences.get(key) || 0;
        occurrences.set(key, index + 1);
        const batches = groups.get(key) || [];
        batches[index] ||= { perUnitAll, cells: [] };
        batches[index].cells.push(cellObj);
        groups.set(key, batches);
      });
    }
    return Array.from(groups.values()).flat().sort((a, b) => b.cells.length - a.cells.length);
  }

  function planNextSlot() {
    if (isBotGuardActive()) return -1;
    const cfg = parseMassConfig();
    const inputs = getTemplateInputs();
    if (!cfg || !inputs) {
      console.warn('[DSMassScavenger] Config oder Template-Inputs fehlen.');
      return -1;
    }

    const inputUnits = [...inputs.keys()];
    const settings = loadSettings();
    const key = JSON.stringify([inputUnits, settings.scavengeMode, settings.enabledUnits,
      settings.appliedTemplate, settings.perVillage]);
    if (!pendingPlan?.batches.length || pendingPlan.key !== key) {
      pendingPlan = { key, batches: buildBatches(cfg, inputUnits, settings) };
    }

    const { batches } = pendingPlan;
    let chosen, targets;
    while (batches.length) {
      chosen = batches[0];
      clearAllSelections();
      applyTemplateInputs(chosen.perUnitAll, inputs);
      if (isBotGuardActive()) return -1;
      // The preceding template can mark a smaller village unavailable.
      // Check the live slots only after applying their own amounts.
      targets = chosen.cells.filter(target => isFreeCell(resolveCell(target)));
      if (targets.length) break;
      batches.shift();
    }
    if (!batches.length) return -1;
    if (!targets.every(selectCell)) {
      console.warn('[DSMassScavenger] Freie Slots konnten nicht ausgewählt werden.', targets);
      clearAllSelections();
      return -1;
    }

    // The game can normalize fields or change selections in its event handlers.
    // Only reserve troops if the actual form still matches this batch.
    const current = getTemplateInputs();
    const fieldsMatch = current?.size === inputs.size && inputUnits.every(unit => {
      const field = current.get(unit);
      return field && Number(field.value) === chosen.perUnitAll[unit] &&
        (!chosen.perUnitAll[unit] || !field.disabled);
    });
    const checked = document.querySelectorAll('#scavenge_mass_screen .mass-scavenge-table td.option input.status-inactive:checked');
    const cells = new Set(targets.map(resolveCell));
    const selectionMatches = checked.length === targets.length && Array.from(checked).every(cb => {
      const cell = cb.closest('td.option');
      // Selecting a slot can replace its inactive class with a selection state.
      return cells.has(cell) && !cell.matches(unavailable);
    });
    const send = document.querySelector('#scavenge_mass_screen .buttons-container .btn-send:not(.btn-send-premium)');
    if (!fieldsMatch || !selectionMatches || !send || send.matches('[aria-disabled="true"], .disabled') || isBotGuardActive()) {
      console.warn('[DSMassScavenger] Versand abgebrochen.', {
        fieldsMatch, selectionMatches, send, slots: targets.map(t => t.slot),
      });
      clearAllSelections();
      return -1;
    }

    // The mass screen can leave the ordinary send link disabled even with a
    // valid selection. Never enable the separate premium control.
    send.removeAttribute('disabled');
    batches.shift();
    targets.forEach(cellObj => {
      reservedSlots.add(cellObj.slot);
      const vId = String(cellObj.villageId);
      const pool = villagePools.get(vId);
      if (!pool) return;

      const planned = plannedUnits.get(vId) || {};
      plannedUnits.set(vId, planned);
      const perUnit = chosen.perUnitAll;
      inputUnits.forEach(unit => {
        const used = perUnit[unit] || 0;
        if (used <= 0) return;
        if (!(unit in pool)) return;
        planned[unit] = (planned[unit] || 0) + used;
        pool[unit] = Math.max(0, (pool[unit] || 0) - used);
      });
    });

    return 0;
  }

  NS.logic = {
    getTemplateInputs,
    get remainingBatches() { return pendingPlan?.batches.length ?? 0; },
    villagePools,
    collectEnabledUnitsForVillage,
    getMaxConfigForVillage,
    collectEnabledUnitsForFillAll,
    planNextSlot,
    clearAllSelections,
  };


})();


