(function () {
  'use strict';

  // Clients sign in without an email, so the Users table hides the Email column.
  // Set to true to show it again (also add <th>Email</th> right after User ID in dashboard.html).
  const SHOW_EMAIL_COLUMN = false;
  const USERS_COLUMN_COUNT = SHOW_EMAIL_COLUMN ? 8 : 7;

  const API = '';
  const token = localStorage.getItem('admin_token');
  let currentPage = 'overview';
  let userPage = 1;
  let jobPage = 1;
  let debounceTimer;

  const PAGE_TITLES = {
    overview: 'Overview',
    system: 'System',
    finance: 'Finance',
    growth: 'Growth',
    'review-access': 'Review access',
    cancellations: 'Cancellations',
    users: 'Users',
    jobs: 'Jobs',
    styles: 'Styles',
    queue: 'Queue',
    moderation: 'Moderation',
    security: 'Security',
  };

  const LOADERS = {
    overview: loadOverview,
    system: loadSystem,
    finance: loadFinance,
    growth: loadGrowth,
    'review-access': loadReviewAccess,
    cancellations: loadCancellations,
    users: function () {
      loadUsers();
      loadUserCountries();
    },
    jobs: loadJobs,
    styles: loadStyles,
    queue: loadQueue,
    moderation: loadModeration,
    security: loadSecurity,
  };

  let currency = localStorage.getItem('admin_currency') || 'USD';
  let usdToKes = 130;
  let fxAsOf = '';
  let fxSource = '';
  let lastFinanceData = null;
  let lastGrowthData = null;
  let lastOverviewStats = null;
  let lastOverviewQueue = null;
  let lastQueueData = null;
  let lastRuntime = null;
  let lastJobDetail = null;
  let jobFilterTimer;

  function fmtMoney(usd, decimals) {
    const n = Number(usd) || 0;
    const d = decimals == null ? 2 : decimals;
    if (currency === 'KES') {
      const kes = n * usdToKes;
      const rounded = d === 0 ? Math.round(kes) : kes;
      return (
        'KSh ' +
        rounded.toLocaleString(undefined, {
          minimumFractionDigits: d === 0 ? 0 : Math.min(d, 2),
          maximumFractionDigits: d === 0 ? 0 : Math.min(d, 2),
        })
      );
    }
    return (
      '$' +
      n.toLocaleString(undefined, {
        minimumFractionDigits: Math.min(d, 2),
        maximumFractionDigits: Math.min(d, 2),
      })
    );
  }

  function fmtMoneySigned(usd, decimals) {
    const n = Number(usd) || 0;
    if (n < 0) return '-' + fmtMoney(Math.abs(n), decimals);
    return fmtMoney(n, decimals);
  }

  function applyTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('admin_theme', next);
    document.querySelectorAll('#theme-toggle [data-theme-choice]').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.themeChoice === next);
    });
  }

  function updateCurrencyToggleUi() {
    document.querySelectorAll('#currency-toggle [data-currency]').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.currency === currency);
    });
  }

  function updateFxLabel() {
    const el = document.getElementById('fx-rate-label');
    if (!el) return;
    if (currency === 'KES') {
      const src = fxSource === 'fallback' ? 'est.' : fxAsOf || 'live';
      el.textContent = '1 USD = ' + usdToKes.toLocaleString() + ' KES (' + src + ')';
    } else {
      el.textContent = '';
    }
  }

  async function loadExchangeRate() {
    try {
      const d = await apiFetch('/api/admin?resource=exchange-rate');
      if (d.ok && d.usdToKes) {
        usdToKes = Number(d.usdToKes);
        fxAsOf = d.asOf || '';
        fxSource = d.source || '';
      }
    } catch (e) {
      console.warn('[admin] exchange rate fetch failed', e);
    }
    updateFxLabel();
  }

  function setCurrency(next) {
    if (next !== 'USD' && next !== 'KES') return;
    currency = next;
    localStorage.setItem('admin_currency', currency);
    updateCurrencyToggleUi();
    updateFxLabel();
    refreshMoneyDisplays();
  }

  function refreshMoneyDisplays() {
    if (lastOverviewStats) {
      renderOverviewMoney(lastOverviewStats);
      refreshOverviewAlerts();
    }
    if (lastFinanceData) renderFinance(lastFinanceData);
    if (lastGrowthData) renderGrowth(lastGrowthData);
    if (lastQueueData) renderQueueMoney(lastQueueData);
    if (lastRuntime) renderSystem(lastRuntime);
    if (lastJobDetail) renderJobPanel(lastJobDetail);
  }

  // ── Auth ────────────────────────────────────────────────────────────────────
  if (!token) {
    window.location.href = '/admin/login';
    return;
  }

  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    if (payload.exp * 1000 < Date.now()) logout();
  } catch (e) {
    logout();
    return;
  }

  function logout() {
    localStorage.removeItem('admin_token');
    window.location.href = '/admin/login';
  }

  async function apiFetch(path, opts) {
    const r = await fetch(API + path, {
      ...opts,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...(opts && opts.headers ? opts.headers : {}),
      },
    });
    if (r.status === 401) {
      logout();
      throw new Error('Unauthorized');
    }
    return r.json();
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  function showPage(name) {
    if (!PAGE_TITLES[name]) return;

    document.querySelectorAll('.page').forEach(function (p) {
      p.classList.remove('active');
    });
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.classList.remove('active');
    });

    const pageEl = document.getElementById('page-' + name);
    const navEl = document.querySelector('.nav-item[data-page="' + name + '"]');
    if (pageEl) pageEl.classList.add('active');
    if (navEl) navEl.classList.add('active');

    const titleEl = document.getElementById('pageTitle');
    if (titleEl) titleEl.textContent = PAGE_TITLES[name];

    currentPage = name;
    const loader = LOADERS[name];
    if (loader) loader();
  }

  function setRefreshed() {
    const el = document.getElementById('lastRefresh');
    if (el) el.textContent = 'Updated ' + new Date().toLocaleTimeString();
  }

  function renderAlerts(containerId, alerts) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (!alerts.length) {
      el.innerHTML = '';
      return;
    }
    el.innerHTML = alerts
      .map(function (a) {
        return (
          '<div class="alert alert-' +
          a.kind +
          '">' +
          '<div><div class="alert-title">' +
          esc(a.title) +
          '</div>' +
          (a.body ? '<div class="alert-body">' + esc(a.body) + '</div>' : '') +
          '</div></div>'
        );
      })
      .join('');
  }

  function setCapBar(el, pct) {
    if (!el) return;
    const scale = Math.min(Math.max(pct / 100, 0), 1);
    el.style.transform = 'scaleX(' + scale + ')';
    el.classList.remove('warn', 'danger');
    if (pct >= 90) el.classList.add('danger');
    else if (pct >= 75) el.classList.add('warn');
  }

  // ── Overview ────────────────────────────────────────────────────────────────
  async function loadOverview() {
    try {
      const [stats, queue] = await Promise.all([
        apiFetch('/api/admin?resource=stats'),
        apiFetch('/api/admin?resource=queue-stats'),
      ]);

      if (!stats.ok) return;

      lastOverviewStats = stats;
      lastOverviewQueue = queue.ok ? queue : null;

      const active = (stats.users.byTier || [])
        .filter(function (r) {
          return r.subscription_status === 'active';
        })
        .reduce(function (s, r) {
          return s + r.count;
        }, 0);

      setText('ov-users', stats.users.total.toLocaleString());
      setText('ov-new-today', stats.users.newToday.toLocaleString());
      setText('ov-new-week', stats.users.newThisWeek.toLocaleString());
      setText('ov-active', active.toLocaleString());
      renderOverviewMoney(stats);
      setText('ov-jobs-today', stats.jobs.today.toLocaleString());
      setText('ov-infringements', String(stats.moderation.totalInfringements));
      setText('ov-banned', String(stats.users.banned));

      const tierBody = document.getElementById('tier-table');
      if (tierBody) {
        tierBody.innerHTML =
          (stats.users.byTier || [])
            .map(function (r) {
              return (
                '<tr><td>' +
                tierLabel(r.subscription_tier) +
                '</td><td>' +
                statusLabel(r.subscription_status) +
                '</td><td><strong>' +
                r.count +
                '</strong></td></tr>'
              );
            })
            .join('') || '<tr><td colspan="3" class="empty">No data</td></tr>';
      }

      const trendBody = document.getElementById('jobs-trend');
      if (trendBody) {
        trendBody.innerHTML =
          (stats.jobs.last7Days || [])
            .map(function (r) {
              return (
                '<tr><td>' +
                r.date +
                '</td><td><span class="badge badge-green">' +
                r.completed +
                '</span></td><td><span class="badge badge-red">' +
                r.failed +
                '</span></td></tr>'
              );
            })
            .join('') || '<tr><td colspan="3" class="empty">No data</td></tr>';
      }

      refreshOverviewAlerts();
      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  function renderOverviewMoney(stats) {
    setText('ov-mrr', fmtMoney(stats.revenue.mrrEstimateUsd, 0));
  }

  function refreshOverviewAlerts() {
    if (!lastOverviewStats) return;
    const queue = lastOverviewQueue;
    const failed7d = (lastOverviewStats.jobs.last7Days || []).reduce(function (s, r) {
      return s + (r.failed || 0);
    }, 0);

    const badge = document.getElementById('ov-system-badge');
    var alerts = [];

    if (queue) {
      const pending = queue.queue.pending;
      const pct = queue.today.costPercent;
      setText('ov-system-pending', String(pending));
      setText(
        'ov-system-cap',
        pct + '% · ' + fmtMoney(queue.today.costUsd, 2) + ' / ' + fmtMoney(queue.today.costCap, 2)
      );

      if (queue.queue.isPaused) {
        setText('ov-system-queue', 'Paused');
        if (badge) {
          badge.className = 'badge badge-red';
          badge.textContent = 'Paused';
        }
        alerts.push({
          kind: 'danger',
          title:
            queue.queue.pauseKind === 'billing'
              ? 'Queue paused — Replicate credits'
              : 'Queue paused',
          body:
            (queue.queue.pauseReason || 'Daily cost cap threshold reached.') +
            (queue.queue.canResumeBilling
              ? ' Top up Replicate, then Resume on the Queue page.'
              : ''),
        });
      } else if (pct >= 80) {
        setText('ov-system-queue', 'Active');
        if (badge) {
          badge.className = 'badge badge-amber';
          badge.textContent = 'Cap high';
        }
        alerts.push({
          kind: 'warn',
          title: 'Cost cap at ' + pct + '%',
          body:
            'Today: ' +
            fmtMoney(queue.today.costUsd, 2) +
            ' of ' +
            fmtMoney(queue.today.costCap, 2),
        });
      } else {
        setText('ov-system-queue', 'Active');
        if (badge) {
          badge.className = 'badge badge-green';
          badge.textContent = 'Operational';
        }
      }
    } else {
      setText('ov-system-queue', '—');
      setText('ov-system-pending', '—');
      setText('ov-system-cap', '—');
      if (badge) {
        badge.className = 'badge badge-gray';
        badge.textContent = 'Unknown';
      }
    }

    setText('ov-system-failed', String(failed7d));
    renderAlerts('overview-alerts', alerts);
  }

  function fmtPct(n, decimals) {
    const v = Number(n) || 0;
    const d = decimals == null ? 1 : decimals;
    return v.toFixed(d) + '%';
  }

  function fmtMonth(iso) {
    if (!iso) return '—';
    const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
    if (isNaN(d.getTime())) return iso.slice(0, 7);
    return d.toLocaleString(undefined, { month: 'short', year: 'numeric' });
  }

  // ── Growth ────────────────────────────────────────────────────────────────
  async function loadGrowth() {
    try {
      const d = await apiFetch('/api/admin?resource=growth');
      if (!d.ok) return;

      if (d.meta && d.meta.exchange && d.meta.exchange.usdToKes) {
        usdToKes = Number(d.meta.exchange.usdToKes);
        fxAsOf = d.meta.exchange.asOf || '';
        fxSource = d.meta.exchange.source || '';
        updateFxLabel();
      }

      lastGrowthData = d;
      renderGrowth(d);
      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  function renderGrowth(d) {
    const s = d.snapshot || {};
    setText('gr-mau', String(s.mau ?? '—'));
    setText('gr-total', String(s.totalUsers ?? '—'));
    setText('gr-mrr', fmtMoney(s.mrrUsd, 0));
    setText('gr-arr', fmtMoney(s.arrUsd, 0));
    setText('gr-churn', fmtPct(s.churnRatePercent, 1));

    setText(
      'gr-mau-hint',
      s.mauPercentOfTotal != null
        ? s.mauPercentOfTotal + '% of total users generated this month'
        : 'Users with ≥1 generation this month'
    );
    setText('gr-mrr-hint', (s.activePaidSubs || 0) + ' active paid subscriptions');
    setText(
      'gr-churn-hint',
      d.churn && d.churn.ratePercentLastMonth != null
        ? 'Last month: ' + fmtPct(d.churn.ratePercentLastMonth, 1)
        : 'Paid subs lost this month'
    );

    setText('gr-active-paid', String(s.activePaidSubs ?? '—'));
    setText('gr-new-users', String(s.newUsersMtd ?? '—'));
    setText('gr-new-paid', String(s.newPaidSubsMtd ?? '—'));
    setText('gr-churned', String(s.churnedSubsMtd ?? '—'));

    const totalUsers = Number(s.totalUsers) || 0;
    const mauRows = (d.trends && d.trends.mauByMonth) || [];
    const mauEl = document.getElementById('gr-mau-trend');
    if (mauEl) {
      mauEl.innerHTML =
        mauRows
          .map(function (r) {
            const pct = totalUsers > 0 ? ((Number(r.mau) / totalUsers) * 100).toFixed(1) : '0.0';
            return (
              '<tr><td>' +
              fmtMonth(r.month) +
              '</td><td><strong>' +
              r.mau +
              '</strong></td><td>' +
              pct +
              '%</td></tr>'
            );
          })
          .join('') || '<tr><td colspan="3" class="empty">No MAU data yet</td></tr>';
    }

    const signupEl = document.getElementById('gr-signup-trend');
    if (signupEl) {
      const signups = (d.trends && d.trends.newUsersByMonth) || [];
      signupEl.innerHTML =
        signups
          .map(function (r) {
            return (
              '<tr><td>' +
              fmtMonth(r.month) +
              '</td><td><strong>' +
              r.new_users +
              '</strong></td></tr>'
            );
          })
          .join('') || '<tr><td colspan="2" class="empty">No signup data yet</td></tr>';
    }

    const churnEl = document.getElementById('gr-churn-trend');
    if (churnEl) {
      const churnRows = (d.trends && d.trends.churnByMonth) || [];
      churnEl.innerHTML =
        churnRows
          .map(function (r) {
            return (
              '<tr><td>' +
              fmtMonth(r.month) +
              '</td><td><strong>' +
              r.churned +
              '</strong></td></tr>'
            );
          })
          .join('') || '<tr><td colspan="2" class="empty">No churn history yet</td></tr>';
    }

    const tierEl = document.getElementById('gr-tier-table');
    if (tierEl) {
      const tiers = (d.revenue && d.revenue.activeByTier) || [];
      tierEl.innerHTML =
        tiers
          .map(function (r) {
            return (
              '<tr><td>' +
              tierLabel(r.tier) +
              '</td><td>' +
              r.count +
              '</td><td>' +
              fmtMoney(r.unitPriceUsd, 0) +
              '</td><td><strong>' +
              fmtMoney(r.subtotalUsd, 0) +
              '</strong></td></tr>'
            );
          })
          .join('') || '<tr><td colspan="4" class="empty">No active paid subs</td></tr>';
    }

    setText('gr-disclaimer', d.meta && d.meta.disclaimer ? d.meta.disclaimer : '');
  }

  // ── Finance ───────────────────────────────────────────────────────────────
  async function loadFinance() {
    try {
      const d = await apiFetch('/api/admin?resource=finance');
      if (!d.ok) return;

      if (d.meta && d.meta.exchange && d.meta.exchange.usdToKes) {
        usdToKes = Number(d.meta.exchange.usdToKes);
        fxAsOf = d.meta.exchange.asOf || '';
        fxSource = d.meta.exchange.source || '';
        updateFxLabel();
      }

      lastFinanceData = d;
      renderFinance(d);
      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  function renderFinance(d) {
      const gens = d.generations && d.generations.monthToDate ? d.generations.monthToDate : {};
      setText('fin-gens-total', String(gens.total ?? '—'));
      setText('fin-gens-done', String(gens.completed ?? '—'));
      setText('fin-gens-failed', String(gens.failed ?? '—'));
      const trialCost =
        d.generations && d.generations.trial ? d.generations.trial.costMtdUsd : 0;
      setText('fin-trial-cost', fmtMoney(trialCost, 2));
      setText('fin-store', fmtMoney(d.revenue.storeCashMtdUsd || 0, 2));
      setText('fin-store-net', fmtMoney(d.revenue.storeNetEstimateUsd || 0, 2));

      setText('fin-mrr', fmtMoney(d.revenue.mrrEstimateUsd, 0));
      setText('fin-cost-mtd', fmtMoney(d.costs.monthToDateUsd, 2));
      setText('fin-net', fmtMoneySigned(d.margin.estimatedNetUsd, 2));
      setText(
        'fin-subs-hint',
        d.revenue.totalActiveSubs + ' active paid subscriptions'
      );

      const econTable = document.getElementById('fin-economics-table');
      if (econTable) {
        const rows = (d.generations && d.generations.byUserTier) || [];
        econTable.innerHTML =
          rows
            .map(function (r) {
              const isUnpaid = r.tier === 'trial';
              return (
                '<tr class="' +
                (isUnpaid ? 'row-trial' : '') +
                '"><td>' +
                tierLabel(r.tier) +
                '</td><td>' +
                (r.activeSubs || '—') +
                '</td><td>' +
                fmtMoney(r.revenueMrrUsd, 0) +
                '</td><td>' +
                r.generationsMtd +
                (r.failedMtd ? ' <span style="color:var(--muted);font-size:12px">(' + r.failedMtd + ' failed)</span>' : '') +
                '</td><td><strong>' +
                fmtMoney(r.costMtdUsd, 2) +
                '</strong></td></tr>'
              );
            })
            .join('') ||
          '<tr><td colspan="5" class="empty">No generation data this month</td></tr>';
      }

      const modelTable = document.getElementById('fin-model-table');
      if (modelTable) {
        const models = (d.generations && d.generations.byModel) || [];
        modelTable.innerHTML =
          models
            .map(function (m) {
              return (
                '<tr><td>' +
                esc(m.label || m.model) +
                '</td><td>' +
                m.completed +
                '</td><td>' +
                m.failed +
                '</td><td>' +
                (m.unitCostUsd != null ? fmtMoney(m.unitCostUsd, 3) : '—') +
                '</td><td><strong>' +
                fmtMoney(m.costUsd, 2) +
                '</strong></td></tr>'
              );
            })
            .join('') ||
          '<tr><td colspan="5" class="empty">No model cost data this month</td></tr>';
      }

      const modelNote = document.getElementById('fin-model-note');
      if (modelNote && d.meta && d.meta.modelCosts) {
        const costs = d.meta.modelCosts;
        modelNote.textContent =
          'Unit rates: Flux / Seedream ' +
          fmtMoney(costs['black-forest-labs/flux-kontext-pro'] || costs.default || 0.04, 3) +
          ' · Nano Banana ' +
          fmtMoney(costs['google/nano-banana'] || 0.039, 3) +
          ' · Nano Banana 2 ' +
          fmtMoney(costs['google/nano-banana-2'] || 0.067, 3) +
          ' · failed jobs $0';
      }

      const today = d.costs.today;
      setText('fin-today-cost', fmtMoney(today.costUsd, 2) + ' spent today');
      setText('fin-today-cap', today.capUsd > 0 ? 'Cap ' + fmtMoney(today.capUsd, 2) : 'No cap');

      const capBadge = document.getElementById('fin-cap-badge');
      if (capBadge) {
        if (today.queuePaused) {
          capBadge.className = 'badge badge-red';
          capBadge.textContent = 'Paused';
        } else if (!(today.capUsd > 0)) {
          capBadge.className = 'badge badge-green';
          capBadge.textContent = 'No cap';
        } else {
          capBadge.className = 'badge badge-green';
          capBadge.textContent = today.capPercent + '% used';
        }
      }
      setCapBar(document.getElementById('fin-cap-bar'), today.capUsd > 0 ? today.capPercent : 0);

      const revTable = document.getElementById('fin-revenue-table');
      if (revTable) {
        revTable.innerHTML =
          (d.revenue.activeByTier || [])
            .map(function (r) {
              return (
                '<tr><td>' +
                tierLabel(r.tier) +
                '</td><td>' +
                r.count +
                '</td><td>' +
                fmtMoney(r.unitPriceUsd, 0) +
                '</td><td><strong>' +
                fmtMoney(r.subtotalUsd, 0) +
                '</strong></td></tr>'
              );
            })
            .join('') || '<tr><td colspan="4" class="empty">No active paid subs</td></tr>';
      }

      renderSpendTable('fin-spend-7', d.costs.last7.daily);
      setText(
        'fin-7-total',
        '7d total: ' +
          fmtMoney(d.costs.last7.total, 2) +
          ' · avg ' +
          fmtMoney(d.costs.last7.average, 2) +
          '/day'
      );

      renderSpendTable('fin-spend-30', d.costs.last30.daily);
      const hint = document.getElementById('fin-net-hint');
      if (hint) {
        hint.textContent =
          currency === 'KES'
            ? 'MRR minus month-to-date costs · ' + usdToKes.toLocaleString() + ' KES per USD'
            : 'MRR minus month-to-date costs';
      }
      setText(
        'fin-30-total',
        '30d total: ' +
          fmtMoney(d.costs.last30.total, 2) +
          ' · avg ' +
          fmtMoney(d.costs.last30.average, 2) +
          '/day · ' +
          (d.meta && d.meta.disclaimer ? d.meta.disclaimer : '')
      );
  }

  function renderSpendTable(id, rows) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML =
      (rows || [])
        .map(function (r) {
          return (
            '<tr><td>' +
            r.date +
            '</td><td>' +
            fmtMoney(r.cost, 2) +
            '</td><td>' +
            r.jobs +
            '</td></tr>'
          );
        })
        .join('') || '<tr><td colspan="3" class="empty">No spend data</td></tr>';
  }

  // ── Users ─────────────────────────────────────────────────────────────────
  function debounceLoadUsers() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      userPage = 1;
      loadUsers();
    }, 350);
  }

  function setUsersCount(d, status, tier) {
    const el = document.getElementById('users-count');
    if (!el) return;
    const total = d && d.ok ? Number(d.total) || 0 : 0;
    const page = d && d.ok ? Number(d.page) || 1 : 1;
    const limit = d && d.ok ? Number(d.limit) || 20 : 20;
    const from = total === 0 ? 0 : (page - 1) * limit + 1;
    const to = Math.min(page * limit, total);
    const range =
      total === 0
        ? '0 of 0'
        : from + ' to ' + to + ' of ' + total.toLocaleString();
    const parts = [];
    if (status) parts.push(statusLabel(status));
    if (tier) parts.push(tierLabel(tier));
    el.textContent = range + (parts.length ? ' · ' + parts.join(' · ') : '');
  }

  async function loadUsers() {
    const search = document.getElementById('user-search').value.trim();
    const tier = document.getElementById('user-tier').value;
    const status = document.getElementById('user-status').value;
    const qs = new URLSearchParams({ page: String(userPage), limit: '20' });
    if (search) qs.set('search', search);
    if (tier) qs.set('tier', tier);
    if (status) qs.set('status', status);

    document.getElementById('users-table').innerHTML =
      '<tr><td colspan="' + USERS_COLUMN_COUNT + '" class="empty"><span class="spinner"></span></td></tr>';

    try {
      const d = await apiFetch('/api/admin?resource=users&' + qs);
      const tbody = document.getElementById('users-table');
      setUsersCount(d, status, tier);
      if (!d.ok || !d.users.length) {
        tbody.innerHTML = '<tr><td colspan="' + USERS_COLUMN_COUNT + '" class="empty">No users found</td></tr>';
        document.getElementById('users-pagination').innerHTML = '';
        return;
      }
      tbody.innerHTML = d.users
        .map(function (u) {
          return (
            '<tr>' +
            '<td>' +
            idLine(u.id, u.revenuecat_user_id ? copyBtn(u.revenuecat_user_id, 'RC') : '') +
            '</td>' +
            (SHOW_EMAIL_COLUMN
              ? '<td>' + (u.email || '<span style="color:var(--muted)">—</span>') + '</td>'
              : '') +
            '<td>' + countryCell(u.country_code) + '</td>' +
            '<td><span class="badge ' +
            planBadgeClass(u) +
            '">' +
            planLabel(u) +
            '</span></td>' +
            '<td><span class="badge ' +
            userStatusBadgeClass(u) +
            '">' +
            userStatusLabel(u) +
            '</span></td>' +
            '<td>' +
            u.usage_this_month +
            '</td>' +
            '<td>' +
            fmtDate(u.created_at) +
            '</td>' +
            '<td><button class="btn btn-ghost btn-sm" type="button" data-user="' +
            u.id +
            '">View</button></td>' +
            '</tr>'
          );
        })
        .join('');
      renderPagination('users-pagination', d.page, d.pages, function (p) {
        userPage = p;
        loadUsers();
      });
      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  // ── Global coverage map (Users page) ──────────────────────────────────────
  // Country shapes live in /admin-assets/world-map.js (generated, loaded on demand).
  let geoMetric = 'users';
  let geoData = null;
  let geoWorld = null;
  let geoWorldPromise = null;

  function loadWorldMapData() {
    if (window.FUNNYFY_WORLD) return Promise.resolve(window.FUNNYFY_WORLD);
    if (!geoWorldPromise) {
      geoWorldPromise = new Promise(function (resolve, reject) {
        const s = document.createElement('script');
        s.src = '/admin-assets/world-map.js?v=20261204a';
        s.onload = function () {
          resolve(window.FUNNYFY_WORLD);
        };
        s.onerror = function () {
          geoWorldPromise = null;
          reject(new Error('Map data failed to load'));
        };
        document.head.appendChild(s);
      });
    }
    return geoWorldPromise;
  }

  async function loadUserCountries() {
    const mapEl = document.getElementById('geo-map');
    if (!mapEl) return;
    try {
      const results = await Promise.all([
        apiFetch('/api/admin?resource=user-countries'),
        loadWorldMapData(),
      ]);
      if (!results[0] || !results[0].ok || !results[1]) throw new Error('Bad response');
      geoData = results[0];
      geoWorld = results[1];
      renderGeo();
    } catch (e) {
      console.error(e);
      if (!geoData) mapEl.innerHTML = '<div class="empty">Could not load the map.</div>';
    }
  }

  function renderGeo() {
    const mapEl = document.getElementById('geo-map');
    const listEl = document.getElementById('geo-list');
    const legendEl = document.getElementById('geo-legend');
    const summaryEl = document.getElementById('geo-summary');
    if (!geoData || !geoWorld || !mapEl) return;

    const metric = geoMetric;
    const label = metric === 'active' ? 'subscribers' : 'users';
    const byCode = {};
    geoData.countries.forEach(function (c) {
      byCode[c.code] = c;
    });
    const ranked = geoData.countries
      .filter(function (c) {
        return c[metric] > 0;
      })
      .sort(function (a, b) {
        return b[metric] - a[metric];
      });
    const max = ranked.length ? ranked[0][metric] : 0;
    // Log scale so one big market does not wash out the small ones.
    function shade(v) {
      return (0.3 + 0.7 * (Math.log(1 + v) / Math.log(1 + max))).toFixed(2);
    }

    const drawn = {};
    let svg =
      '<svg viewBox="0 0 ' + geoWorld.w + ' ' + geoWorld.h +
      '" role="img" aria-label="World map of ' + label + ' by country">';
    let dots = '';
    geoWorld.countries.forEach(function (row) {
      const code = row[0];
      const c = byCode[code];
      const v = c ? c[metric] : 0;
      drawn[code] = true;
      if (v > 0) {
        svg +=
          '<path class="geo-land geo-has" data-geo="' + code + '" style="fill-opacity:' +
          shade(v) + '" d="' + row[2] + '"/>';
        // Tiny countries (Singapore, Malta...) are invisible as shapes, so mark them with a dot.
        if (row[5] < 14) {
          // Radii are set in geoApplyView so dots keep the same size on screen at any zoom.
          dots +=
            '<g data-geo="' + code + '"><circle class="geo-halo" cx="' + row[3] + '" cy="' + row[4] +
            '"/><circle class="geo-dot" cx="' + row[3] + '" cy="' + row[4] + '"/></g>';
        }
      } else {
        svg += '<path class="geo-land" data-geo="' + code + '" d="' + row[2] + '"/>';
      }
    });
    svg += dots + '</svg>';
    mapEl.innerHTML =
      svg +
      '<div class="geo-zoom">' +
      '<button type="button" data-geo-zoom="in" aria-label="Zoom in" title="Zoom in">+</button>' +
      '<button type="button" data-geo-zoom="out" aria-label="Zoom out" title="Zoom out">&minus;</button>' +
      '<button type="button" data-geo-zoom="reset" aria-label="Reset zoom" title="Reset zoom">' +
      '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9"/></svg></button>' +
      '</div>' +
      '<div class="geo-tip" id="geo-tip"></div>';
    geoApplyView();

    const total = ranked.reduce(function (sum, c) {
      return sum + c[metric];
    }, 0);
    const unknown = (geoData.unknown && geoData.unknown[metric]) || 0;
    const offMap = ranked.filter(function (c) {
      return !drawn[c.code];
    });

    if (summaryEl) {
      summaryEl.textContent =
        ranked.length + (ranked.length === 1 ? ' country · ' : ' countries · ') + total + ' ' + label;
    }

    if (listEl) {
      listEl.innerHTML = ranked.length
        ? ranked
            .map(function (c, i) {
              const pct = Math.max(3, Math.round(Math.sqrt(c[metric] / max) * 100));
              return (
                '<li class="geo-row" data-geo="' + esc(c.code) + '">' +
                '<span class="geo-row-rank">' + (i + 1) + '</span>' +
                flagImg(c.code) +
                '<span class="geo-row-name">' + esc(countryName(c.code)) + '</span>' +
                '<span class="geo-row-val">' + c[metric] + '</span>' +
                '<span class="geo-row-bar"><i style="width:' + pct + '%"></i></span>' +
                '</li>'
              );
            })
            .join('')
        : '<li class="empty" style="padding:24px 8px">No ' + label + ' with a known country yet</li>';
    }

    if (legendEl) {
      const notes = ['Log scale', 'Click the map, then scroll or pinch to zoom, drag to pan'];
      if (unknown) notes.push(unknown + ' with no country recorded');
      if (offMap.length) {
        notes.push(
          'Not drawn: ' +
            offMap
              .map(function (c) {
                return esc(c.code);
              })
              .join(', ')
        );
      }
      legendEl.innerHTML =
        '<div class="geo-legend-scale"><span>Fewer</span><span class="geo-ramp"></span><span>More</span></div>' +
        '<div class="geo-note">' + notes.join(' · ') + '</div>';
    }
  }

  // ── Map zoom and pan ───────────────────────────────────────────────────────
  // The view is a window (x, y, w, h) into the map's own coordinate space, applied as the SVG viewBox.
  const GEO_MAX_ZOOM = 10;
  const GEO_BUTTON_STEP = 1.8;
  let geoView = null;
  let geoAnim = 0;

  function geoBase() {
    return { x: 0, y: 0, w: geoWorld.w, h: geoWorld.h };
  }

  function geoClampView(v) {
    const base = geoBase();
    const w = Math.min(base.w, Math.max(base.w / GEO_MAX_ZOOM, v.w));
    const h = (w * base.h) / base.w;
    return {
      x: Math.min(base.w - w, Math.max(0, v.x)),
      y: Math.min(base.h - h, Math.max(0, v.y)),
      w: w,
      h: h,
    };
  }

  function geoApplyView() {
    const mapEl = document.getElementById('geo-map');
    const svg = mapEl && mapEl.querySelector(':scope > svg');
    if (!svg || !geoWorld) return;
    if (!geoView) geoView = geoBase();
    svg.setAttribute(
      'viewBox',
      [geoView.x, geoView.y, geoView.w, geoView.h]
        .map(function (n) {
          return n.toFixed(2);
        })
        .join(' ')
    );
    // Keep the small-country dots the same size on screen at any zoom.
    const k = geoView.w / (svg.getBoundingClientRect().width || 650);
    svg.querySelectorAll('.geo-dot').forEach(function (c) {
      c.setAttribute('r', (3 * k).toFixed(2));
    });
    svg.querySelectorAll('.geo-halo').forEach(function (c) {
      c.setAttribute('r', (6.5 * k).toFixed(2));
    });
    const zoom = geoWorld.w / geoView.w;
    mapEl.classList.toggle('geo-zoomed', zoom > 1.001);
    const zin = mapEl.querySelector('[data-geo-zoom="in"]');
    const zout = mapEl.querySelector('[data-geo-zoom="out"]');
    const zreset = mapEl.querySelector('[data-geo-zoom="reset"]');
    if (zin) zin.disabled = zoom >= GEO_MAX_ZOOM - 0.001;
    if (zout) zout.disabled = zoom <= 1.001;
    if (zreset) zreset.disabled = zoom <= 1.001;
  }

  function geoSetView(target, animate) {
    cancelAnimationFrame(geoAnim);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduce || !geoView) {
      geoView = target;
      geoApplyView();
      return;
    }
    const from = geoView;
    const t0 = performance.now();
    const duration = 220;
    function step(now) {
      const p = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - p, 3);
      geoView = {
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
        w: from.w + (target.w - from.w) * e,
        h: from.h + (target.h - from.h) * e,
      };
      geoApplyView();
      if (p < 1) geoAnim = requestAnimationFrame(step);
    }
    geoAnim = requestAnimationFrame(step);
  }

  // Zoom by `factor` (>1 zooms in) keeping the map point (cx, cy) fixed on screen.
  function geoZoomAt(factor, cx, cy, animate) {
    if (!geoWorld) return;
    const v = geoView || geoBase();
    const nw = Math.min(geoWorld.w, Math.max(geoWorld.w / GEO_MAX_ZOOM, v.w / factor));
    const f = nw / v.w;
    geoSetView(
      geoClampView({ x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f, w: nw }),
      animate
    );
  }

  function geoPointToMap(clientX, clientY) {
    const svg = document.querySelector('#geo-map > svg');
    const v = geoView || geoBase();
    const r = svg.getBoundingClientRect();
    return {
      x: v.x + ((clientX - r.left) / r.width) * v.w,
      y: v.y + ((clientY - r.top) / r.height) * v.h,
    };
  }

  // Zoom in on one country (used when you click it in the ranked list).
  function geoFocus(code) {
    const path = document.querySelector('#geo-map path[data-geo="' + code + '"]');
    if (!path || !geoWorld) return;
    const base = geoBase();
    const bb = path.getBBox();
    const ar = base.w / base.h;
    const w = Math.max(bb.width * 1.8, bb.height * 1.8 * ar, base.w / 6);
    const h = (w * base.h) / base.w;
    geoSetView(
      geoClampView({ x: bb.x + bb.width / 2 - w / 2, y: bb.y + bb.height / 2 - h / 2, w: w }),
      true
    );
  }

  function geoTipHtml(code) {
    const c = geoData
      ? geoData.countries.find(function (x) {
          return x.code === code;
        })
      : null;
    let html = '<div class="geo-tip-name">' + flagImg(code) + esc(countryName(code)) + '</div>';
    if (!c) return html + '<div class="geo-tip-row">No users yet</div>';
    const share = geoData.totalUsers ? Math.round((c.users / geoData.totalUsers) * 1000) / 10 : 0;
    return (
      html +
      '<div class="geo-tip-row"><b>' + c.users + '</b> ' + (c.users === 1 ? 'user' : 'users') + ' · ' + share + '%</div>' +
      '<div class="geo-tip-row"><b>' + c.active + '</b> ' + (c.active === 1 ? 'subscriber' : 'subscribers') + '</div>'
    );
  }

  function geoHighlight(code) {
    document.querySelectorAll('#geo-map .geo-hl').forEach(function (el) {
      el.classList.remove('geo-hl');
    });
    if (!code) return;
    const el = document.querySelector('#geo-map path[data-geo="' + code + '"]');
    if (el) el.classList.add('geo-hl');
  }

  function initGeoMap() {
    const mapEl = document.getElementById('geo-map');
    const listEl = document.getElementById('geo-list');
    const metricToggle = document.getElementById('geo-metric');
    if (!mapEl || !listEl) return;

    function hideTip() {
      const tip = document.getElementById('geo-tip');
      if (tip) {
        tip.classList.remove('show');
        tip.dataset.code = '';
      }
    }

    // Drag to pan (only while zoomed in).
    let drag = null;
    function endDrag(e) {
      if (!drag) return;
      if (e && mapEl.hasPointerCapture && mapEl.hasPointerCapture(drag.id)) {
        mapEl.releasePointerCapture(drag.id);
      }
      drag = null;
      mapEl.classList.remove('geo-dragging');
    }
    mapEl.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !mapEl.classList.contains('geo-zoomed')) return;
      if (e.target.closest('.geo-zoom')) return;
      cancelAnimationFrame(geoAnim);
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, view: Object.assign({}, geoView) };
      mapEl.setPointerCapture(e.pointerId);
      mapEl.classList.add('geo-dragging');
      hideTip();
    });
    mapEl.addEventListener('pointerup', endDrag);
    mapEl.addEventListener('pointercancel', endDrag);

    mapEl.addEventListener('pointermove', function (e) {
      if (drag) {
        const r = mapEl.querySelector(':scope > svg').getBoundingClientRect();
        geoView = geoClampView({
          x: drag.view.x - ((e.clientX - drag.sx) / r.width) * drag.view.w,
          y: drag.view.y - ((e.clientY - drag.sy) / r.height) * drag.view.h,
          w: drag.view.w,
        });
        geoApplyView();
        return;
      }
      const tip = document.getElementById('geo-tip');
      const target = e.target.closest ? e.target.closest('[data-geo]') : null;
      if (!tip || !target) {
        hideTip();
        return;
      }
      const code = target.getAttribute('data-geo');
      if (tip.dataset.code !== code) {
        tip.innerHTML = geoTipHtml(code);
        tip.dataset.code = code;
      }
      tip.classList.add('show');
      const r = mapEl.getBoundingClientRect();
      let x = e.clientX - r.left + 14;
      let y = e.clientY - r.top + 14;
      if (x + tip.offsetWidth > r.width - 4) x = e.clientX - r.left - tip.offsetWidth - 14;
      if (y + tip.offsetHeight > r.height - 4) y = e.clientY - r.top - tip.offsetHeight - 14;
      tip.style.left = Math.max(4, x) + 'px';
      tip.style.top = Math.max(4, y) + 'px';
    });
    mapEl.addEventListener('pointerleave', hideTip);

    // Zoom buttons.
    mapEl.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-geo-zoom]');
      if (!btn || !geoWorld) return;
      const v = geoView || geoBase();
      const cx = v.x + v.w / 2;
      const cy = v.y + v.h / 2;
      const mode = btn.dataset.geoZoom;
      if (mode === 'in') geoZoomAt(GEO_BUTTON_STEP, cx, cy, true);
      else if (mode === 'out') geoZoomAt(1 / GEO_BUTTON_STEP, cx, cy, true);
      else geoSetView(geoBase(), true);
    });

    // Double-click zooms in on that spot.
    mapEl.addEventListener('dblclick', function (e) {
      if (!geoWorld || e.target.closest('.geo-zoom')) return;
      const p = geoPointToMap(e.clientX, e.clientY);
      geoZoomAt(2, p.x, p.y, true);
    });

    // Scroll wheel zooms while the map has focus (click it or tab to it). Trackpad pinch, and
    // Ctrl/⌘ + scroll, always zoom. Otherwise the wheel scrolls the page as usual.
    mapEl.addEventListener(
      'wheel',
      function (e) {
        if (!geoWorld) return;
        const focused = mapEl.contains(document.activeElement);
        if (!(focused || e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        cancelAnimationFrame(geoAnim);
        // Firefox reports wheel steps in lines, not pixels.
        const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        const p = geoPointToMap(e.clientX, e.clientY);
        geoZoomAt(Math.exp(-dy * 0.0025), p.x, p.y, false);
      },
      { passive: false }
    );

    // Keyboard, while the map has focus: + and - zoom, 0 resets, Esc hands the wheel back to the page.
    mapEl.addEventListener('keydown', function (e) {
      if (!geoWorld || e.ctrlKey || e.metaKey || e.altKey) return;
      const v = geoView || geoBase();
      const cx = v.x + v.w / 2;
      const cy = v.y + v.h / 2;
      if (e.key === '+' || e.key === '=') geoZoomAt(GEO_BUTTON_STEP, cx, cy, true);
      else if (e.key === '-' || e.key === '_') geoZoomAt(1 / GEO_BUTTON_STEP, cx, cy, true);
      else if (e.key === '0') geoSetView(geoBase(), true);
      else if (e.key === 'Escape') {
        if (mapEl.contains(document.activeElement)) document.activeElement.blur();
        return;
      } else return;
      e.preventDefault();
    });

    // Dots are sized in screen pixels, so refit them when the card changes width.
    window.addEventListener('resize', function () {
      if (geoData) geoApplyView();
    });

    listEl.addEventListener('click', function (e) {
      const row = e.target.closest('.geo-row');
      if (row) geoFocus(row.dataset.geo);
    });

    listEl.addEventListener('mouseover', function (e) {
      const row = e.target.closest('.geo-row');
      geoHighlight(row ? row.dataset.geo : null);
    });
    listEl.addEventListener('mouseleave', function () {
      geoHighlight(null);
    });

    if (metricToggle) {
      metricToggle.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-geo-metric]');
        if (!btn) return;
        geoMetric = btn.dataset.geoMetric;
        metricToggle.querySelectorAll('button').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        renderGeo();
      });
    }
  }

  async function openUserPanel(userId) {
    lastJobDetail = null;
    setPanelTitle('User');
    document.getElementById('user-panel').classList.add('open');
    document.getElementById('panel-backdrop').classList.add('open');
    document.getElementById('user-panel-body').innerHTML = '<span class="spinner"></span>';

    try {
      const d = await apiFetch('/api/admin?resource=users&id=' + userId);
      if (!d.ok) {
        document.getElementById('user-panel-body').innerHTML =
          '<div class="error-msg">Failed to load user</div>';
        return;
      }
      const u = d.user;
      const isBanned = !!u.banned_at;
      document.getElementById('user-panel-body').innerHTML =
        fieldRow('ID', fullIdLine(u.id)) +
        fieldRow('Email', esc(u.email || '—')) +
        fieldRow('Country', countryDetail(u.country_code)) +
        fieldRow('RevenueCat ID', u.revenuecat_user_id ? fullIdLine(u.revenuecat_user_id) : '—') +
        fieldRow(
          'Tier',
          '<span class="badge ' + planBadgeClass(u) + '">' + planLabel(u) + '</span>'
        ) +
        fieldRow(
          'Status',
          '<span class="badge ' +
            userStatusBadgeClass(u) +
            '">' +
            userStatusLabel(u) +
            '</span>'
        ) +
        fieldRow('Reviewer unlock', u.reviewer_unlocked ? 'Yes' : 'No') +
        fieldRow('Usage This Month', String(u.usage_this_month)) +
        fieldRow(
          'Closed test',
          d.closedTest && d.closedTest.enabled
            ? d.closedTest.current +
              ' / ' +
              d.closedTest.limit +
              ' total, today ' +
              d.closedTest.dailyCurrent +
              ' / ' +
              d.closedTest.dailyLimit
            : 'Off'
        ) +
        fieldRow('Infringements', String(d.infringements)) +
        fieldRow('Banned', isBanned ? esc(fmtDate(u.banned_at)) : 'No') +
        fieldRow('Joined', fmtDate(u.created_at)) +
        (d.subscription
          ? '<div class="section-title">Subscription</div>' +
            fieldRow('Platform', cap(d.subscription.platform)) +
            fieldRow('Period End', fmtDate(d.subscription.current_period_end)) +
            fieldRow('Cancel at End', d.subscription.cancel_at_period_end ? 'Yes' : 'No')
          : '') +
        '<div class="section-title">Actions</div>' +
        '<div class="panel-actions">' +
        (isBanned
          ? '<button class="btn btn-success btn-sm" type="button" data-action="unban" data-user="' +
            u.id +
            '">Unban User</button>'
          : '<button class="btn btn-danger btn-sm" type="button" data-action="ban" data-user="' +
            u.id +
            '">Ban User</button>') +
        '<button class="btn btn-ghost btn-sm" type="button" data-action="quota" data-user="' +
        u.id +
        '">Adjust Quota</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-action="tier" data-user="' +
        u.id +
        '">Change Tier</button>' +
        (u.subscription_status === 'active'
          ? '<button class="btn btn-danger btn-sm" type="button" data-action="revoke" data-user="' +
            u.id +
            '">Revoke</button>'
          : '') +
        '</div>' +
        '<div class="section-title">Support note</div>' +
        '<textarea id="user-note">' +
        esc(d.adminNote || '') +
        '</textarea>' +
        '<div class="panel-actions"><button class="btn btn-ghost btn-sm" type="button" data-action="note" data-user="' +
        u.id +
        '">Save note</button></div>' +
        cancellationNotesHtml(d.cancellationFeedback) +
        '<div class="section-title">Recent Jobs (' +
        d.recentJobs.length +
        ')</div>' +
        (d.recentJobs.length
          ? '<table style="font-size:12px"><thead><tr><th>ID</th><th>Style</th><th>Status</th><th>Date</th></tr></thead><tbody>' +
            d.recentJobs
              .map(function (j) {
                return (
                  '<tr><td><span class="id-line"><button class="btn btn-ghost btn-sm" type="button" data-job-open="' +
                  esc(j.id) +
                  '">' +
                  esc(j.id.slice(0, 8)) +
                  '…</button>' +
                  copyBtn(j.id, 'Copy') +
                  '</span></td><td>' +
                  esc(j.style_id) +
                  '</td><td><span class="badge ' +
                  statusBadge(j.status) +
                  '">' +
                  j.status +
                  '</span></td><td>' +
                  fmtDate(j.created_at) +
                  '</td></tr>'
                );
              })
              .join('') +
            '</tbody></table>'
          : '<div style="color:var(--muted);font-size:12px">No jobs yet</div>');
    } catch (e) {
      document.getElementById('user-panel-body').innerHTML =
        '<div class="error-msg">Error loading user</div>';
    }
  }

  function closePanel() {
    document.getElementById('user-panel').classList.remove('open');
    document.getElementById('panel-backdrop').classList.remove('open');
  }

  async function adminAction(action, userId) {
    const reason = askReason(cap(action) + ' this user');
    if (!reason) return;
    try {
      const d = await apiFetch('/api/admin?resource=users&action=' + action, {
        method: 'POST',
        body: JSON.stringify({ userId: userId, reason: reason }),
      });
      if (d.ok) {
        openUserPanel(userId);
        loadUsers();
      } else alert(d.error || 'Action failed');
    } catch (e) {
      alert('Request failed');
    }
  }

  async function adminAdjustQuota(userId) {
    const val = prompt('Quota adjustment (positive to add, negative to subtract):');
    if (val === null) return;
    const n = parseInt(val, 10);
    if (isNaN(n)) return alert('Enter a number');
    const reason = askReason('Adjust quota by ' + n);
    if (!reason) return;
    const d = await apiFetch('/api/admin?resource=users&action=quota', {
      method: 'POST',
      body: JSON.stringify({ userId: userId, adjustment: n, reason: reason }),
    });
    if (d.ok) openUserPanel(userId);
    else alert(d.error || 'Failed');
  }

  async function adminChangeTier(userId) {
    const tier = prompt('New tier (starter, popular, or pro):');
    if (!tier) return;
    const reason = askReason('Change tier to ' + tier.trim());
    if (!reason) return;
    const d = await apiFetch('/api/admin?resource=users&action=tier', {
      method: 'POST',
      body: JSON.stringify({ userId: userId, tier: tier.trim(), reason: reason }),
    });
    if (d.ok) {
      openUserPanel(userId);
      loadUsers();
    } else alert(d.error || 'Failed');
  }

  async function adminRevoke(userId) {
    const reason = askReason('Revoke subscription (set Unsubscribed)');
    if (!reason) return;
    if (!confirm('Revoke this user’s plan and set status to Unsubscribed?')) return;
    const d = await apiFetch('/api/admin?resource=users&action=revoke', {
      method: 'POST',
      body: JSON.stringify({ userId: userId, reason: reason }),
    });
    if (d.ok) {
      openUserPanel(userId);
      loadUsers();
    } else alert(d.error || 'Failed');
  }

  async function adminSaveNote(userId) {
    const el = document.getElementById('user-note');
    const note = el ? el.value.trim() : '';
    const reason = askReason('Save support note');
    if (!reason) return;
    const d = await apiFetch('/api/admin?resource=users&action=note', {
      method: 'POST',
      body: JSON.stringify({ userId: userId, note: note, reason: reason }),
    });
    if (d.ok) openUserPanel(userId);
    else alert(d.error || 'Failed');
  }

  // ── System ────────────────────────────────────────────────────────────────
  async function loadSystem() {
    try {
      const d = await apiFetch('/api/admin?resource=runtime');
      if (!d.ok) return;
      lastRuntime = d;
      renderSystem(d);
      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  async function saveAppVersionGates() {
    const latestInput = document.getElementById('sys-latest-input');
    const minRequiredInput = document.getElementById('sys-min-required-input');
    const minCatalogInput = document.getElementById('sys-min-catalog-input');
    const storeInput = document.getElementById('sys-store-input');
    try {
      const d = await apiFetch('/api/admin?resource=runtime&action=save-app-version', {
        method: 'POST',
        body: JSON.stringify({
          latestAppVersion: latestInput ? latestInput.value : '',
          minRequiredAppVersion: minRequiredInput ? minRequiredInput.value : '',
          minAppVersion: minCatalogInput ? minCatalogInput.value : '',
          storeUrl: storeInput ? storeInput.value : '',
        }),
      });
      alert(d.message || (d.ok ? 'Saved' : d.error || 'Failed'));
      if (d.ok) loadSystem();
    } catch (e) {
      alert('Save failed');
    }
  }

  async function resetAppVersionGates() {
    if (!confirm('Clear admin overrides and use Vercel env defaults?')) return;
    try {
      const d = await apiFetch('/api/admin?resource=runtime&action=clear-app-version', {
        method: 'POST',
        body: JSON.stringify({ reason: 'Reset app version gates to env defaults' }),
      });
      alert(d.message || (d.ok ? 'Reset' : d.error || 'Failed'));
      if (d.ok) loadSystem();
    } catch (e) {
      alert('Reset failed');
    }
  }

  async function saveReviewerUnlock(extra) {
    const codeInput = document.getElementById('sys-unlock-code');
    const totalInput = document.getElementById('sys-unlock-total');
    const dailyInput = document.getElementById('sys-unlock-daily');
    const enabledInput = document.getElementById('sys-unlock-enabled');
    const body = Object.assign(
      {
        code: codeInput ? codeInput.value : '',
        totalQuota: totalInput ? totalInput.value : '',
        dailyQuota: dailyInput ? dailyInput.value : '',
        enabled: enabledInput ? !!enabledInput.checked : true,
      },
      extra || {},
    );
    try {
      const d = await apiFetch('/api/admin?resource=runtime&action=save-reviewer-unlock', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      alert(d.message || (d.ok ? 'Saved' : d.error || 'Failed'));
      if (d.ok) loadSystem();
    } catch (e) {
      alert('Save failed');
    }
  }

  function renderSystem(d) {
    const dep = d.deployment || {};
    const closed = d.closedTest || {};
    const unlock = d.reviewerUnlock || {};
    const ver = d.appVersion || {};
    const spend = d.spending || {};
    setText('sys-host', dep.host || '—');
    setText('sys-vercel-env', dep.vercelEnv || '—');
    setText('sys-branch', dep.gitBranch || '—');
    setText('sys-commit', dep.gitCommit || '—');
    setText('sys-tz', d.timezone || '—');
    const envBadge = document.getElementById('sys-env-badge');
    if (envBadge) {
      const host = String(dep.host || '');
      const staging = host.indexOf('staging') !== -1;
      envBadge.textContent = staging ? 'Staging' : (dep.vercelEnv || 'This deploy');
      envBadge.className = 'badge ' + (staging ? 'badge-amber' : 'badge-indigo');
    }
    const closedBadge = document.getElementById('sys-closed-badge');
    if (closedBadge) {
      closedBadge.textContent = closed.enabled ? 'On' : 'Off';
      closedBadge.className = 'badge ' + (closed.enabled ? 'badge-amber' : 'badge-green');
    }
    setText('sys-closed-total', closed.enabled ? String(closed.totalQuota) : '0 (paywall)');
    setText('sys-closed-daily', closed.enabled ? String(closed.dailyQuota) : '—');
    const unlockBadge = document.getElementById('sys-unlock-badge');
    if (unlockBadge) {
      unlockBadge.textContent = unlock.enabled ? 'On' : 'Off';
      unlockBadge.className = 'badge ' + (unlock.enabled ? 'badge-green' : 'badge-gray');
    }
    const unlockCode = document.getElementById('sys-unlock-code');
    const unlockTotal = document.getElementById('sys-unlock-total');
    const unlockDaily = document.getElementById('sys-unlock-daily');
    const unlockEnabled = document.getElementById('sys-unlock-enabled');
    if (unlockCode) unlockCode.value = unlock.code || '';
    if (unlockTotal) unlockTotal.value = unlock.totalQuota != null ? String(unlock.totalQuota) : '6';
    if (unlockDaily) unlockDaily.value = unlock.dailyQuota != null ? String(unlock.dailyQuota) : '2';
    if (unlockEnabled) unlockEnabled.checked = unlock.enabled !== false;
    const unlockMeta = [];
    if (unlock.updatedAt) {
      unlockMeta.push('Updated ' + String(unlock.updatedAt).replace('T', ' ').slice(0, 19) + ' UTC');
    }
    if (unlock.updatedBy) unlockMeta.push('by ' + String(unlock.updatedBy).slice(0, 8));
    setText('sys-unlock-meta', unlockMeta.length ? unlockMeta.join(' · ') : 'Not saved yet — Save to create a code.');
    const latestInput = document.getElementById('sys-latest-input');
    const minRequiredInput = document.getElementById('sys-min-required-input');
    const minCatalogInput = document.getElementById('sys-min-catalog-input');
    const storeInput = document.getElementById('sys-store-input');
    if (latestInput) latestInput.value = ver.latestAppVersion || '';
    if (minRequiredInput) minRequiredInput.value = ver.minRequiredAppVersion || '';
    if (minCatalogInput) minCatalogInput.value = ver.minAppVersion || '';
    if (storeInput) storeInput.value = ver.storeUrl || '';
    const versionBadge = document.getElementById('sys-version-badge');
    if (versionBadge) {
      const fromAdmin = ver.source === 'admin';
      versionBadge.textContent = fromAdmin ? 'Admin' : 'Env';
      versionBadge.className = 'badge ' + (fromAdmin ? 'badge-indigo' : 'badge-gray');
    }
    const env = ver.envFallback || {};
    const metaBits = [];
    if (ver.updatedAt) metaBits.push('Updated ' + String(ver.updatedAt).replace('T', ' ').slice(0, 19) + ' UTC');
    if (ver.updatedBy) metaBits.push('by ' + String(ver.updatedBy).slice(0, 8));
    metaBits.push(
      'Env fallback: latest ' +
        (env.latestAppVersion || 'Off') +
        ', force ' +
        (env.minRequiredAppVersion || 'Off'),
    );
    setText('sys-version-meta', metaBits.join(' · '));
    setText('sys-cap', spend.capUsd > 0 ? fmtMoney(spend.capUsd, 2) : 'None');
    setText('sys-today', fmtMoney(spend.todayCostUsd, 2));
    setText('sys-pause', spend.paused ? (spend.pauseReason || 'Paused') : 'Running');
    const pauseBadge = document.getElementById('sys-pause-badge');
    if (pauseBadge) {
      pauseBadge.textContent = spend.paused ? 'Paused' : 'Running';
      pauseBadge.className = 'badge ' + (spend.paused ? 'badge-red' : 'badge-green');
    }
  }

  const CANCEL_REASON_LABELS = {
    too_expensive: 'Too expensive',
    not_using: 'Not using it enough',
    quality: "Quality wasn't good enough",
    broken: 'Something was broken',
    other: 'Something else',
  };

  function cancelReasonLabel(reason) {
    const parts = String(reason || '')
      .split(',')
      .map(function (part) {
        return part.trim();
      })
      .filter(Boolean);
    if (!parts.length) return '—';
    return parts
      .map(function (part) {
        return CANCEL_REASON_LABELS[part] || part;
      })
      .join(', ');
  }

  function cancellationNotesHtml(items) {
    const rows = items || [];
    if (!rows.length) {
      return (
        '<div class="section-title">Cancellation notes</div>' +
        '<div style="color:var(--muted);font-size:12px">None</div>'
      );
    }
    return (
      '<div class="section-title">Cancellation notes (' +
      rows.length +
      ')</div>' +
      rows
        .map(function (item) {
          return (
            '<div style="font-size:13px;margin-bottom:8px"><strong>' +
            esc(cancelReasonLabel(item.reason)) +
            '</strong> · ' +
            esc(fmtDate(item.created_at)) +
            (item.note ? '<div style="margin-top:4px">' + esc(item.note) + '</div>' : '') +
            '</div>'
          );
        })
        .join('')
    );
  }

  async function loadReviewAccess() {
    const tbody = document.getElementById('review-access-table');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="6" class="empty"><span class="spinner"></span></td></tr>';
    try {
      const d = await apiFetch('/api/admin?resource=review-access');
      const total = d.total || 0;
      const config = d.config || {};
      setText('review-access-total', String(total));
      setText('review-access-enabled', config.enabled === false ? 'Off' : 'On');
      setText(
        'review-access-quota',
        (config.totalQuota != null ? config.totalQuota : '—') +
          ' · ' +
          (config.dailyQuota != null ? config.dailyQuota : '—') +
          '/day',
      );
      const countLabel = document.getElementById('review-access-count');
      if (countLabel) {
        countLabel.textContent = total + (total === 1 ? ' account' : ' accounts');
      }

      if (!d.ok || !(d.rows || []).length) {
        tbody.innerHTML =
          '<tr><td colspan="6" class="empty">No accounts have redeemed the review code yet</td></tr>';
        setRefreshed();
        return;
      }

      tbody.innerHTML = d.rows
        .map(function (row) {
          const subscribed = row.subscriptionStatus === 'active';
          const plan = subscribed
            ? esc(row.subscriptionTier || 'active')
            : row.bannedAt
              ? '<span class="badge badge-red">banned</span>'
              : '<span class="badge badge-indigo">review</span>';
          const usage =
            String(row.usageCurrent ?? 0) + ' / ' + String(row.usageLimit ?? '—');
          const daily =
            String(row.dailyCurrent ?? 0) + ' / ' + String(row.dailyLimit ?? '—');
          return (
            '<tr>' +
            '<td style="white-space:nowrap">' +
            esc(fmtDate(row.grantedAt)) +
            '</td>' +
            '<td>' +
            idLine(row.userId) +
            (row.countryCode
              ? ' <span class="badge badge-gray">' + esc(row.countryCode) + '</span>'
              : '') +
            '</td>' +
            '<td>' +
            esc(usage) +
            '</td>' +
            '<td>' +
            esc(daily) +
            '</td>' +
            '<td>' +
            plan +
            '</td>' +
            '<td class="cell-actions"><div class="cell-actions-inner">' +
            '<button class="btn btn-ghost btn-sm" type="button" data-user="' +
            esc(row.userId) +
            '">User</button>' +
            '<button class="btn btn-danger btn-sm" type="button" data-action="revoke-review" data-user="' +
            esc(row.userId) +
            '">Revoke</button>' +
            '</div></td>' +
            '</tr>'
          );
        })
        .join('');
      setRefreshed();
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty">Failed to load</td></tr>';
      console.error(e);
    }
  }

  async function adminRevokeReviewAccess(userId) {
    if (!userId) return;
    if (!confirm('Revoke review access for this account? They will need the code again.')) return;
    const reason = askReason('Revoke review access');
    if (reason == null) return;
    const d = await apiFetch('/api/admin?resource=review-access', {
      method: 'POST',
      body: JSON.stringify({ action: 'revoke', userId: userId, reason: reason }),
    });
    if (d.ok) {
      loadReviewAccess();
    } else {
      alert(d.message || d.error || 'Failed to revoke');
    }
  }

  async function loadCancellations() {
    const tbody = document.getElementById('cancel-table');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="4" class="empty"><span class="spinner"></span></td></tr>';
    try {
      const d = await apiFetch('/api/admin?resource=cancellations');
      const counts = document.getElementById('cancel-counts');
      const countLabel = document.getElementById('cancel-count');
      const total = (d.counts || []).reduce(function (sum, row) {
        return sum + (row.count || 0);
      }, 0);
      if (countLabel) countLabel.textContent = total + (total === 1 ? ' note' : ' notes');
      if (counts) {
        counts.innerHTML = (d.counts || []).length
          ? (d.counts || [])
              .map(function (row) {
                return (
                  '<span style="display:inline-block;margin:0 8px 8px 0;padding:4px 8px;border:1px solid var(--border);background:var(--surface-2)">' +
                  esc(cancelReasonLabel(row.reason)) +
                  ' · ' +
                  row.count +
                  '</span>'
                );
              })
              .join('')
          : '<span style="color:var(--muted)">No reasons yet</span>';
      }
      if (!d.ok || !(d.rows || []).length) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty">No cancellation notes yet</td></tr>';
        return;
      }
      tbody.innerHTML = d.rows
        .map(function (row) {
          const who = row.user_id
            ? '<button class="btn btn-ghost btn-sm" type="button" data-user="' +
              esc(row.user_id) +
              '">' +
              esc(row.email || row.user_id.slice(0, 8) + '…') +
              '</button>'
            : '—';
          return (
            '<tr><td>' +
            esc(fmtDate(row.created_at)) +
            '</td><td>' +
            esc(cancelReasonLabel(row.reason)) +
            '</td><td>' +
            esc(row.note || '—') +
            '</td><td>' +
            who +
            '</td></tr>'
          );
        })
        .join('');
      setRefreshed();
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty">Failed to load</td></tr>';
      console.error(e);
    }
  }

  // ── Styles ────────────────────────────────────────────────────────────────
  async function loadStyles() {
    document.getElementById('styles-table').innerHTML =
      '<tr><td colspan="6" class="empty"><span class="spinner"></span></td></tr>';
    try {
      const d = await apiFetch('/api/admin?resource=styles');
      const tbody = document.getElementById('styles-table');
      if (!d.ok || !d.styles.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty">No generations this month</td></tr>';
        return;
      }
      tbody.innerHTML = d.styles
        .map(function (s) {
          const name = s.label ? esc(s.label) : esc(s.styleId);
          const rate = Math.round((s.failRate || 0) * 100);
          return (
            '<tr><td title="' +
            esc(s.styleId) +
            '">' +
            name +
            '</td><td>' +
            s.jobs +
            '</td><td>' +
            s.completed +
            '</td><td>' +
            s.failed +
            '</td><td>' +
            rate +
            '%</td><td>' +
            fmtMoney(s.costUsd, 2) +
            '</td></tr>'
          );
        })
        .join('');
      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  // ── Jobs ──────────────────────────────────────────────────────────────────
  function debounceLoadJobs() {
    clearTimeout(jobFilterTimer);
    jobFilterTimer = setTimeout(function () {
      jobPage = 1;
      loadJobs();
    }, 300);
  }

  async function loadJobs() {
    const status = document.getElementById('job-status').value;
    const style = document.getElementById('job-style').value.trim();
    const userId = document.getElementById('job-user').value.trim();
    const q = document.getElementById('job-search').value.trim();
    const qs = new URLSearchParams({ page: String(jobPage), limit: '20' });
    if (status) qs.set('status', status);
    if (style) qs.set('style', style);
    if (userId) qs.set('userId', userId);
    if (q) qs.set('q', q);

    document.getElementById('jobs-table').innerHTML =
      '<tr><td colspan="7" class="empty"><span class="spinner"></span></td></tr>';

    try {
      const d = await apiFetch('/api/admin?resource=jobs&' + qs);
      const tbody = document.getElementById('jobs-table');
      setJobsCount(d.ok ? d.total : null);
      if (!d.ok || !d.jobs.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty">No jobs found</td></tr>';
        document.getElementById('jobs-pagination').innerHTML = '';
        return;
      }
      tbody.innerHTML = d.jobs
        .map(function (j) {
          const styleName = j.style_label ? esc(j.style_label) : esc(j.style_id);
          return (
            '<tr>' +
            '<td><span class="id-line"><button class="btn btn-ghost btn-sm" type="button" data-job-open="' +
            esc(j.id) +
            '">' +
            esc(j.id.slice(0, 8)) +
            '…</button>' +
            copyBtn(j.id, 'Copy') +
            '</span></td>' +
            '<td>' +
            (j.user_id ? idLine(j.user_id) : '—') +
            '</td>' +
            '<td title="' +
            esc(j.style_id) +
            '">' +
            styleName +
            '</td>' +
            '<td><span class="badge ' +
            statusBadge(j.status) +
            '">' +
            j.status +
            '</span></td>' +
            '<td>' +
            fmtMoney(j.cost_usd, 2) +
            '</td>' +
            '<td>' +
            fmtDate(j.created_at) +
            '</td>' +
            '<td class="cell-actions"><div class="cell-actions-inner">' +
            (j.status === 'failed'
              ? '<button class="btn btn-success btn-sm" type="button" data-job-action="retry" data-job="' +
                j.id +
                '">Retry</button>'
              : '') +
            (['pending', 'processing'].includes(j.status)
              ? '<button class="btn btn-danger btn-sm" type="button" data-job-action="cancel" data-job="' +
                j.id +
                '">Cancel</button>'
              : '') +
            '</div></td>' +
            '</tr>'
          );
        })
        .join('');
      renderPagination('jobs-pagination', d.page, d.pages, function (p) {
        jobPage = p;
        loadJobs();
      });
      setRefreshed();
    } catch (e) {
      setJobsCount(null);
      console.error(e);
    }
  }

  async function openJobPanel(jobId) {
    setPanelTitle('Job');
    document.getElementById('user-panel').classList.add('open');
    document.getElementById('panel-backdrop').classList.add('open');
    document.getElementById('user-panel-body').innerHTML = '<span class="spinner"></span>';
    try {
      const d = await apiFetch('/api/admin?resource=jobs&id=' + encodeURIComponent(jobId));
      if (!d.ok || !d.job) {
        lastJobDetail = null;
        document.getElementById('user-panel-body').innerHTML =
          '<div class="error-msg">' + esc(d.error || 'Failed to load job') + '</div>';
        return;
      }
      lastJobDetail = d.job;
      renderJobPanel(d.job);
    } catch (e) {
      lastJobDetail = null;
      document.getElementById('user-panel-body').innerHTML =
        '<div class="error-msg">Error loading job</div>';
    }
  }

  function renderJobPanel(j) {
    const styleName = j.style_label ? esc(j.style_label) + ' <span class="mono">(' + esc(j.style_id) + ')</span>' : esc(j.style_id);
    const input = safeImageUrl(j.input_image_url);
    const output = safeImageUrl(j.output_image_url);
    const media =
      input || output
        ? '<div class="media-grid">' +
          (input
            ? '<figure><figcaption>Input</figcaption><img alt="Input" src="' + esc(input) + '"></figure>'
            : '') +
          (output
            ? '<figure><figcaption>Output</figcaption><img alt="Output" src="' + esc(output) + '"></figure>'
            : '') +
          '</div>'
        : '';
    const modelId = j.model_version || j.configured_model || '';
    document.getElementById('user-panel-body').innerHTML =
      fieldRow('ID', fullIdLine(j.id)) +
      fieldRow('Status', '<span class="badge ' + statusBadge(j.status) + '">' + esc(j.status) + '</span>') +
      fieldRow('Style', styleName + (j.style_id ? ' ' + copyBtn(j.style_id, 'style') : '')) +
      fieldRow('Model', esc(j.model_label || '—')) +
      fieldRow('Model id', modelId ? fullIdLine(modelId) : '—') +
      fieldRow('Cost', fmtMoney(j.cost_usd, 4)) +
      fieldRow('Priority', String(j.priority ?? '—')) +
      fieldRow('User', j.user_id
        ? '<span class="id-line"><button class="btn btn-ghost btn-sm" type="button" data-user="' + esc(j.user_id) + '">' + esc(j.email || j.user_id.slice(0, 8) + '…') + '</button>' + copyBtn(j.user_id, 'user') + '</span>'
        : '—') +
      fieldRow('Tier', j.subscription_tier ? tierLabel(j.subscription_tier) : '—') +
      fieldRow('Created', fmtDate(j.created_at)) +
      fieldRow('Started', fmtDate(j.started_at)) +
      fieldRow('Completed', fmtDate(j.completed_at)) +
      fieldRow('Replicate', j.replicate_prediction_id ? fullIdLine(j.replicate_prediction_id) : '—') +
      '<div class="section-title">Error</div>' +
      '<div class="panel-note">' + esc(j.error_message || 'None') + '</div>' +
      (j.sheet_expressions
        ? '<div class="section-title">Sheet</div><div class="panel-note">' + esc(j.sheet_expressions) + '</div>'
        : '') +
      (media ? '<div class="section-title">Images</div>' + media : '') +
      '<div class="section-title">Actions</div>' +
      '<div class="panel-actions">' +
      (j.status === 'failed'
        ? '<button class="btn btn-success btn-sm" type="button" data-job-action="retry" data-job="' + j.id + '">Retry</button>'
        : '') +
      (j.status === 'pending' || j.status === 'processing'
        ? '<button class="btn btn-danger btn-sm" type="button" data-job-action="cancel" data-job="' + j.id + '">Cancel</button>'
        : '') +
      '</div>';
  }

  async function jobAction(action, jobId) {
    const reason = askReason(cap(action) + ' this job');
    if (!reason) return;
    try {
      const d = await apiFetch('/api/admin?resource=jobs&action=' + action + '&jobId=' + jobId, {
        method: 'POST',
        body: JSON.stringify({ reason: reason }),
      });
      if (d.ok) {
        loadJobs();
        if (lastJobDetail && lastJobDetail.id === jobId) openJobPanel(jobId);
      } else alert(d.error || 'Action failed');
    } catch (e) {
      alert('Request failed');
    }
  }

  // ── Queue ─────────────────────────────────────────────────────────────────
  async function loadQueue() {
    try {
      const d = await apiFetch('/api/admin?resource=queue-stats');
      if (!d.ok) return;

      lastQueueData = d;

      setText('q-pending', String(d.queue.pending));
      setText('q-processing', String(d.queue.processing));
      setText('q-completed', String(d.queue.completed));
      setText('q-failed', String(d.queue.failed));
      document.getElementById('q-status').innerHTML = d.queue.isPaused
        ? '<span class="badge badge-red">Paused</span>'
        : '<span class="badge badge-green">Active</span>';
      setText('q-wait', d.queue.averageWaitTime + 's');
      setText('q-cap-pct', d.today.costPercent + '%');

      var resumeBtn = document.getElementById('q-resume-btn');
      if (resumeBtn) resumeBtn.style.display = d.queue.canResumeBilling ? '' : 'none';
      var pauseBtn = document.getElementById('q-pause-btn');
      if (pauseBtn) pauseBtn.style.display = d.queue.canPause ? '' : 'none';
      var resumeOpBtn = document.getElementById('q-resume-op-btn');
      if (resumeOpBtn) resumeOpBtn.style.display = d.queue.canResumeOperator ? '' : 'none';

      var priority = d.queue.byPriority || {};
      setText(
        'q-priority',
        'Pending by plan — pro ' +
          (priority.high || 0) +
          ', popular ' +
          (priority.medium || 0) +
          ', other ' +
          (priority.low || 0) +
          '. Oldest pending: ' +
          (d.queue.oldestPendingJob ? fmtDate(d.queue.oldestPendingJob) : 'none')
      );

      renderQueueMoney(d);

      var queueAlerts = [];
      if (d.queue.isPaused) {
        queueAlerts.push({
          kind: 'danger',
          title:
            d.queue.pauseKind === 'billing'
              ? 'Paused — Replicate credits'
              : d.queue.pauseKind === 'operator'
                ? 'Paused by an admin'
                : 'Queue is paused',
          body:
            (d.queue.pauseReason || 'Cost protection triggered.') +
            (d.queue.canResumeBilling ? ' Top up Replicate, then resume the billing pause.' : '') +
            (d.queue.canResumeOperator ? ' Resume the operator pause when you want generations to run.' : ''),
        });
      } else if (d.today.costPercent >= 75) {
        queueAlerts.push({
          kind: 'warn',
          title: 'Approaching daily cap',
          body: d.today.costPercent + '% of ' + fmtMoney(d.today.costCap, 2),
        });
      }
      renderAlerts('queue-alerts', queueAlerts);

      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  async function queueOperatorAction(action) {
    const reason = askReason(action === 'pause' ? 'Pause the queue' : 'Resume the operator pause');
    if (!reason) return;
    try {
      const d = await apiFetch('/api/admin?resource=queue-stats&action=' + action, {
        method: 'POST',
        body: JSON.stringify({ reason: reason }),
      });
      alert(d.message || (d.ok ? 'Updated' : d.error || 'Failed'));
      loadQueue();
    } catch (e) {
      alert('Request failed');
    }
  }

  async function resumeQueue() {
    const reason = askReason('Resume the queue');
    if (!reason) return;
    try {
      const d = await apiFetch('/api/admin?resource=queue-stats&action=resume', {
        method: 'POST',
        body: JSON.stringify({ reason: reason }),
      });
      alert(d.message || (d.ok ? 'Queue resumed' : d.error || 'Resume failed'));
      loadQueue();
    } catch (e) {
      alert('Resume request failed');
    }
  }

  function renderQueueMoney(d) {
    setText('q-cost', fmtMoney(d.today.costUsd, 2));
    const body = document.getElementById('spending-table');
    if (body) {
      body.innerHTML =
        (d.spending7d || [])
          .map(function (r) {
            return (
              '<tr><td>' +
              r.date +
              '</td><td>' +
              fmtMoney(r.cost, 2) +
              '</td><td>' +
              r.jobs +
              '</td></tr>'
            );
          })
          .join('') || '<tr><td colspan="3" class="empty">No data</td></tr>';
    }
  }

  // ── Moderation ────────────────────────────────────────────────────────────
  async function loadModeration() {
    document.getElementById('moderation-table').innerHTML =
      '<tr><td colspan="6" class="empty"><span class="spinner"></span></td></tr>';

    try {
      const d = await apiFetch('/api/admin?resource=moderation&limit=50');
      if (!d.ok) return;

      setText('mod-total', String(d.total));

      const tbody = document.getElementById('moderation-table');
      if (!d.recent.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty">No infringements recorded</td></tr>';
        return;
      }

      tbody.innerHTML = d.recent
        .map(function (row) {
          const flags = (row.violations || [])
            .map(function (v) {
              return v.category + ' ' + Math.round((v.score || 0) * 100) + '%';
            })
            .join(', ');
          const userNote = row.explanation
            ? String(row.explanation).slice(0, 160)
            : row.reason && row.reason !== 'offensive'
              ? String(row.reason).slice(0, 160)
              : '';
          const summary =
            [row.source, row.stage, flags, userNote].filter(Boolean).join(' · ') || '—';
          const image = safeImageUrl(row.imageUrl);
          return (
            '<tr>' +
            '<td>' +
            (image ? '<img class="mod-thumb" alt="" src="' + esc(image) + '">' : '—') +
            '</td>' +
            '<td style="white-space:nowrap">' +
            fmtDate(row.created_at) +
            '</td>' +
            '<td><span class="badge ' +
            (row.infringement_type === 'user_report' ? 'badge-indigo' : 'badge-amber') +
            '">' +
            esc(row.infringement_type === 'user_report' ? 'user report' : row.infringement_type) +
            '</span></td>' +
            '<td>' +
            (row.user_id ? idLine(row.user_id) : '—') +
            '</td>' +
            '<td>' +
            esc(summary) +
            '</td>' +
            '<td class="cell-actions"><div class="cell-actions-inner">' +
            (row.user_id && !row.banned_at
              ? '<button class="btn btn-danger btn-sm" type="button" data-action="ban" data-user="' +
                row.user_id +
                '">Ban</button>'
              : '') +
            (row.user_id
              ? '<button class="btn btn-ghost btn-sm" type="button" data-user="' +
                row.user_id +
                '">User</button>'
              : '') +
            (row.jobId
              ? '<button class="btn btn-ghost btn-sm" type="button" data-job-open="' +
                esc(row.jobId) +
                '">Job</button>' +
                copyBtn(row.jobId, 'Job')
              : '') +
            '</div></td>' +
            '</tr>'
          );
        })
        .join('');

      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  // ── Security ──────────────────────────────────────────────────────────────
  async function loadSecurity() {
    const type = document.getElementById('sec-type').value;
    const success = document.getElementById('sec-success').value;
    const qs = new URLSearchParams({ limit: '100' });
    if (type) qs.set('eventType', type);
    if (success !== '') qs.set('success', success);

    document.getElementById('security-table').innerHTML =
      '<tr><td colspan="6" class="empty"><span class="spinner"></span></td></tr>';

    try {
      const d = await apiFetch('/api/admin?resource=security-logs&' + qs);
      const tbody = document.getElementById('security-table');
      if (!d.ok || !d.events.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty">No events found</td></tr>';
        return;
      }
      tbody.innerHTML = d.events
        .map(function (ev) {
          return (
            '<tr>' +
            '<td style="white-space:nowrap">' +
            fmtDate(ev.created_at) +
            '</td>' +
            '<td>' +
            esc(ev.event_type) +
            '</td>' +
            '<td class="mono">' +
            esc(ev.ip_address || '—') +
            '</td>' +
            '<td>' +
            (ev.user_id ? idLine(ev.user_id) : '—') +
            '</td>' +
            '<td><span class="badge ' +
            (ev.success ? 'badge-green' : 'badge-red') +
            '">' +
            (ev.success ? 'OK' : 'FAIL') +
            '</span></td>' +
            '<td class="panel-note">' +
            esc(auditSummary(ev.details)) +
            (ev.details && ev.details.jobId ? ' ' + copyBtn(ev.details.jobId, 'Job') : '') +
            (ev.details && ev.details.adminId ? ' ' + copyBtn(ev.details.adminId, 'Admin') : '') +
            '</td>' +
            '</tr>'
          );
        })
        .join('');
      setRefreshed();
    } catch (e) {
      console.error(e);
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function setPanelTitle(text) {
    const el = document.getElementById('panel-title');
    if (el) el.textContent = text;
  }

  function askReason(label) {
    const reason = prompt(label + '\n\nReason (required, recorded in Security):');
    if (reason == null) return null;
    const trimmed = reason.trim();
    if (!trimmed) {
      alert('A reason is required');
      return null;
    }
    if (trimmed.length > 280) {
      alert('Reason must be 280 characters or fewer');
      return null;
    }
    return trimmed;
  }

  async function downloadExport(kind) {
    try {
      const r = await fetch(API + '/api/admin?resource=export&kind=' + kind, {
        headers: { Authorization: 'Bearer ' + token },
      });
      if (r.status === 401) {
        logout();
        return;
      }
      if (!r.ok) {
        alert('Export failed');
        return;
      }
      const blob = await r.blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = kind + '.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    } catch (e) {
      alert('Export failed');
    }
  }

  function safeImageUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
    } catch (e) {
      return '';
    }
    return '';
  }

  function auditSummary(details) {
    if (!details || typeof details !== 'object') return '—';
    const parts = [];
    if (details.reason) parts.push(details.reason);
    if (details.previousTier || details.nextTier) {
      parts.push((details.previousTier || '—') + ' → ' + (details.nextTier || '—'));
    }
    if (details.adjustment != null) {
      parts.push('adjust ' + details.adjustment + ' (' + details.previousCount + ' → ' + details.nextCount + ')');
    }
    if (details.jobId) parts.push('job ' + String(details.jobId).slice(0, 8));
    if (details.styleId) parts.push(details.styleId);
    if (details.previousError) parts.push(String(details.previousError).slice(0, 80));
    if (details.adminId) parts.push('admin ' + String(details.adminId).slice(0, 8));
    return parts.length ? parts.join(' · ') : '—';
  }

  function copyIconSvg() {
    return (
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="5.25" y="5.25" width="8" height="8" rx="1.5"/>' +
      '<path d="M10.75 5.25V3.75a1.5 1.5 0 0 0-1.5-1.5h-5a1.5 1.5 0 0 0-1.5 1.5v5a1.5 1.5 0 0 0 1.5 1.5h1.5"/>' +
      '</svg>'
    );
  }

  function checkIconSvg() {
    return (
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3.5 8.5l3 3 6-7"/>' +
      '</svg>'
    );
  }

  // Icon-only copy button. `label` names what is copied (tooltip + screen readers).
  function copyBtn(value, label) {
    if (!value) return '';
    const what = !label || label === 'Copy' ? 'ID' : label + ' ID';
    return (
      '<button class="copy-btn" type="button" data-copy="' +
      esc(value) +
      '" title="Copy ' +
      esc(what) +
      '" aria-label="Copy ' +
      esc(what) +
      '">' +
      copyIconSvg() +
      '</button>'
    );
  }

  function idLine(value, extraHtml) {
    if (!value) return '—';
    return (
      '<span class="id-line"><span class="mono">' +
      esc(String(value).slice(0, 8)) +
      '…</span>' +
      copyBtn(value, 'Copy') +
      (extraHtml || '') +
      '</span>'
    );
  }

  function fullIdLine(value) {
    if (!value) return '—';
    return '<span class="id-line id-full"><span class="mono">' + esc(value) + '</span>' + copyBtn(value, 'Copy') + '</span>';
  }

  function jobsFiltersActive() {
    return !!(
      document.getElementById('job-status').value ||
      document.getElementById('job-style').value.trim() ||
      document.getElementById('job-user').value.trim() ||
      document.getElementById('job-search').value.trim()
    );
  }

  function setJobsCount(total) {
    const el = document.getElementById('jobs-count');
    if (!el) return;
    if (total == null || !Number.isFinite(Number(total))) {
      el.textContent = '—';
      return;
    }
    const n = Number(total);
    el.textContent = n.toLocaleString() + (jobsFiltersActive() ? ' matching' : ' jobs');
  }

  function clearFilters(page) {
    clearTimeout(debounceTimer);
    clearTimeout(jobFilterTimer);
    if (page === 'users') {
      document.getElementById('user-search').value = '';
      document.getElementById('user-tier').value = '';
      document.getElementById('user-status').value = '';
      userPage = 1;
      loadUsers();
      return;
    }
    if (page === 'jobs') {
      document.getElementById('job-search').value = '';
      document.getElementById('job-style').value = '';
      document.getElementById('job-user').value = '';
      document.getElementById('job-status').value = '';
      jobPage = 1;
      loadJobs();
      return;
    }
    if (page === 'security') {
      document.getElementById('sec-type').value = '';
      document.getElementById('sec-success').value = '';
      loadSecurity();
    }
  }

  function copyText(value) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value).then(function () { return true; }).catch(function () {
        return copyTextFallback(value);
      });
    }
    return Promise.resolve(copyTextFallback(value));
  }

  function copyTextFallback(value) {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  // Country name for a two-letter code, e.g. KE -> Kenya. Falls back to the code.
  function countryName(code) {
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
    } catch (e) {
      return code;
    }
  }

  // Flag image for a two-letter code. Emoji flags do not render on Windows, so we use images.
  function flagImg(code) {
    if (!/^[A-Za-z]{2}$/.test(String(code || ''))) return '';
    const c = String(code).toLowerCase();
    return (
      '<img class="flag" src="https://flagcdn.com/w20/' + c + '.png" ' +
      'srcset="https://flagcdn.com/w40/' + c + '.png 2x" width="20" height="15" alt="" loading="lazy">'
    );
  }

  function countryCell(code) {
    if (!code) return '<span style="color:var(--muted)">—</span>';
    return (
      '<span class="country" title="' + esc(countryName(code)) + '">' +
      flagImg(code) +
      '<span class="mono">' + esc(code) + '</span></span>'
    );
  }

  function countryDetail(code) {
    if (!code) return '—';
    return (
      '<span class="country">' + flagImg(code) + esc(countryName(code)) +
      ' <span class="mono" style="color:var(--muted)">(' + esc(code) + ')</span></span>'
    );
  }

  function fieldRow(label, valueHtml) {
    // Full-length IDs get their own line under the label so they never spill over.
    const stacked = String(valueHtml).indexOf('id-full') !== -1;
    return (
      '<div class="field-row' + (stacked ? ' field-row-stack' : '') + '"><span class="field-label">' +
      esc(label) +
      '</span><span class="field-value">' +
      valueHtml +
      '</span></div>'
    );
  }

  function esc(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cap(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—';
  }

  function tierLabel(t) {
    if (!t || t === 'trial') return 'No plan';
    return { starter: 'Starter', popular: 'Popular', pro: 'Pro' }[t] || cap(t);
  }

  function statusLabel(s) {
    if (!s || s === 'trial' || s === 'unsubscribed') return 'Unsubscribed';
    return cap(s);
  }

  function isPaidActiveUser(u) {
    const tier = u && u.subscription_tier;
    const status = u && u.subscription_status;
    return (
      status === 'active' && (tier === 'starter' || tier === 'popular' || tier === 'pro')
    );
  }

  function showsAsReviewer(u) {
    return !!(u && u.reviewer_unlocked) && !isPaidActiveUser(u);
  }

  /** Plan column: Reviewer when unlocked and not on a paid plan. */
  function planLabel(u) {
    if (showsAsReviewer(u)) return 'Reviewer';
    return tierLabel(u && u.subscription_tier);
  }

  function planBadgeClass(u) {
    if (showsAsReviewer(u)) return 'badge-indigo';
    return tierBadge(u && u.subscription_tier);
  }

  /** Status column: Reviewer when unlocked and not on a paid plan. */
  function userStatusLabel(u) {
    if (showsAsReviewer(u)) return 'Reviewer';
    return statusLabel(u && u.subscription_status);
  }

  function userStatusBadgeClass(u) {
    if (showsAsReviewer(u)) return 'badge-indigo';
    return statusBadge(u && u.subscription_status);
  }

  function fmtDate(d) {
    return d ? new Date(d).toLocaleString() : '—';
  }

  function tierBadge(t) {
    return (
      { trial: 'badge-gray', starter: 'badge-green', popular: 'badge-indigo', pro: 'badge-amber' }[t] ||
      'badge-gray'
    );
  }

  function statusBadge(s) {
    return (
      {
        active: 'badge-green',
        trial: 'badge-gray',
        unsubscribed: 'badge-gray',
        canceled: 'badge-amber',
        expired: 'badge-red',
        completed: 'badge-green',
        failed: 'badge-red',
        pending: 'badge-gray',
        processing: 'badge-indigo',
      }[s] || 'badge-gray'
    );
  }

  function renderPagination(id, page, pages, cb) {
    const el = document.getElementById(id);
    if (!el) return;
    if (pages <= 1) {
      el.innerHTML = '';
      return;
    }
    el.innerHTML =
      '<button class="btn btn-ghost btn-sm" type="button" data-page-prev ' +
      (page <= 1 ? 'disabled' : '') +
      '>Prev</button>' +
      '<span style="color:var(--muted);font-size:12px">Page ' +
      page +
      ' of ' +
      pages +
      '</span>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-page-next ' +
      (page >= pages ? 'disabled' : '') +
      '>Next</button>';

    const prev = el.querySelector('[data-page-prev]');
    const next = el.querySelector('[data-page-next]');
    if (prev && page > 1) prev.addEventListener('click', function () { cb(page - 1); });
    if (next && page < pages) next.addEventListener('click', function () { cb(page + 1); });
  }

  // ── Event wiring ──────────────────────────────────────────────────────────
  document.getElementById('sidebar-nav').addEventListener('click', function (e) {
    const item = e.target.closest('.nav-item[data-page]');
    if (item) showPage(item.dataset.page);
  });

  document.getElementById('logout-btn').addEventListener('click', logout);
  document.getElementById('close-panel-btn').addEventListener('click', closePanel);
  document.getElementById('panel-backdrop').addEventListener('click', closePanel);

  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) {
    applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
    themeToggle.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-theme-choice]');
      if (btn) applyTheme(btn.dataset.themeChoice);
    });
  }

  const currencyToggle = document.getElementById('currency-toggle');
  if (currencyToggle) {
    currencyToggle.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-currency]');
      if (btn) setCurrency(btn.dataset.currency);
    });
  }
  updateCurrencyToggleUi();
  initGeoMap();

  loadExchangeRate().then(function () {
    refreshMoneyDisplays();
  });

  document.getElementById('user-search').addEventListener('input', debounceLoadUsers);
  document.getElementById('user-tier').addEventListener('change', function () {
    userPage = 1;
    loadUsers();
  });
  document.getElementById('user-status').addEventListener('change', function () {
    userPage = 1;
    loadUsers();
  });
  document.getElementById('job-status').addEventListener('change', function () {
    jobPage = 1;
    loadJobs();
  });
  ['job-search', 'job-style', 'job-user'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', debounceLoadJobs);
  });
  document.getElementById('sec-type').addEventListener('change', loadSecurity);
  document.getElementById('sec-success').addEventListener('change', loadSecurity);

  const versionSaveBtn = document.getElementById('sys-version-save');
  if (versionSaveBtn) versionSaveBtn.addEventListener('click', saveAppVersionGates);
  const versionResetBtn = document.getElementById('sys-version-reset');
  if (versionResetBtn) versionResetBtn.addEventListener('click', resetAppVersionGates);
  const unlockSaveBtn = document.getElementById('sys-unlock-save');
  if (unlockSaveBtn) unlockSaveBtn.addEventListener('click', function () { saveReviewerUnlock(); });
  const unlockRotateBtn = document.getElementById('sys-unlock-rotate');
  if (unlockRotateBtn) {
    unlockRotateBtn.addEventListener('click', function () {
      if (!confirm('Generate a new unlock code? The old code stops working immediately. Update Play Sign-in details.')) return;
      saveReviewerUnlock({ rotate: true });
    });
  }
  const unlockCopyBtn = document.getElementById('sys-unlock-copy');
  if (unlockCopyBtn) {
    unlockCopyBtn.addEventListener('click', function () {
      const codeInput = document.getElementById('sys-unlock-code');
      const value = codeInput ? String(codeInput.value || '') : '';
      if (!value) return;
      copyText(value).then(function (ok) {
        if (ok) alert('Copied unlock code');
      });
    });
  }

  document.body.addEventListener('click', function (e) {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      e.preventDefault();
      e.stopPropagation();
      const value = copy.getAttribute('data-copy');
      if (!value) return;
      copyText(value).then(function (ok) {
        if (!ok) return;
        clearTimeout(copy._copiedTimer);
        copy.innerHTML = checkIconSvg();
        copy.classList.add('copied');
        copy._copiedTimer = setTimeout(function () {
          copy.innerHTML = copyIconSvg();
          copy.classList.remove('copied');
        }, 1200);
      });
      return;
    }

    const clearBtn = e.target.closest('[data-clear]');
    if (clearBtn) {
      clearFilters(clearBtn.dataset.clear);
      return;
    }

    const refresh = e.target.closest('[data-refresh]');
    if (refresh) {
      const loader = LOADERS[refresh.dataset.refresh];
      if (loader) loader();
      return;
    }

    const userBtn = e.target.closest('[data-user]');
    if (userBtn && !userBtn.dataset.action && !userBtn.dataset.jobAction) {
      openUserPanel(userBtn.dataset.user);
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const uid = actionBtn.dataset.user;
      const act = actionBtn.dataset.action;
      if (act === 'ban' || act === 'unban') adminAction(act, uid);
      if (act === 'quota') adminAdjustQuota(uid);
      if (act === 'tier') adminChangeTier(uid);
      if (act === 'revoke') adminRevoke(uid);
      if (act === 'revoke-review') adminRevokeReviewAccess(uid);
      if (act === 'note') adminSaveNote(uid);
      return;
    }

    const exportBtn = e.target.closest('[data-export]');
    if (exportBtn) {
      downloadExport(exportBtn.dataset.export);
      return;
    }

    if (e.target.closest('#q-pause-btn')) {
      queueOperatorAction('pause');
      return;
    }
    if (e.target.closest('#q-resume-op-btn')) {
      queueOperatorAction('resume-operator');
      return;
    }
    if (e.target.closest('#q-resume-btn')) {
      resumeQueue();
      return;
    }

    const jobBtn = e.target.closest('[data-job-action]');
    if (jobBtn) {
      jobAction(jobBtn.dataset.jobAction, jobBtn.dataset.job);
      return;
    }

    const jobOpen = e.target.closest('[data-job-open]');
    if (jobOpen) openJobPanel(jobOpen.dataset.jobOpen);
  });

  // Expose for legacy inline handlers if any remain
  window.showPage = showPage;
  window.logout = logout;
  window.closePanel = closePanel;

  loadOverview();

  setInterval(function () {
    if (currentPage === 'overview') loadOverview();
    if (currentPage === 'system') loadSystem();
    if (currentPage === 'queue') loadQueue();
    if (currentPage === 'finance') loadFinance();
    if (currentPage === 'growth') loadGrowth();
  }, 60000);
})();
