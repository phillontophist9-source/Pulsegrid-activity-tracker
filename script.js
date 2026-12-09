/* ==========================================================================
   PulseGrid — Activity Tracker (Plain Vanilla JavaScript)
   100% client-side with browser localStorage persistence, inline SVG 7-day
   visualization, editable weekly goal, and dynamic rule-based Smart Alerts.
   ========================================================================== */

(function () {
  'use strict';

  const DEFAULT_WEEKLY_GOAL = 150;
  const MAX_DAILY_MINUTES = 1440;
  const MIN_WEEKLY_GOAL = 10;
  const MAX_WEEKLY_GOAL = 10080;
  const PROGRESS_SEGMENTS = 12;

  const STORAGE_KEYS = {
    entries: 'pulsegrid_entries_v1',
    goal: 'pulsegrid_goal_v1',
    seeded: 'pulsegrid_seeded_v1',
  };

  const ENERGY_LABELS = {
    1: 'Very Low',
    2: 'Low',
    3: 'Steady',
    4: 'Strong',
    5: 'Peak',
  };

  const WATCHED_SECTIONS = ['home', 'smart-alerts', 'add-entry', 'history'];

  // Application State
  const state = {
    entries: [],
    weeklyGoal: DEFAULT_WEEKLY_GOAL,
    editingId: null,
    selectedEnergy: 4,
    searchQuery: '',
    energyFilter: 'all',
    dateRange: 'all',
    selectedChartIndex: 6,
    activeNav: 'home',
    isEditingGoal: false,
    statusTimer: null,
  };

  // Cached DOM references
  const dom = {
    navButtons: document.querySelectorAll('[data-nav-target]'),
    searchForm: document.getElementById('quick-search-form'),
    searchInput: document.getElementById('quick-search-input'),
    clearSearchBtn: document.getElementById('clear-search-btn'),
    statusBanner: document.getElementById('status-banner'),

    // KPIs
    kpiMinutesValue: document.getElementById('kpi-minutes-value'),
    kpiMinutesMeta: document.getElementById('kpi-minutes-meta'),
    kpiDaysValue: document.getElementById('kpi-days-value'),
    kpiDaysBars: document.getElementById('kpi-days-bars'),
    kpiEnergyValue: document.getElementById('kpi-energy-value'),
    kpiEnergyDenom: document.getElementById('kpi-energy-denom'),
    kpiEnergyBlocks: document.getElementById('kpi-energy-blocks'),
    kpiEnergyLabel: document.getElementById('kpi-energy-label'),

    // Weekly Goal
    editGoalBtn: document.getElementById('edit-goal-btn'),
    goalReadView: document.getElementById('goal-read-view'),
    goalEditForm: document.getElementById('goal-edit-form'),
    weeklyGoalInput: document.getElementById('weekly-goal-input'),
    cancelGoalBtn: document.getElementById('cancel-goal-btn'),
    goalEditFeedback: document.getElementById('goal-edit-feedback'),
    kpiGoalPercent: document.getElementById('kpi-goal-percent'),
    kpiGoalFraction: document.getElementById('kpi-goal-fraction'),
    goalProgressBar: document.getElementById('goal-progress-bar'),
    kpiGoalStatus: document.getElementById('kpi-goal-status'),

    // 7-Day Chart & Smart Alerts
    chartPaceLabel: document.getElementById('chart-pace-label'),
    chartDayLabel: document.getElementById('chart-day-label'),
    chartDayStats: document.getElementById('chart-day-stats'),
    chartContainer: document.getElementById('weekly-chart-container'),
    smartAlertsList: document.getElementById('smart-alerts-list'),

    // Activity Form
    formCard: document.getElementById('add-entry'),
    formHeading: document.getElementById('form-heading'),
    formSubheading: document.getElementById('form-subheading'),
    cancelEditTopBtn: document.getElementById('cancel-edit-top-btn'),
    activityForm: document.getElementById('activity-form'),
    entryDate: document.getElementById('entry-date'),
    entryMinutes: document.getElementById('entry-minutes'),
    entryActivity: document.getElementById('entry-activity'),
    entryNote: document.getElementById('entry-note'),
    entryDateError: document.getElementById('entry-date-error'),
    entryMinutesError: document.getElementById('entry-minutes-error'),
    entryActivityError: document.getElementById('entry-activity-error'),
    entryEnergyError: document.getElementById('entry-energy-error'),
    presetButtons: document.querySelectorAll('[data-preset]'),
    energyButtons: document.querySelectorAll('[data-energy]'),
    energySelectedLabel: document.getElementById('energy-selected-label'),
    submitIconAdd: document.getElementById('submit-icon-add'),
    submitIconSave: document.getElementById('submit-icon-save'),
    submitEntryLabel: document.getElementById('submit-entry-label'),
    cancelEditBtn: document.getElementById('cancel-edit-btn'),

    // History & Filters
    historyCountMeta: document.getElementById('history-count-meta'),
    clearFiltersBtn: document.getElementById('clear-filters-btn'),
    resetSampleBtn: document.getElementById('reset-sample-btn'),
    rangeButtons: document.querySelectorAll('[data-range]'),
    energyFilterButtons: document.querySelectorAll('[data-energy-filter]'),
    historyContent: document.getElementById('history-content'),
  };

  /* ------------------------------------------------------------------------
     Utility & Date Helpers (Strictly Local Calendar Dates — Zero UTC Drift)
     ------------------------------------------------------------------------ */

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatLocalDateISO(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getTodayDateString() {
    return formatLocalDateISO(new Date());
  }

  function getOffsetDateString(deltaDays, baseDate) {
    const d = baseDate
      ? new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate())
      : new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + deltaDays);
    return formatLocalDateISO(d);
  }

  function parseLocalDate(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
    const parts = dateStr.split('-').map(Number);
    const y = parts[0];
    const m = parts[1];
    const d = parts[2];
    const parsed = new Date(y, m - 1, d);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.getFullYear() !== y ||
      parsed.getMonth() !== m - 1 ||
      parsed.getDate() !== d
    ) {
      return null;
    }
    return parsed;
  }

  function isValidDateString(dateStr) {
    return parseLocalDate(dateStr) !== null;
  }

  function diffDaysLocal(earlierStr, laterStr) {
    const a = parseLocalDate(earlierStr);
    const b = parseLocalDate(laterStr);
    if (!a || !b) return 0;
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function formatDisplayDate(dateStr, todayStr) {
    const refToday = todayStr || getTodayDateString();
    const parsed = parseLocalDate(dateStr);
    if (!parsed) return dateStr;
    const diff = diffDaysLocal(dateStr, refToday);
    const shortMonthDay = parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
    if (diff === 0) return `Today, ${shortMonthDay}`;
    if (diff === 1) return `Yesterday, ${shortMonthDay}`;
    const todayParsed = parseLocalDate(refToday);
    return parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: todayParsed && parsed.getFullYear() === todayParsed.getFullYear() ? undefined : 'numeric',
    });
  }

  function generateEntryId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `entry-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function sortEntriesNewestFirst(entries) {
    return entries.slice().sort(function (a, b) {
      const dateCompare = b.date.localeCompare(a.date);
      if (dateCompare !== 0) return dateCompare;
      return b.createdAt - a.createdAt;
    });
  }

  /* ------------------------------------------------------------------------
     Sample Data & localStorage Persistence
     ------------------------------------------------------------------------ */

  function createSampleEntries() {
    const now = Date.now();
    return [
      {
        id: 'sample-1',
        date: getOffsetDateString(0),
        activity: 'Morning Run',
        minutes: 30,
        energy: 5,
        note: 'Steady tempo loop with relaxed breathing on the final mile.',
        createdAt: now - 1000,
      },
      {
        id: 'sample-2',
        date: getOffsetDateString(-1),
        activity: 'Strength Circuit',
        minutes: 35,
        energy: 4,
        note: 'Full-body dumbbell intervals and core stability sets.',
        createdAt: now - 2000,
      },
      {
        id: 'sample-3',
        date: getOffsetDateString(-2),
        activity: 'Vinyasa Yoga',
        minutes: 25,
        energy: 4,
        note: 'Evening mobility flow focused on shoulders and hips.',
        createdAt: now - 3000,
      },
      {
        id: 'sample-4',
        date: getOffsetDateString(-4),
        activity: 'Indoor Cycling',
        minutes: 25,
        energy: 3,
        note: 'Moderate resistance cadence drills and cool-down spin.',
        createdAt: now - 4000,
      },
      {
        id: 'sample-5',
        date: getOffsetDateString(-6),
        activity: 'Brisk Walk',
        minutes: 15,
        energy: 3,
        note: 'Midday outdoor loop to break up desk work.',
        createdAt: now - 5000,
      },
    ];
  }

  function loadFromStorage() {
    try {
      const seeded = window.localStorage.getItem(STORAGE_KEYS.seeded);
      const rawEntries = window.localStorage.getItem(STORAGE_KEYS.entries);
      const rawGoal = window.localStorage.getItem(STORAGE_KEYS.goal);

      let weeklyGoal = DEFAULT_WEEKLY_GOAL;
      if (rawGoal !== null) {
        const parsedGoal = Number(rawGoal);
        if (
          Number.isInteger(parsedGoal) &&
          parsedGoal >= MIN_WEEKLY_GOAL &&
          parsedGoal <= MAX_WEEKLY_GOAL
        ) {
          weeklyGoal = parsedGoal;
        }
      }

      if (!seeded && !rawEntries) {
        const starter = createSampleEntries();
        window.localStorage.setItem(STORAGE_KEYS.entries, JSON.stringify(starter));
        window.localStorage.setItem(STORAGE_KEYS.goal, String(weeklyGoal));
        window.localStorage.setItem(STORAGE_KEYS.seeded, 'true');
        return { entries: starter, weeklyGoal: weeklyGoal };
      }

      if (rawEntries) {
        const parsed = JSON.parse(rawEntries);
        if (Array.isArray(parsed)) {
          const sanitized = parsed
            .filter(function (item) {
              return (
                item &&
                typeof item.id === 'string' &&
                typeof item.date === 'string' &&
                isValidDateString(item.date) &&
                typeof item.activity === 'string' &&
                typeof item.minutes === 'number' &&
                item.minutes > 0 &&
                [1, 2, 3, 4, 5].includes(item.energy)
              );
            })
            .map(function (item) {
              return {
                id: item.id,
                date: item.date,
                activity: item.activity,
                minutes: item.minutes,
                energy: item.energy,
                note: typeof item.note === 'string' ? item.note : '',
                createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
              };
            });
          return { entries: sortEntriesNewestFirst(sanitized), weeklyGoal: weeklyGoal };
        }
      }

      return { entries: [], weeklyGoal: weeklyGoal };
    } catch {
      return { entries: createSampleEntries(), weeklyGoal: DEFAULT_WEEKLY_GOAL };
    }
  }

  function persistEntries() {
    try {
      window.localStorage.setItem(STORAGE_KEYS.entries, JSON.stringify(state.entries));
      window.localStorage.setItem(STORAGE_KEYS.seeded, 'true');
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  function persistGoal() {
    try {
      window.localStorage.setItem(STORAGE_KEYS.goal, String(state.weeklyGoal));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  /* ------------------------------------------------------------------------
     Validation & Derived Analytics
     ------------------------------------------------------------------------ */

  function validateEntryInput(dateVal, activityVal, minutesRaw, energyVal) {
    const errors = {};

    if (!dateVal || !isValidDateString(dateVal)) {
      errors.date = 'Please choose a valid activity date.';
    }

    const trimmedActivity = activityVal.trim();
    if (!trimmedActivity) {
      errors.activity = 'Enter an activity name (for example, Running or Yoga).';
    } else if (trimmedActivity.length > 80) {
      errors.activity = 'Keep the activity name under 80 characters.';
    }

    const parsedMinutes = Number(minutesRaw);
    if (
      minutesRaw.trim() === '' ||
      !Number.isFinite(parsedMinutes) ||
      !Number.isInteger(parsedMinutes) ||
      parsedMinutes <= 0 ||
      parsedMinutes > MAX_DAILY_MINUTES
    ) {
      errors.minutes = `Enter a whole number between 1 and ${MAX_DAILY_MINUTES} minutes.`;
    }

    if (![1, 2, 3, 4, 5].includes(energyVal)) {
      errors.energy = 'Select an energy level from 1 to 5.';
    }

    return {
      valid: Object.keys(errors).length === 0,
      errors: errors,
      parsedMinutes: parsedMinutes,
    };
  }

  function validateWeeklyGoal(raw) {
    const parsed = Number(raw);
    if (
      raw.trim() === '' ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < MIN_WEEKLY_GOAL ||
      parsed > MAX_WEEKLY_GOAL
    ) {
      return {
        valid: false,
        value: DEFAULT_WEEKLY_GOAL,
        error: `Goal must be a whole number between ${MIN_WEEKLY_GOAL} and ${MAX_WEEKLY_GOAL} min.`,
      };
    }
    return { valid: true, value: parsed };
  }

  function buildLast7DaysSeries(entries) {
    const todayDate = new Date();
    const todayStr = formatLocalDateISO(todayDate);
    const buckets = [];

    for (let offset = -6; offset <= 0; offset += 1) {
      const dateStr = getOffsetDateString(offset, todayDate);
      const parsed = parseLocalDate(dateStr);
      const dayEntries = entries.filter(function (e) {
        return e.date === dateStr;
      });
      const totalMinutes = dayEntries.reduce(function (sum, e) {
        return sum + e.minutes;
      }, 0);
      const avgEnergy =
        dayEntries.length > 0
          ? dayEntries.reduce(function (sum, e) {
              return sum + e.energy;
            }, 0) / dayEntries.length
          : null;

      buckets.push({
        date: dateStr,
        shortDay: parsed.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNumber: String(parsed.getDate()),
        isToday: dateStr === todayStr,
        minutes: totalMinutes,
        sessionCount: dayEntries.length,
        averageEnergy: avgEnergy,
      });
    }

    return buckets;
  }

  function computeWeeklyStats(entries, weeklyGoal) {
    const todayStr = getTodayDateString();
    const weeklyEntries = entries.filter(function (entry) {
      const daysAgo = diffDaysLocal(entry.date, todayStr);
      return daysAgo >= 0 && daysAgo <= 6;
    });

    const totalMinutes = weeklyEntries.reduce(function (sum, e) {
      return sum + e.minutes;
    }, 0);
    const activeDates = new Set(
      weeklyEntries.map(function (e) {
        return e.date;
      })
    );
    const averageEnergy =
      weeklyEntries.length > 0
        ? weeklyEntries.reduce(function (sum, e) {
            return sum + e.energy;
          }, 0) / weeklyEntries.length
        : null;

    const safeGoal = Math.max(1, weeklyGoal);
    const goalPercent = Math.round((totalMinutes / safeGoal) * 100);

    return {
      totalMinutes: totalMinutes,
      activeDays: activeDates.size,
      averageEnergy: averageEnergy,
      goalPercent: goalPercent,
      remainingMinutes: Math.max(0, safeGoal - totalMinutes),
      surplusMinutes: Math.max(0, totalMinutes - safeGoal),
      sessionCount: weeklyEntries.length,
    };
  }

  function computeSmartAlerts(entries, weeklyStats, weeklyGoal) {
    const todayStr = getTodayDateString();
    const alerts = [];

    // 1. Date-based continuity / inactivity / streak rule
    const pastOrTodayDates = Array.from(
      new Set(
        entries
          .map(function (e) {
            return e.date;
          })
          .filter(function (d) {
            return isValidDateString(d) && diffDaysLocal(d, todayStr) >= 0;
          })
      )
    ).sort(function (a, b) {
      return b.localeCompare(a);
    });

    if (pastOrTodayDates.length === 0) {
      alerts.push({
        id: 'date-empty',
        category: 'Consistency',
        tone: 'warning',
        title: 'No recent activity logged',
        detail:
          'Log your first session today to start tracking your rolling 7-day rhythm and daily streak.',
      });
    } else {
      const mostRecentDate = pastOrTodayDates[0];
      const daysSinceLast = diffDaysLocal(mostRecentDate, todayStr);
      const dateSet = new Set(pastOrTodayDates);
      let streak = 0;

      if (daysSinceLast <= 1) {
        let cursorOffset = daysSinceLast === 0 ? 0 : -1;
        const todayDate = parseLocalDate(todayStr);
        while (dateSet.has(getOffsetDateString(cursorOffset, todayDate))) {
          streak += 1;
          cursorOffset -= 1;
        }
      }

      if (daysSinceLast >= 2) {
        alerts.push({
          id: 'date-gap',
          category: 'Consistency',
          tone: 'warning',
          title: `${daysSinceLast} days since last activity`,
          detail: `No movement has been logged in the last ${daysSinceLast} days. A light 15-minute walk or stretch can restart your momentum.`,
        });
      } else if (streak >= 3) {
        alerts.push({
          id: 'date-streak',
          category: 'Consistency',
          tone: 'positive',
          title: `${streak}-day active streak`,
          detail: `You have logged activity for ${streak} consecutive days. Balance steady effort with restorative rest days as needed.`,
        });
      } else if (daysSinceLast === 1) {
        alerts.push({
          id: 'date-nudge',
          category: 'Consistency',
          tone: 'neutral',
          title: 'Keep yesterday’s momentum going',
          detail:
            'Your last session was yesterday. Logging an activity today builds a multi-day streak.',
        });
      } else {
        alerts.push({
          id: 'date-today',
          category: 'Consistency',
          tone: 'positive',
          title: streak === 2 ? '2 consecutive active days' : 'Active today',
          detail:
            streak === 2
              ? 'You have logged movement two days in a row—one more active day tomorrow reaches a 3-day streak.'
              : 'Session logged for today. Consistency across the week compounds quickly.',
        });
      }
    }

    // 2. Weekly goal pacing rule
    if (weeklyStats.totalMinutes >= weeklyGoal) {
      alerts.push({
        id: 'goal-met',
        category: 'Weekly Goal',
        tone: 'positive',
        title:
          weeklyStats.surplusMinutes > 0
            ? `Weekly goal exceeded (+${weeklyStats.surplusMinutes} min)`
            : 'Weekly goal reached',
        detail: `You logged ${weeklyStats.totalMinutes} of ${weeklyGoal} target minutes over the last 7 days (${weeklyStats.goalPercent}%).`,
      });
    } else {
      const remaining = weeklyStats.remainingMinutes;
      const suggestedSessions = Math.max(1, Math.ceil(remaining / 30));
      alerts.push({
        id: 'goal-remaining',
        category: 'Weekly Goal',
        tone: remaining <= Math.round(weeklyGoal * 0.25) ? 'positive' : 'neutral',
        title: `${remaining} min left to hit weekly goal`,
        detail: `You are at ${weeklyStats.totalMinutes}/${weeklyGoal} min (${weeklyStats.goalPercent}%). About ${suggestedSessions} × ${Math.min(30, remaining)}-min ${suggestedSessions === 1 ? 'session' : 'sessions'} closes the gap.`,
      });
    }

    // 3. Weekly energy balance rule
    if (weeklyStats.averageEnergy === null) {
      alerts.push({
        id: 'energy-none',
        category: 'Energy Balance',
        tone: 'neutral',
        title: 'Weekly energy baseline open',
        detail:
          'Rate each session from 1 to 5 energy to surface weekly effort and recovery patterns.',
      });
    } else if (weeklyStats.averageEnergy <= 2.5) {
      alerts.push({
        id: 'energy-low',
        category: 'Energy Balance',
        tone: 'warning',
        title: `Lower weekly energy (${weeklyStats.averageEnergy.toFixed(1)}/5)`,
        detail:
          'Your recent sessions averaged lower energy. Lighter mobility, walking, or extra rest can help restore balance.',
      });
    } else if (weeklyStats.averageEnergy >= 4.0) {
      alerts.push({
        id: 'energy-high',
        category: 'Energy Balance',
        tone: 'positive',
        title: `Strong weekly energy (${weeklyStats.averageEnergy.toFixed(1)}/5)`,
        detail: `High average readiness across ${weeklyStats.sessionCount} ${weeklyStats.sessionCount === 1 ? 'session' : 'sessions'} over the last 7 days.`,
      });
    } else {
      alerts.push({
        id: 'energy-steady',
        category: 'Energy Balance',
        tone: 'neutral',
        title: `Steady weekly energy (${weeklyStats.averageEnergy.toFixed(1)}/5)`,
        detail: `Well-paced effort across ${weeklyStats.activeDays} active ${weeklyStats.activeDays === 1 ? 'day' : 'days'} this week.`,
      });
    }

    return alerts;
  }

  function filterAndSortEntries() {
    const todayStr = getTodayDateString();
    const normalizedQuery = state.searchQuery.trim().toLowerCase();

    const filtered = state.entries.filter(function (entry) {
      if (state.energyFilter !== 'all' && entry.energy !== state.energyFilter) {
        return false;
      }

      if (state.dateRange !== 'all') {
        const daysAgo = diffDaysLocal(entry.date, todayStr);
        const maxWindow = state.dateRange === '7d' ? 6 : 29;
        if (daysAgo < 0 || daysAgo > maxWindow) {
          return false;
        }
      }

      if (normalizedQuery) {
        const haystack = `${entry.activity} ${entry.note}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) {
          return false;
        }
      }

      return true;
    });

    return sortEntriesNewestFirst(filtered);
  }

  /* ------------------------------------------------------------------------
     Rendering Functions
     ------------------------------------------------------------------------ */

  function flashStatus(message) {
    dom.statusBanner.textContent = message;
    dom.statusBanner.classList.remove('hidden');
    if (state.statusTimer) clearTimeout(state.statusTimer);
    state.statusTimer = setTimeout(function () {
      dom.statusBanner.classList.add('hidden');
    }, 3200);
  }

  function updateNavHighlight() {
    dom.navButtons.forEach(function (btn) {
      if (!btn.classList.contains('nav-btn')) return;
      const target = btn.getAttribute('data-nav-target');
      const isActive = target === state.activeNav;
      btn.classList.toggle('is-active', isActive);
      if (isActive) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });
  }

  function renderDashboardMetrics(stats, dailySeries) {
    // Card 1: Total Active Minutes
    const avgPerDay = Math.round(stats.totalMinutes / 7);
    dom.kpiMinutesValue.textContent = String(stats.totalMinutes);
    dom.kpiMinutesMeta.innerHTML =
      `<strong class="mono">${stats.sessionCount}</strong> ${stats.sessionCount === 1 ? 'session' : 'sessions'}` +
      `<span aria-hidden="true" class="sep">·</span>` +
      `<strong class="mono">${avgPerDay}</strong> min/day avg`;

    // Card 2: Active Days
    dom.kpiDaysValue.textContent = String(stats.activeDays);
    dom.kpiDaysBars.innerHTML = dailySeries
      .map(function (day) {
        const activeClass = day.minutes > 0 ? ' is-active' : '';
        const todayClass = day.isToday ? ' is-today' : '';
        return (
          `<div class="day-mini-col">` +
          `<span class="day-mini-bar${activeClass}" title="${escapeHtml(day.shortDay)} (${escapeHtml(day.date)}): ${day.minutes} min"></span>` +
          `<span class="day-mini-label${todayClass}">${escapeHtml(day.shortDay.slice(0, 1))}</span>` +
          `</div>`
        );
      })
      .join('');

    // Card 3: Average Energy
    if (stats.averageEnergy !== null) {
      dom.kpiEnergyValue.textContent = stats.averageEnergy.toFixed(1);
      dom.kpiEnergyDenom.classList.remove('hidden');
    } else {
      dom.kpiEnergyValue.textContent = '—';
      dom.kpiEnergyDenom.classList.add('hidden');
    }

    const energyDesc =
      stats.averageEnergy === null
        ? 'No entries yet'
        : stats.averageEnergy >= 4.2
          ? 'Peak readiness'
          : stats.averageEnergy >= 3.4
            ? 'Strong balance'
            : stats.averageEnergy >= 2.6
              ? 'Steady pace'
              : 'Recovery focus';
    dom.kpiEnergyLabel.textContent = energyDesc;

    let energyBlocksHtml = '';
    for (let level = 1; level <= 5; level += 1) {
      const isFilled = stats.averageEnergy !== null && stats.averageEnergy >= level - 0.35;
      energyBlocksHtml += `<span class="energy-block${isFilled ? ' is-filled' : ''}"></span>`;
    }
    dom.kpiEnergyBlocks.innerHTML = energyBlocksHtml;

    // Card 4: Weekly Goal & Segmented Bar
    dom.kpiGoalPercent.textContent = `${stats.goalPercent}%`;
    dom.kpiGoalFraction.textContent = `${stats.totalMinutes} / ${state.weeklyGoal} min`;
    dom.goalProgressBar.setAttribute('aria-valuenow', String(stats.goalPercent));
    dom.goalProgressBar.setAttribute('aria-label', `Weekly goal progress: ${stats.goalPercent}%`);

    const clampedPercent = Math.min(100, Math.max(0, stats.goalPercent));
    const filledSegments =
      stats.totalMinutes === 0
        ? 0
        : Math.min(
            PROGRESS_SEGMENTS,
            Math.max(1, Math.round((clampedPercent / 100) * PROGRESS_SEGMENTS))
          );

    let segmentsHtml = '';
    for (let i = 0; i < PROGRESS_SEGMENTS; i += 1) {
      let cls = 'seg-cell';
      if (i < filledSegments) {
        cls += i >= PROGRESS_SEGMENTS - 3 ? ' is-teal' : ' is-cyan';
      }
      segmentsHtml += `<span class="${cls}"></span>`;
    }
    dom.goalProgressBar.innerHTML = segmentsHtml;

    if (stats.remainingMinutes > 0) {
      dom.kpiGoalStatus.innerHTML = `<strong class="mono">${stats.remainingMinutes} min</strong> remaining this week`;
    } else {
      const surplusText = stats.surplusMinutes > 0 ? ` (+${stats.surplusMinutes} min)` : '';
      dom.kpiGoalStatus.innerHTML = `<span class="accent-teal">Target reached${escapeHtml(surplusText)}</span>`;
    }
  }

  function renderWeeklyChart(dailySeries) {
    const safeIdx =
      state.selectedChartIndex >= 0 && state.selectedChartIndex < dailySeries.length
        ? state.selectedChartIndex
        : dailySeries.length - 1;
    const activeDay = dailySeries[safeIdx];
    const dailyTarget = Math.round(state.weeklyGoal / 7);

    dom.chartPaceLabel.textContent = `${dailyTarget} min/day`;

    if (activeDay) {
      dom.chartDayLabel.textContent = formatDisplayDate(activeDay.date);
      const energySuffix =
        activeDay.averageEnergy !== null
          ? ` · Energy ${activeDay.averageEnergy.toFixed(1)}/5`
          : '';
      dom.chartDayStats.innerHTML =
        `<span class="mono">${activeDay.minutes} min</span>` +
        `<span aria-hidden="true" class="sep">·</span>` +
        `<span class="sub-meta">${activeDay.sessionCount} ${activeDay.sessionCount === 1 ? 'session' : 'sessions'}${escapeHtml(energySuffix)}</span>`;
    }

    const maxLogged = Math.max.apply(
      null,
      dailySeries.map(function (d) {
        return d.minutes;
      }).concat([0])
    );
    const rawMax = Math.max(maxLogged, dailyTarget, 30);
    const yStep = rawMax <= 60 ? 15 : rawMax <= 120 ? 30 : 60;
    const yMax = Math.ceil((rawMax * 1.15) / yStep) * yStep;

    const viewWidth = 640;
    const viewHeight = 228;
    const padLeft = 40;
    const padRight = 18;
    const padTop = 22;
    const padBottom = 42;
    const chartWidth = viewWidth - padLeft - padRight;
    const chartHeight = viewHeight - padTop - padBottom;
    const slotWidth = chartWidth / dailySeries.length;
    const barWidth = Math.min(44, slotWidth * 0.52);

    const gridSvg = [0, 0.5, 1]
      .map(function (ratio) {
        const value = Math.round(yMax * ratio);
        const y = padTop + chartHeight * (1 - ratio);
        return (
          `<g>` +
          `<line x1="${padLeft}" y1="${y}" x2="${viewWidth - padRight}" y2="${y}" stroke="rgba(186, 230, 253, 0.16)" stroke-width="1" />` +
          `<text x="${padLeft - 10}" y="${y + 4}" text-anchor="end" fill="#CBD5E1" font-size="11" font-family="JetBrains Mono, monospace">${value}</text>` +
          `</g>`
        );
      })
      .join('');

    const targetY = padTop + chartHeight * (1 - Math.min(dailyTarget / yMax, 1));
    const paceSvg =
      dailyTarget > 0
        ? `<g>` +
          `<line x1="${padLeft}" y1="${targetY}" x2="${viewWidth - padRight}" y2="${targetY}" stroke="rgba(56, 189, 248, 0.62)" stroke-width="1.25" stroke-dasharray="4 4" />` +
          `<text x="${viewWidth - padRight}" y="${targetY - 6}" text-anchor="end" fill="#38BDF8" font-size="10" font-family="JetBrains Mono, monospace">${dailyTarget}m pace</text>` +
          `</g>`
        : '';

    const barsSvg = dailySeries
      .map(function (day, idx) {
        const centerX = padLeft + slotWidth * idx + slotWidth / 2;
        const barX = centerX - barWidth / 2;
        const barHeight =
          day.minutes > 0 ? Math.max(6, (day.minutes / yMax) * chartHeight) : 3;
        const barY = padTop + chartHeight - barHeight;
        const isSelected = idx === safeIdx;
        const hitFill = isSelected ? 'rgba(56, 189, 248, 0.11)' : 'transparent';
        const barFill =
          day.minutes === 0
            ? 'rgba(224, 242, 254, 0.16)'
            : isSelected
              ? 'url(#oceanBarActiveGrad)'
              : 'url(#oceanBarGrad)';
        const barOpacity = day.minutes === 0 ? 1 : isSelected ? 1 : 0.84;

        const valueText =
          day.minutes > 0
            ? `<text x="${centerX}" y="${barY - 6}" text-anchor="middle" fill="${isSelected ? '#F8FAFC' : '#CBD5E1'}" font-size="11" font-weight="${isSelected ? '600' : '500'}" font-family="JetBrains Mono, monospace">${day.minutes}</text>`
            : '';

        return (
          `<g class="chart-bar-group" tabindex="0" role="button" data-chart-index="${idx}" aria-label="${escapeHtml(formatDisplayDate(day.date))}: ${day.minutes} active minutes">` +
          `<rect class="bar-hit-bg" x="${padLeft + slotWidth * idx + 4}" y="${padTop}" width="${slotWidth - 8}" height="${chartHeight + padBottom}" rx="10" fill="${hitFill}" />` +
          valueText +
          `<rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="${day.minutes > 0 ? 7 : 1.5}" fill="${barFill}" opacity="${barOpacity}" />` +
          `<text x="${centerX}" y="${padTop + chartHeight + 18}" text-anchor="middle" fill="${day.isToday || isSelected ? '#F8FAFC' : '#CBD5E1'}" font-size="12" font-weight="${day.isToday || isSelected ? '600' : '400'}" font-family="DM Sans, sans-serif">${escapeHtml(day.shortDay)}</text>` +
          `<text x="${centerX}" y="${padTop + chartHeight + 33}" text-anchor="middle" fill="${day.isToday ? '#38BDF8' : 'rgba(203, 213, 225, 0.72)'}" font-size="10" font-weight="${day.isToday ? '600' : '400'}" font-family="JetBrains Mono, monospace">${day.isToday ? 'Today' : escapeHtml(day.dayNumber)}</text>` +
          `</g>`
        );
      })
      .join('');

    dom.chartContainer.innerHTML =
      `<svg viewBox="0 0 ${viewWidth} ${viewHeight}" class="chart-svg" role="img" aria-label="Bar chart showing daily active minutes for the last 7 days">` +
      `<defs>` +
      `<linearGradient id="oceanBarGrad" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0%" stop-color="#2DD4BF" />` +
      `<stop offset="100%" stop-color="#38BDF8" />` +
      `</linearGradient>` +
      `<linearGradient id="oceanBarActiveGrad" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0%" stop-color="#5EEAD4" />` +
      `<stop offset="100%" stop-color="#38BDF8" />` +
      `</linearGradient>` +
      `</defs>` +
      gridSvg +
      paceSvg +
      barsSvg +
      `</svg>`;
  }

  function getAlertIconSvg(alert) {
    if (alert.tone === 'warning') {
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FBBF24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>';
    }
    if (alert.category === 'Consistency') {
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#38BDF8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" /></svg>';
    }
    if (alert.category === 'Weekly Goal') {
      if (alert.tone === 'positive') {
        return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2DD4BF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg>';
      }
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#38BDF8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg>';
    }
    return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2DD4BF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" /></svg>';
  }

  function renderSmartAlerts(alerts) {
    dom.smartAlertsList.innerHTML = alerts
      .map(function (alert) {
        const toneClass =
          alert.tone === 'warning'
            ? 'accent-gold'
            : alert.tone === 'positive'
              ? 'accent-teal'
              : 'accent-cyan';
        const statusText =
          alert.tone === 'warning'
            ? 'Action needed'
            : alert.tone === 'positive'
              ? 'On track'
              : 'Pacing note';

        return (
          `<li class="alert-item">` +
          `<div class="alert-row">` +
          `<div class="alert-icon-box">${getAlertIconSvg(alert)}</div>` +
          `<div class="alert-body">` +
          `<div class="alert-meta">` +
          `<span class="alert-category ${toneClass}">${escapeHtml(alert.category)}</span>` +
          `<span aria-hidden="true" class="sep">·</span>` +
          `<span class="alert-status">${escapeHtml(statusText)}</span>` +
          `</div>` +
          `<h3 class="alert-title">${escapeHtml(alert.title)}</h3>` +
          `<p class="alert-detail">${escapeHtml(alert.detail)}</p>` +
          `</div>` +
          `</div>` +
          `</li>`
        );
      })
      .join('');
  }

  function renderHistory(filteredEntries) {
    const totalCount = state.entries.length;
    const hasActiveFilters =
      state.searchQuery.trim().length > 0 ||
      state.energyFilter !== 'all' ||
      state.dateRange !== 'all';

    dom.historyCountMeta.innerHTML =
      `Sorted newest date first` +
      `<span aria-hidden="true" class="sep">·</span>` +
      `<strong class="mono">${filteredEntries.length}</strong> of ` +
      `<strong class="mono">${totalCount}</strong> ${totalCount === 1 ? 'entry' : 'entries'}`;

    dom.clearFiltersBtn.classList.toggle('hidden', !hasActiveFilters);
    dom.clearSearchBtn.classList.toggle('hidden', state.searchQuery.length === 0);

    // Sync filter button active visuals
    dom.rangeButtons.forEach(function (btn) {
      const isActive = btn.getAttribute('data-range') === state.dateRange;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    dom.energyFilterButtons.forEach(function (btn) {
      const val = btn.getAttribute('data-energy-filter');
      const isActive =
        (val === 'all' && state.energyFilter === 'all') ||
        (val !== 'all' && Number(val) === state.energyFilter);
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    if (totalCount === 0) {
      dom.historyContent.innerHTML =
        `<div class="empty-state">` +
        `<p class="empty-title">No activities saved yet</p>` +
        `<p class="empty-desc">Use the Log Activity card to record your first session, or load the starter dataset to explore the dashboard.</p>` +
        `<button type="button" class="empty-action-btn secondary" data-action="reset-sample">` +
        `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg>` +
        `<span>Restore Sample Data</span>` +
        `</button>` +
        `</div>`;
      return;
    }

    if (filteredEntries.length === 0) {
      dom.historyContent.innerHTML =
        `<div class="empty-state">` +
        `<p class="empty-title">No matching entries</p>` +
        `<p class="empty-desc">No saved activities match your current search or filter settings.</p>` +
        `<button type="button" class="empty-action-btn primary" data-action="clear-filters">` +
        `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>` +
        `<span>Clear All Filters</span>` +
        `</button>` +
        `</div>`;
      return;
    }

    const itemsHtml = filteredEntries
      .map(function (entry) {
        const isEditing = state.editingId === entry.id;
        const energyText = ENERGY_LABELS[entry.energy] || '';
        const noteHtml = entry.note
          ? `<p class="history-note">${escapeHtml(entry.note)}</p>`
          : '';

        return (
          `<li class="history-item${isEditing ? ' is-editing' : ''}">` +
          `<div class="history-item-layout">` +
          `<div class="history-item-main">` +
          `<div class="history-title-row">` +
          `<h3 class="history-activity-name">${escapeHtml(entry.activity)}</h3>` +
          (isEditing ? `<span class="editing-indicator">Editing</span>` : '') +
          `</div>` +
          `<div class="history-meta-line">` +
          `<time datetime="${escapeHtml(entry.date)}" class="history-date mono">${escapeHtml(formatDisplayDate(entry.date))}</time>` +
          `<span aria-hidden="true" class="sep">·</span>` +
          `<span class="history-minutes mono">${entry.minutes} min</span>` +
          `<span aria-hidden="true" class="sep">·</span>` +
          `<span>Energy <span class="history-energy mono">${entry.energy}/5</span> (${escapeHtml(energyText)})</span>` +
          `</div>` +
          noteHtml +
          `</div>` +
          `<div class="history-item-actions">` +
          `<button type="button" class="row-action-btn edit-btn" data-edit-id="${escapeHtml(entry.id)}" aria-label="Edit ${escapeHtml(entry.activity)} on ${escapeHtml(entry.date)}">` +
          `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" /></svg>` +
          `<span>Edit</span>` +
          `</button>` +
          `<button type="button" class="row-action-btn delete-btn" data-delete-id="${escapeHtml(entry.id)}" aria-label="Delete ${escapeHtml(entry.activity)} on ${escapeHtml(entry.date)}">` +
          `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /><line x1="10" x2="10" y1="11" y2="17" /><line x1="14" x2="14" y1="11" y2="17" /></svg>` +
          `<span>Delete</span>` +
          `</button>` +
          `</div>` +
          `</div>` +
          `</li>`
        );
      })
      .join('');

    dom.historyContent.innerHTML = `<ul class="history-list">${itemsHtml}</ul>`;
  }

  function syncFormModeUI() {
    const isEditing = state.editingId !== null;
    dom.formCard.classList.toggle('is-editing', isEditing);
    dom.formCard.setAttribute(
      'aria-label',
      isEditing ? 'Edit saved activity' : 'Add a new activity'
    );
    dom.formHeading.textContent = isEditing ? 'Edit Activity' : 'Log Activity';
    dom.formSubheading.textContent = isEditing
      ? 'Update the selected session below and save your changes.'
      : 'Record movement to update your 7-day stats and alerts immediately.';
    dom.cancelEditTopBtn.classList.toggle('hidden', !isEditing);
    dom.cancelEditBtn.classList.toggle('hidden', !isEditing);
    dom.submitIconAdd.classList.toggle('hidden', isEditing);
    dom.submitIconSave.classList.toggle('hidden', !isEditing);
    dom.submitEntryLabel.textContent = isEditing ? 'Save Changes' : 'Add Entry';
  }

  function syncEnergyUI() {
    dom.energySelectedLabel.textContent = `${state.selectedEnergy}/5 · ${ENERGY_LABELS[state.selectedEnergy]}`;
    dom.energyButtons.forEach(function (btn) {
      const level = Number(btn.getAttribute('data-energy'));
      const active = level === state.selectedEnergy;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  function syncPresetUI() {
    const currentVal = dom.entryActivity.value.trim().toLowerCase();
    dom.presetButtons.forEach(function (btn) {
      const preset = (btn.getAttribute('data-preset') || '').toLowerCase();
      btn.classList.toggle('is-selected', currentVal === preset && currentVal !== '');
    });
  }

  function setFieldError(inputEl, errorEl, message) {
    if (message) {
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
      if (inputEl) {
        inputEl.setAttribute('aria-invalid', 'true');
        inputEl.setAttribute('aria-describedby', errorEl.id);
      }
    } else {
      errorEl.textContent = '';
      errorEl.classList.add('hidden');
      if (inputEl) {
        inputEl.removeAttribute('aria-invalid');
        inputEl.removeAttribute('aria-describedby');
      }
    }
  }

  function clearAllFormErrors() {
    setFieldError(dom.entryDate, dom.entryDateError, '');
    setFieldError(dom.entryActivity, dom.entryActivityError, '');
    setFieldError(dom.entryMinutes, dom.entryMinutesError, '');
    setFieldError(null, dom.entryEnergyError, '');
  }

  function resetFormToCreateMode() {
    state.editingId = null;
    state.selectedEnergy = 4;
    dom.entryDate.value = getTodayDateString();
    dom.entryActivity.value = '';
    dom.entryMinutes.value = '';
    dom.entryNote.value = '';
    clearAllFormErrors();
    syncFormModeUI();
    syncEnergyUI();
    syncPresetUI();
  }

  function renderAll() {
    const dailySeries = buildLast7DaysSeries(state.entries);
    const weeklyStats = computeWeeklyStats(state.entries, state.weeklyGoal);
    const alerts = computeSmartAlerts(state.entries, weeklyStats, state.weeklyGoal);
    const filteredEntries = filterAndSortEntries();

    renderDashboardMetrics(weeklyStats, dailySeries);
    renderWeeklyChart(dailySeries);
    renderSmartAlerts(alerts);
    renderHistory(filteredEntries);
    updateNavHighlight();
  }

  /* ------------------------------------------------------------------------
     Interactive Handlers (Navigation, Goal, CRUD, Filters, Chart, Reset)
     ------------------------------------------------------------------------ */

  function navigateToSection(sectionId) {
    state.activeNav = sectionId;
    updateNavHighlight();

    if (sectionId === 'home') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    if (sectionId === 'add-entry') {
      dom.entryActivity.focus({ preventScroll: true });
    }
  }

  function openGoalEditor() {
    state.isEditingGoal = true;
    dom.weeklyGoalInput.value = String(state.weeklyGoal);
    dom.goalEditFeedback.textContent = 'Target active minutes across the last 7 days.';
    dom.goalEditFeedback.classList.remove('is-error');
    dom.goalEditFeedback.removeAttribute('role');
    dom.editGoalBtn.classList.add('hidden');
    dom.goalReadView.classList.add('hidden');
    dom.goalEditForm.classList.remove('hidden');
    dom.weeklyGoalInput.focus();
  }

  function closeGoalEditor() {
    state.isEditingGoal = false;
    dom.editGoalBtn.classList.remove('hidden');
    dom.goalReadView.classList.remove('hidden');
    dom.goalEditForm.classList.add('hidden');
  }

  function startEditEntry(id) {
    const entry = state.entries.find(function (item) {
      return item.id === id;
    });
    if (!entry) return;

    state.editingId = entry.id;
    state.selectedEnergy = entry.energy;
    dom.entryDate.value = entry.date;
    dom.entryActivity.value = entry.activity;
    dom.entryMinutes.value = String(entry.minutes);
    dom.entryNote.value = entry.note;
    clearAllFormErrors();
    syncFormModeUI();
    syncEnergyUI();
    syncPresetUI();
    renderAll();

    state.activeNav = 'add-entry';
    updateNavHighlight();
    dom.formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function deleteEntry(id) {
    const target = state.entries.find(function (item) {
      return item.id === id;
    });
    state.entries = state.entries.filter(function (item) {
      return item.id !== id;
    });
    persistEntries();

    if (state.editingId === id) {
      resetFormToCreateMode();
    }

    renderAll();
    if (target) {
      flashStatus(`Deleted "${target.activity}".`);
    }
  }

  function clearFilters() {
    state.searchQuery = '';
    state.energyFilter = 'all';
    state.dateRange = 'all';
    dom.searchInput.value = '';
    renderAll();
  }

  function resetSampleData() {
    state.entries = createSampleEntries();
    state.weeklyGoal = DEFAULT_WEEKLY_GOAL;
    state.searchQuery = '';
    state.energyFilter = 'all';
    state.dateRange = 'all';
    state.selectedChartIndex = 6;
    dom.searchInput.value = '';
    persistEntries();
    persistGoal();
    closeGoalEditor();
    resetFormToCreateMode();
    renderAll();
    flashStatus('Sample entries and 150-min weekly goal restored.');
  }

  /* ------------------------------------------------------------------------
     Event Listeners & Scroll-Spy Initialization
     ------------------------------------------------------------------------ */

  function bindEvents() {
    // Sticky Navbar & Brand Home navigation buttons
    dom.navButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const target = btn.getAttribute('data-nav-target');
        if (target) navigateToSection(target);
      });
    });

    // Quick Search
    dom.searchInput.addEventListener('input', function () {
      state.searchQuery = dom.searchInput.value;
      renderAll();
    });

    dom.searchForm.addEventListener('submit', function (e) {
      e.preventDefault();
      navigateToSection('history');
    });

    dom.clearSearchBtn.addEventListener('click', function () {
      state.searchQuery = '';
      dom.searchInput.value = '';
      dom.searchInput.focus();
      renderAll();
    });

    // Editable Weekly Goal
    dom.editGoalBtn.addEventListener('click', openGoalEditor);
    dom.cancelGoalBtn.addEventListener('click', closeGoalEditor);

    dom.weeklyGoalInput.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeGoalEditor();
    });

    dom.weeklyGoalInput.addEventListener('input', function () {
      if (dom.goalEditFeedback.classList.contains('is-error')) {
        dom.goalEditFeedback.textContent = 'Target active minutes across the last 7 days.';
        dom.goalEditFeedback.classList.remove('is-error');
        dom.goalEditFeedback.removeAttribute('role');
      }
    });

    dom.goalEditForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const validation = validateWeeklyGoal(dom.weeklyGoalInput.value);
      if (!validation.valid) {
        dom.goalEditFeedback.textContent = validation.error;
        dom.goalEditFeedback.classList.add('is-error');
        dom.goalEditFeedback.setAttribute('role', 'alert');
        return;
      }
      state.weeklyGoal = validation.value;
      persistGoal();
      closeGoalEditor();
      renderAll();
      flashStatus(`Weekly goal set to ${state.weeklyGoal} min.`);
    });

    // Interactive 7-Day SVG Chart delegation (hover, focus, click, keyboard)
    dom.chartContainer.addEventListener('mouseover', function (e) {
      const group = e.target.closest('[data-chart-index]');
      if (!group) return;
      const idx = Number(group.getAttribute('data-chart-index'));
      if (idx !== state.selectedChartIndex) {
        state.selectedChartIndex = idx;
        renderWeeklyChart(buildLast7DaysSeries(state.entries));
      }
    });

    dom.chartContainer.addEventListener('click', function (e) {
      const group = e.target.closest('[data-chart-index]');
      if (!group) return;
      state.selectedChartIndex = Number(group.getAttribute('data-chart-index'));
      renderWeeklyChart(buildLast7DaysSeries(state.entries));
    });

    dom.chartContainer.addEventListener('focusin', function (e) {
      const group = e.target.closest('[data-chart-index]');
      if (!group) return;
      const idx = Number(group.getAttribute('data-chart-index'));
      if (idx !== state.selectedChartIndex) {
        state.selectedChartIndex = idx;
        renderWeeklyChart(buildLast7DaysSeries(state.entries));
      }
    });

    dom.chartContainer.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const group = e.target.closest('[data-chart-index]');
      if (!group) return;
      e.preventDefault();
      state.selectedChartIndex = Number(group.getAttribute('data-chart-index'));
      renderWeeklyChart(buildLast7DaysSeries(state.entries));
    });

    // Activity Form Inputs & Validation Clearing
    dom.entryDate.addEventListener('input', function () {
      setFieldError(dom.entryDate, dom.entryDateError, '');
    });

    dom.entryActivity.addEventListener('input', function () {
      setFieldError(dom.entryActivity, dom.entryActivityError, '');
      syncPresetUI();
    });

    dom.entryMinutes.addEventListener('input', function () {
      setFieldError(dom.entryMinutes, dom.entryMinutesError, '');
    });

    dom.presetButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        dom.entryActivity.value = btn.getAttribute('data-preset') || '';
        setFieldError(dom.entryActivity, dom.entryActivityError, '');
        syncPresetUI();
        dom.entryActivity.focus();
      });
    });

    dom.energyButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.selectedEnergy = Number(btn.getAttribute('data-energy'));
        setFieldError(null, dom.entryEnergyError, '');
        syncEnergyUI();
      });
    });

    dom.cancelEditTopBtn.addEventListener('click', function () {
      resetFormToCreateMode();
      renderAll();
    });

    dom.cancelEditBtn.addEventListener('click', function () {
      resetFormToCreateMode();
      renderAll();
    });

    dom.activityForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const validation = validateEntryInput(
        dom.entryDate.value,
        dom.entryActivity.value,
        dom.entryMinutes.value,
        state.selectedEnergy
      );

      setFieldError(dom.entryDate, dom.entryDateError, validation.errors.date || '');
      setFieldError(dom.entryActivity, dom.entryActivityError, validation.errors.activity || '');
      setFieldError(dom.entryMinutes, dom.entryMinutesError, validation.errors.minutes || '');
      setFieldError(null, dom.entryEnergyError, validation.errors.energy || '');

      if (!validation.valid) return;

      const trimmedActivity = dom.entryActivity.value.trim();
      const trimmedNote = dom.entryNote.value.trim();

      if (state.editingId) {
        const editId = state.editingId;
        state.entries = sortEntriesNewestFirst(
          state.entries.map(function (entry) {
            if (entry.id !== editId) return entry;
            return {
              id: entry.id,
              date: dom.entryDate.value,
              activity: trimmedActivity,
              minutes: validation.parsedMinutes,
              energy: state.selectedEnergy,
              note: trimmedNote,
              createdAt: entry.createdAt,
            };
          })
        );
        persistEntries();
        resetFormToCreateMode();
        renderAll();
        flashStatus(`Updated "${trimmedActivity}".`);
      } else {
        const nextEntry = {
          id: generateEntryId(),
          date: dom.entryDate.value,
          activity: trimmedActivity,
          minutes: validation.parsedMinutes,
          energy: state.selectedEnergy,
          note: trimmedNote,
          createdAt: Date.now(),
        };
        state.entries = sortEntriesNewestFirst([nextEntry].concat(state.entries));
        persistEntries();
        resetFormToCreateMode();
        renderAll();
        flashStatus(`Logged "${trimmedActivity}" (${nextEntry.minutes} min).`);
      }
    });

    // History Filters, Edit/Delete, and Reset Sample Data
    dom.clearFiltersBtn.addEventListener('click', clearFilters);
    dom.resetSampleBtn.addEventListener('click', resetSampleData);

    dom.rangeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.dateRange = btn.getAttribute('data-range') || 'all';
        renderAll();
      });
    });

    dom.energyFilterButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const val = btn.getAttribute('data-energy-filter');
        state.energyFilter = val === 'all' ? 'all' : Number(val);
        renderAll();
      });
    });

    dom.historyContent.addEventListener('click', function (e) {
      const editBtn = e.target.closest('[data-edit-id]');
      if (editBtn) {
        startEditEntry(editBtn.getAttribute('data-edit-id'));
        return;
      }

      const deleteBtn = e.target.closest('[data-delete-id]');
      if (deleteBtn) {
        deleteEntry(deleteBtn.getAttribute('data-delete-id'));
        return;
      }

      const actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        const action = actionBtn.getAttribute('data-action');
        if (action === 'clear-filters') clearFilters();
        if (action === 'reset-sample') resetSampleData();
      }
    });

    // Cross-tab localStorage synchronization
    window.addEventListener('storage', function (event) {
      if (
        event.key === null ||
        event.key === STORAGE_KEYS.entries ||
        event.key === STORAGE_KEYS.goal ||
        event.key === STORAGE_KEYS.seeded
      ) {
        const hydrated = loadFromStorage();
        state.entries = hydrated.entries;
        state.weeklyGoal = hydrated.weeklyGoal;
        renderAll();
      }
    });
  }

  function initScrollSpy() {
    if (typeof IntersectionObserver === 'undefined') return;
    const elements = WATCHED_SECTIONS.map(function (id) {
      return document.getElementById(id);
    }).filter(Boolean);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      function (observerEntries) {
        const visible = observerEntries
          .filter(function (entry) {
            return entry.isIntersecting;
          })
          .sort(function (a, b) {
            return b.intersectionRatio - a.intersectionRatio;
          });

        if (visible[0] && visible[0].target && visible[0].target.id) {
          state.activeNav = visible[0].target.id;
          updateNavHighlight();
        }
      },
      {
        rootMargin: '-22% 0px -55% 0px',
        threshold: [0.15, 0.4, 0.7],
      }
    );

    elements.forEach(function (el) {
      observer.observe(el);
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap Application
     ------------------------------------------------------------------------ */

  function init() {
    const initial = loadFromStorage();
    state.entries = initial.entries;
    state.weeklyGoal = initial.weeklyGoal;

    resetFormToCreateMode();
    bindEvents();
    renderAll();
    initScrollSpy();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
