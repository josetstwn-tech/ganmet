(function () {
  'use strict';

  var CFG = window.GANMET_CONFIG;
  var SESSION_KEY = 'ganmet_ulp_session_v4';
  var DONUT_CIRC = 2 * Math.PI * 48; // 301.59

  var state = {
    user: null,
    data: null,
    activeTab: 'ringkasan',
    filterBulan: 'ALL',
    filterTeam: 'ALL',
    filterKategori: 'ALL',
    onlySla: false,
    showCodeOnly: false,
    expandedTeams: {},
    agingThreshold: 3,
    drawerRows: [],
    briefingMode: false,
    autoRefreshOn: false,
    autoRefreshTimer: null
  };

  function $(id) { return document.getElementById(id); }

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.add('hidden'); }, 3000);
  }

  function todayIso() {
    var d = new Date();
    var m = ('0' + (d.getMonth() + 1)).slice(-2);
    var day = ('0' + d.getDate()).slice(-2);
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function formatPct(num, den) {
    if (!den) return '0,0%';
    return ((num / den) * 100).toFixed(1).replace('.', ',') + '%';
  }

  function pctValue(num, den) {
    return den ? (num / den) * 100 : 0;
  }

  function pctClass(p) {
    if (p >= 95) return 'ok';
    if (p >= 65) return 'warn';
    return 'err';
  }

  function normalizeCategory(raw) {
    var s = String(raw || '').trim().toUpperCase();
    if (!s) return 'LAINNYA';
    if (s.indexOf('3PH') !== -1 || s.indexOf('3P ') === 0 || s === '3P' || s.indexOf('AMR') !== -1 || s === 'TT') {
      return '3PHASA';
    }
    if (s.indexOf('EX DG') !== -1 || s === 'EXDG') return 'EX DG';
    if (s.indexOf('LBKB') !== -1) return 'LBKB';
    if (s.indexOf('PASKA') !== -1) return 'PASKA 1PH';
    if (s.indexOf('LPB') !== -1) return 'LPB 1PH';
    return s;
  }

  function isRowOverSla(r) {
    if (r.status === 'SELESAI') return false;
    var cat = normalizeCategory(r.kategori);
    var lim = cat === 'EX DG' ? CFG.SLA_DAYS.EX_DG : CFG.SLA_DAYS.DEFAULT;
    return (r.umurHari || 0) > lim;
  }

  function displayPetugasLabel(kode, nama) {
    if (state.showCodeOnly && kode) return kode;
    if (kode && nama) return kode + ' | ' + nama;
    return nama || kode || 'BELUM DI-ASSIGN';
  }

  function formatTeamMembers(teamName) {
    if (!state.data || !state.data.petugas) return '';
    var list = state.data.petugas.filter(function (p) { return p.team === teamName; });
    if (!list.length) return '';
    return list.map(function (p) {
      return state.showCodeOnly ? p.kode : p.nama;
    }).join(', ');
  }

  // ---- AUTH & LOGIN ----
  function initLoginUI() {
    var roleTabs = document.querySelectorAll('.role-tab');
    var selectedRole = 'VIEWER';

    roleTabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        roleTabs.forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        selectedRole = btn.getAttribute('data-role');
        $('loginUser').placeholder = selectedRole === 'ADMIN' ? 'admin' : 'viewer';
      });
    });

    $('togglePinBtn').addEventListener('click', function () {
      var inp = $('loginPin');
      var isPw = inp.type === 'password';
      inp.type = isPw ? 'text' : 'password';
      this.textContent = isPw ? 'Tutup' : 'Lihat';
    });

    if (!CFG.GAS_API_URL) {
      $('demoNotice').classList.remove('hidden');
      $('btnDemoAdmin').addEventListener('click', function () { enterDemoMode('ADMIN'); });
      $('btnDemoViewer').addEventListener('click', function () { enterDemoMode('VIEWER'); });
    }

    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      handleLogin(selectedRole);
    });
  }

  function showLoginError(msg) {
    var el = $('loginError');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function enterDemoMode(role) {
    state.user = {
      username: role === 'ADMIN' ? 'admin' : 'viewer',
      nama: role === 'ADMIN' ? 'Admin Yanbung' : 'Supervisor ULP',
      role: role,
      token: 'DEMO_TOKEN'
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
    loadDataAndEnter(false);
  }

  function handleLogin(selectedRole) {
    var username = $('loginUser').value.trim();
    var pin = $('loginPin').value.trim();
    $('loginError').classList.add('hidden');

    if (!username || !pin) {
      showLoginError('Username dan PIN wajib diisi.');
      return;
    }

    if (!CFG.GAS_API_URL) {
      var uLow = username.toLowerCase();
      if ((uLow === 'admin' || uLow === 'viewer') && pin === '123456') {
        var r = uLow === 'admin' ? 'ADMIN' : 'VIEWER';
        if (selectedRole === 'ADMIN' && r !== 'ADMIN') {
          showLoginError('Akun ini tidak memiliki hak akses Admin.');
          return;
        }
        enterDemoMode(r);
      } else {
        showLoginError('Mode offline: gunakan admin / 123456 atau viewer / 123456.');
      }
      return;
    }

    var btn = $('btnLoginSubmit');
    btn.disabled = true;
    btn.textContent = 'Memverifikasi...';

    fetch(CFG.GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'login', username: username, pin: pin, role: selectedRole })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        btn.disabled = false;
        btn.textContent = 'Masuk ke Control Room';
        if (!res.ok) {
          showLoginError(res.error || 'Login gagal.');
          return;
        }
        state.user = res.user;
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        loadDataAndEnter(false);
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = 'Masuk ke Control Room';
        showLoginError('Gagal terhubung ke Apps Script: ' + err.message);
      });
  }

  function loadDataAndEnter(silent) {
    if (!CFG.GAS_API_URL || (state.user && state.user.token === 'DEMO_TOKEN')) {
      state.data = window.GANMET_DEMO_DATA;
      enterDashboardUI();
      if (silent) showToast('Data pratinjau disegarkan.');
      return;
    }

    if (!silent) showToast('Menarik data dari Google Sheets...');
    fetch(CFG.GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'getData',
        username: state.user.username,
        token: state.user.token
      })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res.ok) {
          showToast(res.error || 'Sesi berakhir. Silakan login ulang.');
          logout();
          return;
        }
        state.data = res;
        enterDashboardUI();
        if (silent) showToast('Data diperbarui (' + (res.meta.updatedAt || 'baru saja') + ').');
      })
      .catch(function (err) {
        showToast('Gagal mengambil data: ' + err.message);
      });
  }

  function enterDashboardUI() {
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');

    $('sbUserName').textContent = state.user.nama || state.user.username;
    $('sbUserRole').textContent = state.user.role;

    var isAdmin = state.user.role === 'ADMIN';
    $('tabBtnAdmin').classList.toggle('hidden', !isAdmin);
    if (!isAdmin && state.activeTab === 'admin') state.activeTab = 'ringkasan';

    populateFilters();
    renderAll();
  }

  function logout() {
    if (state.autoRefreshTimer) {
      clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
      state.autoRefreshOn = false;
    }
    sessionStorage.removeItem(SESSION_KEY);
    state.user = null;
    $('appView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    $('loginPin').value = '';
  }

  // ---- FILTERS ----
  function populateFilters() {
    var rows = (state.data && state.data.rows) ? state.data.rows : [];
    var months = {};
    rows.forEach(function (r) {
      if (r.tglCetak && r.tglCetak.length >= 7) months[r.tglCetak.slice(0, 7)] = true;
    });

    var mSel = $('filterBulan');
    var prevM = state.filterBulan;
    mSel.innerHTML = '<option value="ALL">Semua Periode</option>';
    Object.keys(months).sort().reverse().forEach(function (m) {
      var opt = document.createElement('option');
      opt.value = m;
      opt.textContent = 'Periode ' + m;
      mSel.appendChild(opt);
    });
    mSel.value = months[prevM] ? prevM : 'ALL';
    state.filterBulan = mSel.value;

    var teams = {};
    ((state.data && state.data.petugas) || []).forEach(function (p) { if (p.team) teams[p.team] = true; });
    rows.forEach(function (r) { if (r.team && r.team !== 'UNASSIGNED') teams[r.team] = true; });

    var tSel = $('filterTeam');
    var prevT = state.filterTeam;
    tSel.innerHTML = '<option value="ALL">Semua Team (10 Regu)</option>';
    Object.keys(teams).sort(function (a, b) {
      return (parseInt(a.replace(/\D/g, ''), 10) || 99) - (parseInt(b.replace(/\D/g, ''), 10) || 99);
    }).forEach(function (t) {
      var opt = document.createElement('option');
      opt.value = t;
      var mem = formatTeamMembers(t);
      opt.textContent = mem ? (t + ' — ' + mem) : t;
      tSel.appendChild(opt);
    });
    tSel.value = teams[prevT] ? prevT : 'ALL';
    state.filterTeam = tSel.value;
  }

  function getPeriodTeamRows() {
    var rows = (state.data && state.data.rows) ? state.data.rows : [];
    return rows.filter(function (r) {
      if (state.filterBulan !== 'ALL' && (!r.tglCetak || r.tglCetak.slice(0, 7) !== state.filterBulan)) return false;
      if (state.filterTeam !== 'ALL' && r.team !== state.filterTeam) return false;
      return true;
    });
  }

  function getFilteredRows() {
    var rows = getPeriodTeamRows();
    return rows.filter(function (r) {
      if (state.filterKategori !== 'ALL' && normalizeCategory(r.kategori) !== state.filterKategori) return false;
      return true;
    });
  }

  // ---- RENDER MASTER ----
  function renderAll() {
    if (!state.data) return;
    var baseRows = getPeriodTeamRows();
    var filteredRows = getFilteredRows();

    renderHeroBento(baseRows, filteredRows);
    renderCategoryTabs();
    renderSyncExportBadge();
    renderTabVisibility();
    renderTeamTable(filteredRows);
    renderMatrixTable(baseRows);
    renderTrends(filteredRows);
    if (state.user && state.user.role === 'ADMIN') {
      renderAdminPanel(filteredRows);
    }
  }

  function renderSyncExportBadge() {
    var tag = $('pngActiveTag');
    if (state.filterKategori !== 'ALL') {
      tag.textContent = state.filterKategori;
      tag.classList.remove('hidden');
    } else {
      tag.classList.add('hidden');
    }

    document.querySelectorAll('[data-png]').forEach(function (btn) {
      var target = btn.getAttribute('data-png');
      btn.classList.toggle('dd-highlight', target === state.filterKategori);
    });

    $('btnToggleSla').classList.toggle('active', state.onlySla);
    $('btnHeroFilterSla').classList.toggle('active', state.onlySla);
    $('btnHeroFilterSla').textContent = state.onlySla
      ? 'Menampilkan Hanya Lewat SLA (Klik untuk Reset)'
      : 'Tampilkan Hanya Lewat SLA';
  }

  function renderHeroBento(baseRows, activeRows) {
    var today = todayIso();
    var total = activeRows.length;
    var selesai = 0;
    var harian = 0;
    var overSlaCount = 0;
    var overSlaPetugas = {};
    var unassigned = 0;

    activeRows.forEach(function (r) {
      if (r.status === 'SELESAI') {
        selesai++;
        if (r.tglPasang === today) harian++;
      } else {
        if (isRowOverSla(r)) {
          overSlaCount++;
          overSlaPetugas[r.kode || r.namaPetugas || 'UNASSIGNED'] = true;
        }
      }
      if (r.team === 'UNASSIGNED') unassigned++;
    });

    var sisa = total - selesai;
    var pct = pctValue(selesai, total);
    var offset = DONUT_CIRC * (1 - Math.min(100, pct) / 100);

    $('heroDonutArc').style.strokeDashoffset = offset.toFixed(2);
    $('heroDonutArc').style.stroke = pct >= 95 ? '#10B981' : (pct >= 65 ? '#22D3EE' : '#F59E0B');
    $('heroDonutPct').textContent = formatPct(selesai, total);
    $('heroPeriodLabel').textContent =
      (state.filterBulan === 'ALL' ? 'Semua Periode' : ('Periode ' + state.filterBulan)) +
      (state.filterKategori === 'ALL' ? '' : (' · Kategori ' + state.filterKategori));

    $('kpiTotal').textContent = total.toLocaleString('id-ID');
    $('kpiRealisasi').textContent = selesai.toLocaleString('id-ID');
    $('kpiHarian').textContent = harian.toLocaleString('id-ID');
    $('heroDeltaBadge').textContent = '+' + harian + ' PK hari ini';

    $('kpiSisa').textContent = sisa.toLocaleString('id-ID');
    $('kpiSisaSub').textContent = formatPct(sisa, total) + ' dari total PK';
    $('kpiOverSla').textContent = overSlaCount.toLocaleString('id-ID');
    $('kpiOverSlaSub').textContent = Object.keys(overSlaPetugas).length + ' petugas terdampak';

    // Sync & stale warning
    var updated = (state.data.meta && state.data.meta.updatedAt) ? state.data.meta.updatedAt : 'Offline Demo';
    $('lastUpdated').textContent = 'Sync ' + updated;
    var isStale = total > 0 && harian === 0;
    $('staleDataBadge').classList.toggle('hidden', !isStale);
    $('syncDot').classList.toggle('stale', isStale);

    // Unassigned alert
    var alertBox = $('unassignedAlert');
    if (unassigned > 0) {
      $('unassignedText').textContent = unassigned + ' PK belum terpetakan ke Petugas/Team. Lengkapi kolom PETUGAS di DB_GANMET.';
      alertBox.classList.remove('hidden');
    } else {
      alertBox.classList.add('hidden');
    }

    // 5-Category Cross-Filter Bars (calculated from baseRows so user sees all 5 categories)
    var catWrap = $('heroCatBars');
    catWrap.innerHTML = '';
    $('btnResetCatFilter').classList.toggle('hidden', state.filterKategori === 'ALL');

    CFG.CATEGORIES.forEach(function (cat) {
      var list = baseRows.filter(function (r) { return normalizeCategory(r.kategori) === cat; });
      var t = list.length;
      var ok = list.filter(function (r) { return r.status === 'SELESAI'; }).length;
      var p = pctValue(ok, t);
      var fillColor = p >= 95 ? '#10B981' : (p >= 65 ? '#22D3EE' : '#F59E0B');

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hcat-row' + (state.filterKategori === cat ? ' active' : '');
      btn.innerHTML =
        '<span class="hcat-name">' + esc(cat) + '</span>' +
        '<span class="hcat-bar-track"><span class="hcat-bar-fill" style="width:' + Math.min(100, p).toFixed(1) + '%;background:' + fillColor + '"></span></span>' +
        '<span class="hcat-meta">' + ok + '/' + t + '<strong>' + formatPct(ok, t) + '</strong></span>';

      btn.addEventListener('click', function () {
        state.filterKategori = (state.filterKategori === cat) ? 'ALL' : cat;
        renderAll();
      });
      catWrap.appendChild(btn);
    });
  }

  function renderCategoryTabs() {
    var wrap = $('catTabs');
    var cats = ['ALL'].concat(CFG.CATEGORIES);
    wrap.innerHTML = '';
    cats.forEach(function (cat) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-pill' + (state.filterKategori === cat ? ' active' : '');
      btn.textContent = cat === 'ALL' ? 'Semua Kategori' : cat;
      btn.addEventListener('click', function () {
        state.filterKategori = cat;
        renderAll();
      });
      wrap.appendChild(btn);
    });
  }

  function renderTabVisibility() {
    document.querySelectorAll('.nav-tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === state.activeTab);
    });
    ['ringkasan', 'matriks', 'tren', 'admin'].forEach(function (t) {
      var pane = $('pane-' + t);
      if (pane) pane.classList.toggle('hidden', state.activeTab !== t);
    });
  }

  // ---- TAB 1: TEAM & PETUGAS TABLE + STICKY FOOTER ----
  function renderTeamTable(rows) {
    var today = todayIso();
    var teamMap = {};

    ((state.data && state.data.petugas) || []).forEach(function (p) {
      if (state.filterTeam !== 'ALL' && p.team !== state.filterTeam) return;
      if (!teamMap[p.team]) {
        teamMap[p.team] = { team: p.team, pk: 0, harian: 0, selesai: 0, sisa: 0, maxUmur: 0, hasSla: false, members: {} };
      }
      teamMap[p.team].members[p.kode] = {
        kode: p.kode, nama: p.nama, team: p.team,
        pk: 0, harian: 0, selesai: 0, sisa: 0, maxUmur: 0, hasSla: false, rows: []
      };
    });

    rows.forEach(function (r) {
      var tKey = r.team || 'UNASSIGNED';
      if (!teamMap[tKey]) {
        teamMap[tKey] = { team: tKey, pk: 0, harian: 0, selesai: 0, sisa: 0, maxUmur: 0, hasSla: false, members: {} };
      }
      var tm = teamMap[tKey];
      tm.pk++;
      var mKey = r.kode || r.namaPetugas || 'BELUM DI-ASSIGN';
      if (!tm.members[mKey]) {
        tm.members[mKey] = {
          kode: r.kode || '', nama: r.namaPetugas || 'BELUM DI-ASSIGN', team: tKey,
          pk: 0, harian: 0, selesai: 0, sisa: 0, maxUmur: 0, hasSla: false, rows: []
        };
      }
      var mem = tm.members[mKey];
      mem.pk++;
      mem.rows.push(r);

      if (r.status === 'SELESAI') {
        tm.selesai++; mem.selesai++;
        if (r.tglPasang === today) { tm.harian++; mem.harian++; }
      } else {
        tm.sisa++; mem.sisa++;
        if ((r.umurHari || 0) > tm.maxUmur) tm.maxUmur = r.umurHari || 0;
        if ((r.umurHari || 0) > mem.maxUmur) mem.maxUmur = r.umurHari || 0;
        if (isRowOverSla(r)) {
          tm.hasSla = true;
          mem.hasSla = true;
        }
      }
    });

    var teamList = Object.values(teamMap).filter(function (t) {
      if (state.onlySla && !t.hasSla) return false;
      return t.pk > 0 || state.filterKategori === 'ALL';
    }).sort(function (a, b) {
      if (a.team === 'UNASSIGNED') return 1;
      if (b.team === 'UNASSIGNED') return -1;
      return (parseInt(a.team.replace(/\D/g, ''), 10) || 99) - (parseInt(b.team.replace(/\D/g, ''), 10) || 99);
    });

    var tbody = $('teamTableBody');
    var tfoot = $('teamTableFoot');
    tbody.innerHTML = '';
    tfoot.innerHTML = '';

    if (!teamList.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:24px;color:#64748B">Tidak ada data sesuai filter aktif.</td></tr>';
      return;
    }

    var totPk = 0, totHr = 0, totOk = 0, totSisa = 0, maxU = 0;

    teamList.forEach(function (t) {
      totPk += t.pk; totHr += t.harian; totOk += t.selesai; totSisa += t.sisa;
      if (t.maxUmur > maxU) maxU = t.maxUmur;

      var p = pctValue(t.selesai, t.pk);
      var cls = pctClass(p);
      var isExp = !!state.expandedTeams[t.team] || state.onlySla;
      var membersText = t.team === 'UNASSIGNED' ? 'Belum di-assign' : formatTeamMembers(t.team);

      var tr = document.createElement('tr');
      tr.className = 'team-row' + (isExp ? ' expanded' : '') + (t.hasSla ? ' row-sla' : '');
      tr.innerHTML =
        '<td><span class="team-chevron">&#9654;</span><span class="team-badge">' + esc(t.team) + '</span></td>' +
        '<td>' + esc(membersText) + '</td>' +
        '<td class="num">' + t.pk + '</td>' +
        '<td class="num">' + t.harian + '</td>' +
        '<td class="num"><strong>' + t.selesai + '</strong></td>' +
        '<td class="num">' + (t.sisa > 0 ? '<strong style="color:#DC2626">' + t.sisa + '</strong>' : '0') + '</td>' +
        '<td><div class="prog-cell"><div class="prog-track"><div class="prog-fill fill-' + cls + '" style="width:' + Math.min(100, p).toFixed(1) + '%"></div></div><span class="pill pill-' + cls + '">' + formatPct(t.selesai, t.pk) + '</span></div></td>' +
        '<td class="num">' + (t.maxUmur > 0 ? '<span class="pill ' + (t.hasSla ? 'pill-err' : 'pill-neutral') + '">' + t.maxUmur + ' hr</span>' : '-') + '</td>';

      tr.addEventListener('click', function () {
        state.expandedTeams[t.team] = !state.expandedTeams[t.team];
        renderTeamTable(rows);
      });
      tbody.appendChild(tr);

      if (isExp) {
        var memList = Object.values(t.members).filter(function (m) {
          if (state.onlySla && !m.hasSla) return false;
          return m.pk > 0 || state.filterKategori === 'ALL';
        }).sort(function (a, b) {
          return String(a.kode).localeCompare(String(b.kode));
        });

        memList.forEach(function (m) {
          var mp = pctValue(m.selesai, m.pk);
          var mcls = pctClass(mp);
          var mtr = document.createElement('tr');
          mtr.className = 'member-row' + (m.hasSla ? ' row-sla' : '');
          mtr.innerHTML =
            '<td style="padding-left:28px;color:#64748B" class="mono">' + esc(m.kode || '-') + '</td>' +
            '<td><button type="button" class="member-link">' + esc(displayPetugasLabel(m.kode, m.nama)) + '</button></td>' +
            '<td class="num">' + m.pk + '</td>' +
            '<td class="num">' + m.harian + '</td>' +
            '<td class="num">' + m.selesai + '</td>' +
            '<td class="num">' + (m.sisa > 0 ? '<strong style="color:#DC2626">' + m.sisa + '</strong>' : '0') + '</td>' +
            '<td><div class="prog-cell"><div class="prog-track"><div class="prog-fill fill-' + mcls + '" style="width:' + Math.min(100, mp).toFixed(1) + '%"></div></div><span class="pill pill-' + mcls + '">' + formatPct(m.selesai, m.pk) + '</span></div></td>' +
            '<td class="num">' + (m.maxUmur > 0 ? '<span class="pill ' + (m.hasSla ? 'pill-err' : 'pill-neutral') + '">' + m.maxUmur + ' hr</span>' : '-') + '</td>';

          mtr.querySelector('.member-link').addEventListener('click', function (e) {
            e.stopPropagation();
            var sisaRows = m.rows.filter(function (x) { return x.status !== 'SELESAI'; });
            openDrawer(
              m.team + ' · Detail Petugas',
              displayPetugasLabel(m.kode, m.nama),
              sisaRows,
              { pk: m.pk, selesai: m.selesai, sisa: m.sisa, pct: formatPct(m.selesai, m.pk) }
            );
          });
          tbody.appendChild(mtr);
        });
      }
    });

    // Sticky Footer Total Row
    var totPct = formatPct(totOk, totPk);
    tfoot.innerHTML =
      '<tr class="total-row">' +
      '<td>TOTAL ULP</td>' +
      '<td>' + teamList.length + ' Regu Ditampilkan' + (state.onlySla ? ' (Filter Lewat SLA)' : '') + '</td>' +
      '<td class="num">' + totPk + '</td>' +
      '<td class="num">' + totHr + '</td>' +
      '<td class="num">' + totOk + '</td>' +
      '<td class="num">' + totSisa + '</td>' +
      '<td><span class="pill pill-ok" style="background:rgba(34,211,238,0.2);color:#67E8F9">' + totPct + ' Tuntas</span></td>' +
      '<td class="num">' + (maxU > 0 ? maxU + ' hr' : '-') + '</td>' +
      '</tr>';
  }

  // ---- TAB 2: MATRIKS 5 KATEGORI ----
  function renderMatrixTable(rows) {
    var tbody = $('matrixTableBody');
    tbody.innerHTML = '';
    var gPk = 0, gOk = 0, gKen = 0, gSisa = 0, gMax = 0;

    CFG.CATEGORIES.forEach(function (cat) {
      var list = rows.filter(function (r) { return normalizeCategory(r.kategori) === cat; });
      var pk = list.length;
      var ok = list.filter(function (r) { return r.status === 'SELESAI'; }).length;
      var ken = list.filter(function (r) { return r.status === 'KENDALA'; }).length;
      var sisa = pk - ok;
      var maxU = 0;
      list.forEach(function (r) {
        if (r.status !== 'SELESAI' && (r.umurHari || 0) > maxU) maxU = r.umurHari || 0;
      });
      gPk += pk; gOk += ok; gKen += ken; gSisa += sisa;
      if (maxU > gMax) gMax = maxU;

      var p = pctValue(ok, pk);
      var cls = pctClass(p);
      var lim = cat === 'EX DG' ? CFG.SLA_DAYS.EX_DG : CFG.SLA_DAYS.DEFAULT;

      var tr = document.createElement('tr');
      if (maxU > lim) tr.className = 'row-sla';
      tr.innerHTML =
        '<td><strong>' + esc(cat) + '</strong></td>' +
        '<td class="num">' + pk + '</td>' +
        '<td class="num"><strong>' + ok + '</strong></td>' +
        '<td class="num">' + ken + '</td>' +
        '<td class="num">' + (sisa > 0 ? '<strong style="color:#DC2626">' + sisa + '</strong>' : '0') + '</td>' +
        '<td><div class="prog-cell"><div class="prog-track"><div class="prog-fill fill-' + cls + '" style="width:' + Math.min(100, p).toFixed(1) + '%"></div></div><span class="pill pill-' + cls + '">' + formatPct(ok, pk) + '</span></div></td>' +
        '<td class="num">' + (maxU > 0 ? '<span class="pill ' + (maxU > lim ? 'pill-err' : 'pill-neutral') + '">' + maxU + ' hr</span>' : '-') + '</td>';
      tbody.appendChild(tr);
    });

    var trTot = document.createElement('tr');
    trTot.style.background = '#F1F5F9';
    trTot.style.fontWeight = '700';
    trTot.innerHTML =
      '<td>TOTAL 5 KATEGORI</td>' +
      '<td class="num">' + gPk + '</td>' +
      '<td class="num">' + gOk + '</td>' +
      '<td class="num">' + gKen + '</td>' +
      '<td class="num" style="color:#DC2626">' + gSisa + '</td>' +
      '<td><span class="pill pill-' + pctClass(pctValue(gOk, gPk)) + '">' + formatPct(gOk, gPk) + '</span></td>' +
      '<td class="num">' + (gMax > 0 ? gMax + ' hr' : '-') + '</td>';
    tbody.appendChild(trTot);
  }

  // ---- TAB 3: TREN HARIAN & MINGGUAN ----
  function renderTrends(rows) {
    var byDate = {};
    rows.forEach(function (r) {
      if (r.status === 'SELESAI' && r.tglPasang) {
        byDate[r.tglPasang] = (byDate[r.tglPasang] || 0) + 1;
      }
    });
    var dates = Object.keys(byDate).sort().slice(-14);
    var chart = $('dailyBarChart');
    chart.innerHTML = '';

    if (!dates.length) {
      chart.innerHTML = '<div style="margin:auto;color:#64748B">Belum ada data realisasi tanggal pasang.</div>';
    } else {
      var maxV = Math.max.apply(null, dates.map(function (d) { return byDate[d]; })) || 1;
      dates.forEach(function (d) {
        var v = byDate[d];
        var h = Math.max(8, Math.round((v / maxV) * 145));
        var col = document.createElement('div');
        col.className = 'bar-col';
        col.innerHTML =
          '<div class="bar-val">' + v + '</div>' +
          '<div class="bar-rect" style="height:' + h + 'px"></div>' +
          '<div class="bar-lbl">' + d.slice(5) + '</div>';
        chart.appendChild(col);
      });
    }

    // Weekly breakdown by Team
    var wkMap = {};
    rows.forEach(function (r) {
      var t = r.team || 'UNASSIGNED';
      if (!wkMap[t]) wkMap[t] = { team: t, w: [[0,0],[0,0],[0,0],[0,0]], tot: 0, ok: 0 };
      var day = r.tglCetak ? parseInt(r.tglCetak.slice(8, 10), 10) : 1;
      var wi = Math.min(3, Math.floor((day - 1) / 7));
      wkMap[t].w[wi][0]++;
      wkMap[t].tot++;
      if (r.status === 'SELESAI') { wkMap[t].w[wi][1]++; wkMap[t].ok++; }
    });

    var tbody = $('lm3TableBody');
    tbody.innerHTML = '';
    Object.values(wkMap).sort(function (a, b) {
      return (parseInt(a.team.replace(/\D/g, ''), 10) || 99) - (parseInt(b.team.replace(/\D/g, ''), 10) || 99);
    }).forEach(function (t) {
      var tr = document.createElement('tr');
      var cells = t.w.map(function (pair) {
        return '<td class="num">' + (pair[0] ? (pair[1] + '/' + pair[0]) : '-') + '</td>';
      }).join('');
      var p = pctValue(t.ok, t.tot);
      tr.innerHTML =
        '<td><strong>' + esc(t.team) + '</strong></td>' +
        '<td>' + esc(formatTeamMembers(t.team) || '-') + '</td>' +
        cells +
        '<td class="num"><span class="pill pill-' + pctClass(p) + '">' + formatPct(t.ok, t.tot) + '</span></td>';
      tbody.appendChild(tr);
    });
  }

  // ---- TAB 4: PANEL ADMIN & PEMERATAAN BEBAN REGU ----
  function renderAdminPanel(rows) {
    var sisaRows = rows.filter(function (r) { return r.status !== 'SELESAI'; });
    var aman = 0, waspada = 0, kritis = 0;

    sisaRows.forEach(function (r) {
      if (isRowOverSla(r)) kritis++;
      else if ((r.umurHari || 0) >= 2) waspada++;
      else aman++;
    });

    $('admAman').textContent = aman;
    $('admWaspada').textContent = waspada;
    $('admKritis').textContent = kritis;

    // 1. Pemerataan Beban Regu (Workload Balance)
    renderTeamWorkloadBalance(rows);

    // 2. Aging Table
    var agingList = sisaRows.filter(function (r) { return (r.umurHari || 0) > state.agingThreshold; })
      .sort(function (a, b) { return (b.umurHari || 0) - (a.umurHari || 0); });
    $('agingCountLabel').textContent = agingList.length + ' sisa PK melampaui ' + state.agingThreshold + ' hari';

    var aBody = $('agingTableBody');
    aBody.innerHTML = '';
    if (!agingList.length) {
      aBody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:18px;color:#64748B">Tidak ada sisa PK melampaui ' + state.agingThreshold + ' hari.</td></tr>';
    } else {
      agingList.slice(0, 60).forEach(function (r) {
        var tr = document.createElement('tr');
        tr.className = 'row-sla';
        tr.innerHTML =
          '<td class="mono">' + esc(r.idpel) + '</td>' +
          '<td><strong>' + esc(r.nama) + '</strong><div style="font-size:11px;color:#64748B">' + esc(r.gardu || r.alamat || '-') + '</div></td>' +
          '<td><span class="pill pill-neutral">' + esc(normalizeCategory(r.kategori)) + '</span></td>' +
          '<td>' + esc(displayPetugasLabel(r.kode, r.namaPetugas)) + '<div style="font-size:11px;color:#64748B">' + esc(r.team) + '</div></td>' +
          '<td class="num"><span class="pill pill-err">' + (r.umurHari || 0) + ' hr</span></td>' +
          '<td>' + esc(r.kendala || '-') + '</td>';
        aBody.appendChild(tr);
      });
    }

    // 3. Evaluasi Kemampuan & Beban Petugas
    var perfMap = {};
    rows.forEach(function (r) {
      var k = r.kode || r.namaPetugas || 'UNASSIGNED';
      if (!perfMap[k]) {
        perfMap[k] = {
          kode: r.kode, nama: r.namaPetugas, team: r.team,
          pk: 0, selesai: 0, sisa: 0, leadSum: 0, days: {}, catsDone: {}, lastDone: ''
        };
      }
      var m = perfMap[k];
      m.pk++;
      if (r.status === 'SELESAI') {
        m.selesai++;
        m.leadSum += (r.umurHari || 0);
        if (r.tglPasang) {
          m.days[r.tglPasang] = true;
          if (r.tglPasang > m.lastDone) m.lastDone = r.tglPasang;
        }
        var c = normalizeCategory(r.kategori);
        m.catsDone[c] = (m.catsDone[c] || 0) + 1;
      } else {
        m.sisa++;
      }
    });

    var perfList = Object.values(perfMap).sort(function (a, b) {
      return pctValue(b.selesai, b.pk) - pctValue(a.selesai, a.pk);
    });

    var pBody = $('perfTableBody');
    pBody.innerHTML = '';
    perfList.forEach(function (m) {
      var activeDays = Math.max(1, Object.keys(m.days).length);
      var cap = (m.selesai / activeDays).toFixed(1).replace('.', ',');
      var lead = m.selesai ? (m.leadSum / m.selesai).toFixed(1).replace('.', ',') + ' hr' : '-';
      var bestCat = '-';
      var bestN = 0;
      Object.keys(m.catsDone).forEach(function (c) {
        if (m.catsDone[c] > bestN) { bestN = m.catsDone[c]; bestCat = c; }
      });

      var bebanPill = '<span class="pill pill-ok">Normal</span>';
      if (m.sisa >= 15) bebanPill = '<span class="pill pill-err">Overload</span>';
      else if (m.sisa >= 8) bebanPill = '<span class="pill pill-warn">Padat</span>';

      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td><strong>' + esc(displayPetugasLabel(m.kode, m.nama)) + '</strong></td>' +
        '<td>' + esc(m.team) + '</td>' +
        '<td class="num">' + m.selesai + '/' + m.pk + ' (' + formatPct(m.selesai, m.pk) + ')</td>' +
        '<td class="num">' + cap + ' PK/hr</td>' +
        '<td class="num">' + lead + '</td>' +
        '<td class="num">' + m.sisa + '</td>' +
        '<td>' + esc(bestCat) + '</td>' +
        '<td>' + bebanPill + '</td>';
      pBody.appendChild(tr);
    });

    // 4. Kendala Breakdown
    var kenMap = {};
    sisaRows.forEach(function (r) {
      var k = r.kendala ? r.kendala.toUpperCase() : 'BELUM ADA KETERANGAN';
      kenMap[k] = (kenMap[k] || 0) + 1;
    });
    var kenEntries = Object.entries(kenMap).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 7);
    var kWrap = $('kendalaBars');
    kWrap.innerHTML = '';
    var maxK = kenEntries.length ? kenEntries[0][1] : 1;
    kenEntries.forEach(function (pair) {
      var item = document.createElement('div');
      item.className = 'hbar-item';
      item.innerHTML =
        '<div class="hbar-top"><span>' + esc(pair[0]) + '</span><strong>' + pair[1] + ' PK</strong></div>' +
        '<div class="hbar-track"><div class="hbar-fill" style="width:' + Math.round((pair[1] / maxK) * 100) + '%"></div></div>';
      kWrap.appendChild(item);
    });

    // 5. Briefing Pagi (Top 3 & Stagnan)
    var top3 = perfList.filter(function (m) { return m.pk >= 3; }).slice(0, 3);
    var topWrap = $('topPerformerList');
    topWrap.innerHTML = top3.length ? top3.map(function (m, i) {
      return '<div class="brief-row"><span><strong>#' + (i + 1) + '</strong> ' + esc(displayPetugasLabel(m.kode, m.nama)) + ' (' + esc(m.team) + ')</span><span class="pill pill-ok">' + m.selesai + '/' + m.pk + ' (' + formatPct(m.selesai, m.pk) + ')</span></div>';
    }).join('') : '<div style="color:#64748B;font-size:12px">Belum cukup data.</div>';

    var today = todayIso();
    var stagnan = perfList.filter(function (m) {
      if (m.sisa === 0) return false;
      if (!m.lastDone) return true;
      var diff = Math.round((new Date(today + 'T00:00:00') - new Date(m.lastDone + 'T00:00:00')) / 86400000);
      return diff >= 2;
    }).slice(0, 5);
    var stagWrap = $('stagnanList');
    stagWrap.innerHTML = stagnan.length ? stagnan.map(function (m) {
      return '<div class="brief-row"><span>' + esc(displayPetugasLabel(m.kode, m.nama)) + ' (' + esc(m.team) + ')</span><span class="pill pill-err">Sisa ' + m.sisa + ' PK</span></div>';
    }).join('') : '<div style="color:#166534;font-size:12px">Semua petugas aktif menyelesaikan PK.</div>';
  }

  function renderTeamWorkloadBalance(rows) {
    var map = {};
    ((state.data && state.data.petugas) || []).forEach(function (p) {
      if (!map[p.team]) map[p.team] = { team: p.team, sisa: 0, pk: 0, overSla: 0 };
    });
    rows.forEach(function (r) {
      if (!r.team || r.team === 'UNASSIGNED') return;
      if (!map[r.team]) map[r.team] = { team: r.team, sisa: 0, pk: 0, overSla: 0 };
      map[r.team].pk++;
      if (r.status !== 'SELESAI') {
        map[r.team].sisa++;
        if (isRowOverSla(r)) map[r.team].overSla++;
      }
    });

    var list = Object.values(map).sort(function (a, b) {
      return (parseInt(a.team.replace(/\D/g, ''), 10) || 99) - (parseInt(b.team.replace(/\D/g, ''), 10) || 99);
    });
    var totalSisa = list.reduce(function (s, t) { return s + t.sisa; }, 0);
    var avg = list.length ? (totalSisa / list.length) : 0;
    var maxSisa = Math.max.apply(null, list.map(function (t) { return t.sisa; }).concat([1]));

    $('workloadAvgLabel').textContent =
      'Rata-rata sisa ULP: ' + avg.toFixed(1).replace('.', ',') + ' PK/regu · Gunakan indikator Overload & Longgar untuk pembagian SPK besok';

    var grid = $('teamWorkloadGrid');
    grid.innerHTML = '';
    list.forEach(function (t) {
      var statusCls = 'wl-bal';
      var pill = '<span class="pill pill-neutral">Seimbang</span>';
      var fillCol = '#0072CE';

      if (t.sisa >= avg * 1.3 && t.sisa >= 5) {
        statusCls = 'wl-over';
        pill = '<span class="pill pill-err">Overload</span>';
        fillCol = '#EF4444';
      } else if (t.sisa <= avg * 0.65) {
        statusCls = 'wl-light';
        pill = '<span class="pill pill-ok">Longgar</span>';
        fillCol = '#10B981';
      }

      var card = document.createElement('div');
      card.className = 'wl-card ' + statusCls;
      card.innerHTML =
        '<div class="wl-top"><span class="wl-team">' + esc(t.team) + '</span>' + pill + '</div>' +
        '<div class="wl-members">' + esc(formatTeamMembers(t.team) || '-') + '</div>' +
        '<div class="wl-bar"><div class="wl-fill" style="width:' + Math.round((t.sisa / maxSisa) * 100) + '%;background:' + fillCol + '"></div></div>' +
        '<div class="wl-meta"><span>Sisa: <strong>' + t.sisa + ' PK</strong></span><span>Lewat SLA: <strong>' + t.overSla + '</strong></span></div>';
      grid.appendChild(card);
    });
  }

  // ---- SLIDE-OVER DRAWER ----
  function openDrawer(eyebrow, title, rows, kpi) {
    state.drawerRows = rows || [];
    $('drawerEyebrow').textContent = eyebrow || 'Detail Sisa PK';
    $('drawerTitle').textContent = title || 'Daftar PK';
    $('drawerSearch').value = '';

    var strip = $('drawerKpiStrip');
    if (kpi) {
      strip.classList.remove('hidden');
      strip.innerHTML =
        '<div class="dkpi"><span class="dkpi-lbl">PK Turun</span><strong class="dkpi-val">' + kpi.pk + '</strong></div>' +
        '<div class="dkpi"><span class="dkpi-lbl">Selesai</span><strong class="dkpi-val" style="color:#166534">' + kpi.selesai + '</strong></div>' +
        '<div class="dkpi"><span class="dkpi-lbl">Sisa</span><strong class="dkpi-val" style="color:#DC2626">' + kpi.sisa + '</strong></div>' +
        '<div class="dkpi"><span class="dkpi-lbl">% Tuntas</span><strong class="dkpi-val">' + esc(kpi.pct) + '</strong></div>';
    } else {
      strip.classList.add('hidden');
    }

    renderDrawerRows('');
    $('detailDrawer').classList.remove('hidden');
  }

  function closeDrawer() {
    $('detailDrawer').classList.add('hidden');
  }

  function renderDrawerRows(query) {
    var q = String(query || '').trim().toLowerCase();
    var list = state.drawerRows.filter(function (r) {
      if (!q) return true;
      var hay = [r.idpel, r.noAgenda, r.nama, r.gardu, r.alamat, r.kategori, r.kendala].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    }).sort(function (a, b) { return (b.umurHari || 0) - (a.umurHari || 0); });

    var tbody = $('drawerTableBody');
    tbody.innerHTML = '';
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:24px;color:#64748B">Tidak ada sisa PK yang cocok.</td></tr>';
      return;
    }

    list.forEach(function (r) {
      var over = isRowOverSla(r);
      var tr = document.createElement('tr');
      if (over) tr.className = 'row-sla';
      tr.innerHTML =
        '<td><div class="mono" style="font-weight:700;color:#0F172A">' + esc(r.idpel) + '</div>' +
        '<div style="font-weight:600">' + esc(r.nama) + '</div>' +
        '<div style="font-size:11px;color:#64748B">' + esc(r.gardu ? ('Gardu ' + r.gardu + ' · ') : '') + esc(r.alamat || '-') + '</div></td>' +
        '<td><span class="pill pill-neutral">' + esc(normalizeCategory(r.kategori)) + '</span><div style="font-size:11px;color:#64748B;margin-top:2px">' + esc(r.tglCetak || '-') + '</div></td>' +
        '<td class="num"><span class="pill ' + (over ? 'pill-err' : 'pill-warn') + '">' + (r.umurHari || 0) + ' hr</span></td>' +
        '<td>' + esc(r.kendala || '-') + '</td>';
      tbody.appendChild(tr);
    });
  }

  // ---- QUICK SEARCH IDPEL / PELANGGAN ----
  function renderQuickSearch(rawQ) {
    var q = String(rawQ || '').trim().toLowerCase();
    var panel = $('quickSearchPanel');
    var clearBtn = $('quickSearchClear');
    clearBtn.classList.toggle('hidden', !q);

    if (q.length < 2) {
      panel.classList.add('hidden');
      return;
    }

    var all = (state.data && state.data.rows) ? state.data.rows : [];
    var hits = all.filter(function (r) {
      var hay = [r.idpel, r.noAgenda, r.nama, r.gardu, r.alamat].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    }).slice(0, 12);

    panel.innerHTML = '';
    if (!hits.length) {
      panel.innerHTML = '<div class="qs-empty">IDPEL / pelanggan tidak ditemukan.</div>';
    } else {
      hits.forEach(function (r) {
        var pillCls = r.status === 'SELESAI' ? 'pill-ok' : (isRowOverSla(r) ? 'pill-err' : 'pill-warn');
        var item = document.createElement('div');
        item.className = 'qs-item';
        item.innerHTML =
          '<div class="qs-top"><span class="mono" style="font-weight:700">' + esc(r.idpel) + ' · ' + esc(r.nama) + '</span>' +
          '<span class="pill ' + pillCls + '">' + esc(r.status) + (r.status !== 'SELESAI' ? ' (' + (r.umurHari || 0) + ' hr)' : '') + '</span></div>' +
          '<div class="qs-sub">' + esc(normalizeCategory(r.kategori)) + ' · Petugas: <strong>' + esc(displayPetugasLabel(r.kode, r.namaPetugas)) + '</strong> (' + esc(r.team) + ') · Cetak: ' + esc(r.tglCetak || '-') + (r.kendala ? (' · Kendala: ' + esc(r.kendala)) : '') + '</div>';
        item.addEventListener('click', function () {
          panel.classList.add('hidden');
          openDrawer(r.team + ' · Hasil Pencarian', displayPetugasLabel(r.kode, r.namaPetugas), [r], null);
        });
        panel.appendChild(item);
      });
    }
    panel.classList.remove('hidden');
  }

  // ---- EXPORTS (WA, PNG 2X HIGH-DPI, CSV) ----
  function copyTextSafe(text, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast(msg || 'Disalin.');
      }).catch(function () {
        fallbackCopy(text, msg);
      });
    } else {
      fallbackCopy(text, msg);
    }
  }

  function fallbackCopy(text, msg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(msg || 'Disalin.'); }
    catch (e) { showToast('Gagal menyalin.'); }
    document.body.removeChild(ta);
  }

  function exportWhatsAppText() {
    var rows = getFilteredRows();
    var baseRows = getPeriodTeamRows();
    var today = todayIso();
    var total = rows.length;
    var selesai = rows.filter(function (r) { return r.status === 'SELESAI'; }).length;
    var harian = rows.filter(function (r) { return r.status === 'SELESAI' && r.tglPasang === today; }).length;
    var sisa = total - selesai;
    var overSla = rows.filter(isRowOverSla).length;

    // Top 3 Petugas
    var petMap = {};
    rows.forEach(function (r) {
      var k = r.kode || r.namaPetugas || 'UNASSIGNED';
      if (!petMap[k]) petMap[k] = { kode: r.kode, nama: r.namaPetugas, team: r.team, pk: 0, ok: 0 };
      petMap[k].pk++;
      if (r.status === 'SELESAI') petMap[k].ok++;
    });
    var top3 = Object.values(petMap)
      .filter(function (m) { return m.pk >= 3 && m.team !== 'UNASSIGNED'; })
      .sort(function (a, b) { return pctValue(b.ok, b.pk) - pctValue(a.ok, a.pk); })
      .slice(0, 3);

    var lines = [
      '*MONITORING GANTI METER — ' + CFG.ULP_NAME.toUpperCase() + ' (' + CFG.UNIT_CODE + ')*',
      'Update: ' + new Date().toLocaleDateString('id-ID') + ' · Target 100% PK Turun',
      '',
      'PK Turun: *' + total + '* | Selesai: *' + selesai + '* (*' + formatPct(selesai, total) + '*)',
      'Harian: *+' + harian + '* | Sisa PK: *' + sisa + '* | Lewat SLA: *' + overSla + '*',
      '',
      '*Rincian 5 Kategori:*'
    ];

    CFG.CATEGORIES.forEach(function (cat) {
      var list = baseRows.filter(function (r) { return normalizeCategory(r.kategori) === cat; });
      var ok = list.filter(function (r) { return r.status === 'SELESAI'; }).length;
      lines.push('- ' + cat + ': ' + ok + '/' + list.length + ' (' + formatPct(ok, list.length) + ')');
    });

    if (top3.length) {
      lines.push('');
      lines.push('*Top 3 Petugas:*');
      top3.forEach(function (m, i) {
        lines.push((i + 1) + '. ' + displayPetugasLabel(m.kode, m.nama) + ' (' + m.team + '): ' + m.ok + '/' + m.pk + ' (' + formatPct(m.ok, m.pk) + ')');
      });
    }

    copyTextSafe(lines.join('\n'), 'Ringkasan teks WhatsApp siap tempel berhasil disalin.');
  }

  // ---- HIGH-DPI TABULAR PNG EXPORT (DISESUAIKAN & DISETUJUI USER) ----
  function pngPctStyle(p) {
    if (p >= 95) return { tx: '#15803D', bg: '#DCFCE7' };
    if (p >= 65) return { tx: '#9A6700', bg: '#FEF3C7' };
    return { tx: '#B91C1C', bg: '#FEE2E2' };
  }

  function buildPetugasRowsForExport(rows) {
    var today = todayIso();
    var map = {};
    (state.data.petugas || []).forEach(function (p) {
      if (state.filterTeam !== 'ALL' && p.team !== state.filterTeam) return;
      map[p.kode] = {
        team: p.team, kode: p.kode, nama: p.nama,
        cats: { 'EX DG': [0, 0], 'LBKB': [0, 0], 'PASKA 1PH': [0, 0], 'LPB 1PH': [0, 0], '3PHASA': [0, 0] },
        pk: 0, harian: 0, selesai: 0, sisa: 0, maxUmur: 0
      };
    });

    rows.forEach(function (r) {
      var key = r.kode || (r.team === 'UNASSIGNED' ? 'UNASSIGNED' : r.namaPetugas);
      if (!map[key]) {
        map[key] = {
          team: r.team || 'UNASSIGNED', kode: r.kode || '-', nama: r.namaPetugas || 'BELUM DI-ASSIGN',
          cats: { 'EX DG': [0, 0], 'LBKB': [0, 0], 'PASKA 1PH': [0, 0], 'LPB 1PH': [0, 0], '3PHASA': [0, 0] },
          pk: 0, harian: 0, selesai: 0, sisa: 0, maxUmur: 0
        };
      }
      var m = map[key];
      var cat = normalizeCategory(r.kategori);
      if (!m.cats[cat]) m.cats[cat] = [0, 0];
      m.cats[cat][0]++;
      m.pk++;
      if (r.status === 'SELESAI') {
        m.cats[cat][1]++;
        m.selesai++;
        if (r.tglPasang === today) m.harian++;
      } else {
        m.sisa++;
        if ((r.umurHari || 0) > m.maxUmur) m.maxUmur = r.umurHari || 0;
      }
    });

    return Object.values(map).filter(function (m) { return m.pk > 0; }).sort(function (a, b) {
      if (a.team === 'UNASSIGNED') return 1;
      if (b.team === 'UNASSIGNED') return -1;
      var ta = parseInt(a.team.replace(/\D/g, ''), 10) || 99;
      var tb = parseInt(b.team.replace(/\D/g, ''), 10) || 99;
      if (ta !== tb) return ta - tb;
      return String(a.kode).localeCompare(String(b.kode));
    });
  }

  function exportPngAllCategories() {
    var rows = getPeriodTeamRows();
    var list = buildPetugasRowsForExport(rows);
    if (!list.length) { showToast('Tidak ada data untuk diexport.'); return; }

    var cols = [
      { t: 'TEAM', w: 86, a: 'L' },
      { t: 'KODE & PETUGAS', w: 184, a: 'L' },
      { t: 'EX DG', w: 96, a: 'C' },
      { t: 'LBKB', w: 96, a: 'C' },
      { t: 'PASKA 1PH', w: 98, a: 'C' },
      { t: 'LPB 1PH', w: 96, a: 'C' },
      { t: '3PHASA', w: 96, a: 'C' },
      { t: 'TOTAL', w: 104, a: 'C' },
      { t: 'SISA', w: 76, a: 'R' },
      { t: '% TUNTAS', w: 132, a: 'C' }
    ];
    var W = cols.reduce(function (s, c) { return s + c.w; }, 0) + 56;
    var headerH = 84, kpiH = 74, thH = 38, rowH = 34, footH = 44;
    var ky = headerH + 18;
    var ty = ky + kpiH + 18;
    var H = ty + thH + (list.length + 1) * rowH + footH + 20;

    var scale = 2;
    var canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#061A33'; ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = '#00A8E8'; ctx.fillRect(0, headerH - 4, W, 4);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 21px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('REKAP REALISASI GANTI METER — SEMUA KATEGORI', 28, 36);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '13px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('PLN ' + CFG.ULP_NAME + ' (Unit ' + CFG.UNIT_CODE + ')  ·  Update: ' + new Date().toLocaleDateString('id-ID') + '  ·  Target 100% PK Turun  ·  Format: Selesai / PK', 28, 60);

    var totPk = 0, totOk = 0, totHr = 0;
    var catTots = { 'EX DG': [0, 0], 'LBKB': [0, 0], 'PASKA 1PH': [0, 0], 'LPB 1PH': [0, 0], '3PHASA': [0, 0] };
    list.forEach(function (m) {
      totPk += m.pk; totOk += m.selesai; totHr += m.harian;
      CFG.CATEGORIES.forEach(function (c) {
        catTots[c][0] += m.cats[c][0];
        catTots[c][1] += m.cats[c][1];
      });
    });
    var totSisa = totPk - totOk;

    ctx.strokeStyle = '#CBD5E1'; ctx.strokeRect(28, ky, W - 56, kpiH);
    var kpis = [
      { l: 'TOTAL PK TURUN', v: String(totPk), s: 'Target 100% SPK', c: '#0F172A' },
      { l: 'REALISASI SELESAI', v: String(totOk), s: 'Capaian ' + formatPct(totOk, totPk), c: '#15803D' },
      { l: 'REALISASI HARI INI', v: String(totHr), s: 'Update tgl pasang', c: '#0F172A' },
      { l: 'SISA PK AKTIF', v: String(totSisa), s: 'Perlu tindak lanjut', c: totSisa > 0 ? '#B91C1C' : '#15803D' }
    ];
    var cw = (W - 56) / 4;
    kpis.forEach(function (k, i) {
      var x0 = 28 + i * cw;
      if (i > 0) {
        ctx.strokeStyle = '#E2E8F0';
        ctx.beginPath(); ctx.moveTo(x0, ky + 10); ctx.lineTo(x0, ky + kpiH - 10); ctx.stroke();
      }
      ctx.fillStyle = '#64748B'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
      ctx.fillText(k.l, x0 + 16, ky + 22);
      ctx.fillStyle = k.c; ctx.font = 'bold 24px -apple-system, Segoe UI, sans-serif';
      ctx.fillText(k.v, x0 + 16, ky + 48);
      ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif';
      ctx.fillText(k.s, x0 + 16, ky + 65);
    });

    ctx.fillStyle = '#F1F5F9'; ctx.fillRect(28, ty, W - 56, thH);
    ctx.strokeStyle = '#CBD5E1'; ctx.strokeRect(28, ty, W - 56, thH);
    var cx = 28;
    ctx.fillStyle = '#0F172A'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
    cols.forEach(function (col) {
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      var tx = col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10);
      ctx.fillText(col.t, tx, ty + 23);
      cx += col.w;
    });

    var ry = ty + thH;
    list.forEach(function (m, idx) {
      ctx.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      ctx.fillRect(28, ry, W - 56, rowH);
      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath(); ctx.moveTo(28, ry + rowH); ctx.lineTo(W - 28, ry + rowH); ctx.stroke();

      var p = pctValue(m.selesai, m.pk);
      var ps = pngPctStyle(p);
      var vals = [
        m.team,
        displayPetugasLabel(m.kode, m.nama),
        m.cats['EX DG'][0] ? m.cats['EX DG'][1] + '/' + m.cats['EX DG'][0] : '-',
        m.cats['LBKB'][0] ? m.cats['LBKB'][1] + '/' + m.cats['LBKB'][0] : '-',
        m.cats['PASKA 1PH'][0] ? m.cats['PASKA 1PH'][1] + '/' + m.cats['PASKA 1PH'][0] : '-',
        m.cats['LPB 1PH'][0] ? m.cats['LPB 1PH'][1] + '/' + m.cats['LPB 1PH'][0] : '-',
        m.cats['3PHASA'][0] ? m.cats['3PHASA'][1] + '/' + m.cats['3PHASA'][0] : '-',
        m.selesai + '/' + m.pk,
        String(m.sisa),
        formatPct(m.selesai, m.pk)
      ];

      cx = 28;
      vals.forEach(function (v, ci) {
        var col = cols[ci];
        if (ci === 9) {
          ctx.fillStyle = ps.bg;
          ctx.fillRect(cx + 16, ry + 5, col.w - 32, rowH - 10);
          ctx.fillStyle = ps.tx;
          ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(v, cx + col.w / 2, ry + 21);
        } else {
          ctx.fillStyle = ci === 8 ? (m.sisa > 0 ? '#B91C1C' : '#64748B') : (ci === 0 || ci === 7 ? '#0F172A' : '#334155');
          ctx.font = (ci === 0 || ci === 7 || (ci === 8 && m.sisa > 0)) ? 'bold 12px -apple-system, Segoe UI, sans-serif' : '12px -apple-system, Segoe UI, sans-serif';
          ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
          var tx = col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10);
          ctx.fillText(v, tx, ry + 21);
        }
        cx += col.w;
      });
      ry += rowH;
    });

    ctx.fillStyle = '#EBF3FA'; ctx.fillRect(28, ry, W - 56, rowH);
    ctx.strokeStyle = '#061A33'; ctx.strokeRect(28, ry, W - 56, rowH);
    var tvals = [
      'TOTAL', list.length + ' Petugas Aktif',
      catTots['EX DG'][1] + '/' + catTots['EX DG'][0],
      catTots['LBKB'][1] + '/' + catTots['LBKB'][0],
      catTots['PASKA 1PH'][1] + '/' + catTots['PASKA 1PH'][0],
      catTots['LPB 1PH'][1] + '/' + catTots['LPB 1PH'][0],
      catTots['3PHASA'][1] + '/' + catTots['3PHASA'][0],
      totOk + '/' + totPk, String(totSisa), formatPct(totOk, totPk)
    ];
    cx = 28;
    ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif';
    tvals.forEach(function (v, ci) {
      var col = cols[ci];
      ctx.fillStyle = (ci === 8 && totSisa > 0) ? '#B91C1C' : '#061A33';
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      var tx = col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10);
      ctx.fillText(v, tx, ry + 21);
      cx += col.w;
    });

    ctx.textAlign = 'left'; ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Catatan: Format Selesai / PK Turun · Kategori 3PHASA mencakup AMR 3PH, 3PH STL, dan 3PH SL.', 28, ry + rowH + 24);
    ctx.textAlign = 'right';
    ctx.fillText('Monitoring Ganti Meter Standalone · ULP ' + CFG.UNIT_CODE, W - 28, ry + rowH + 24);

    var a = document.createElement('a');
    a.download = 'Rekap_Semua_Kategori_' + CFG.UNIT_CODE + '_' + todayIso() + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('PNG Rekap Semua Kategori berhasil diunduh.');
  }

  function exportPngByCategory(catName) {
    var rows = getPeriodTeamRows().filter(function (r) {
      return normalizeCategory(r.kategori) === catName;
    });
    var list = buildPetugasRowsForExport(rows);
    if (!list.length) { showToast('Belum ada data PK untuk kategori ' + catName + '.'); return; }

    var slaLimit = catName === 'EX DG' ? CFG.SLA_DAYS.EX_DG : CFG.SLA_DAYS.DEFAULT;
    var cols = [
      { t: 'TEAM', w: 96, a: 'L' },
      { t: 'KODE & PETUGAS', w: 204, a: 'L' },
      { t: 'PK TURUN', w: 96, a: 'R' },
      { t: 'HARIAN', w: 86, a: 'R' },
      { t: 'SELESAI', w: 96, a: 'R' },
      { t: 'SISA', w: 82, a: 'R' },
      { t: '% TUNTAS', w: 118, a: 'C' },
      { t: 'TERLAMA', w: 82, a: 'R' }
    ];
    var W = cols.reduce(function (s, c) { return s + c.w; }, 0) + 56;
    var headerH = 84, kpiH = 74, thH = 38, rowH = 34, footH = 44;
    var ky = headerH + 18;
    var ty = ky + kpiH + 18;
    var H = ty + thH + (list.length + 1) * rowH + footH + 20;

    var scale = 2;
    var canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#061A33'; ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = '#00A8E8'; ctx.fillRect(0, headerH - 4, W, 4);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 21px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('DETAIL REALISASI PETUGAS — KATEGORI: ' + catName, 28, 36);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '13px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('PLN ' + CFG.ULP_NAME + ' (Unit ' + CFG.UNIT_CODE + ')  ·  Update: ' + new Date().toLocaleDateString('id-ID') + '  ·  SLA Kritis: > ' + slaLimit + ' Hari', 28, 60);

    var totPk = 0, totHr = 0, totOk = 0, totSisa = 0, maxU = 0;
    list.forEach(function (m) {
      totPk += m.pk; totHr += m.harian; totOk += m.selesai; totSisa += m.sisa;
      if (m.maxUmur > maxU) maxU = m.maxUmur;
    });

    ctx.strokeStyle = '#CBD5E1'; ctx.strokeRect(28, ky, W - 56, kpiH);
    var kpis = [
      { l: 'PK TURUN (' + catName + ')', v: String(totPk), s: 'Target 100%', c: '#0F172A' },
      { l: 'SELESAI', v: String(totOk), s: 'Capaian ' + formatPct(totOk, totPk), c: '#15803D' },
      { l: 'REALISASI HARIAN', v: String(totHr), s: 'Hari ini', c: '#0F172A' },
      { l: 'SISA & TERLAMA', v: totSisa + ' PK', s: maxU > 0 ? ('Terlama ' + maxU + ' hari') : 'Tuntas', c: totSisa > 0 ? '#B91C1C' : '#15803D' }
    ];
    var cw = (W - 56) / 4;
    kpis.forEach(function (k, i) {
      var x0 = 28 + i * cw;
      if (i > 0) {
        ctx.strokeStyle = '#E2E8F0';
        ctx.beginPath(); ctx.moveTo(x0, ky + 10); ctx.lineTo(x0, ky + kpiH - 10); ctx.stroke();
      }
      ctx.fillStyle = '#64748B'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
      ctx.fillText(k.l, x0 + 16, ky + 22);
      ctx.fillStyle = k.c; ctx.font = 'bold 24px -apple-system, Segoe UI, sans-serif';
      ctx.fillText(k.v, x0 + 16, ky + 48);
      ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif';
      ctx.fillText(k.s, x0 + 16, ky + 65);
    });

    ctx.fillStyle = '#F1F5F9'; ctx.fillRect(28, ty, W - 56, thH);
    ctx.strokeStyle = '#CBD5E1'; ctx.strokeRect(28, ty, W - 56, thH);
    var cx = 28;
    ctx.fillStyle = '#0F172A'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
    cols.forEach(function (col) {
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      var tx = col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10);
      ctx.fillText(col.t, tx, ty + 23);
      cx += col.w;
    });

    var ry = ty + thH;
    list.forEach(function (m, idx) {
      ctx.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      ctx.fillRect(28, ry, W - 56, rowH);
      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath(); ctx.moveTo(28, ry + rowH); ctx.lineTo(W - 28, ry + rowH); ctx.stroke();

      var p = pctValue(m.selesai, m.pk);
      var ps = pngPctStyle(p);
      var vals = [
        m.team, displayPetugasLabel(m.kode, m.nama),
        String(m.pk), String(m.harian), String(m.selesai), String(m.sisa),
        formatPct(m.selesai, m.pk), m.maxUmur > 0 ? (m.maxUmur + ' hr') : '-'
      ];
      cx = 28;
      vals.forEach(function (v, ci) {
        var col = cols[ci];
        if (ci === 6) {
          ctx.fillStyle = ps.bg;
          ctx.fillRect(cx + 14, ry + 5, col.w - 28, rowH - 10);
          ctx.fillStyle = ps.tx;
          ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(v, cx + col.w / 2, ry + 21);
        } else {
          var isRed = (ci === 5 && m.sisa > 0) || (ci === 7 && m.maxUmur > slaLimit);
          ctx.fillStyle = isRed ? '#B91C1C' : (ci === 0 ? '#0F172A' : (ci === 5 || ci === 7 ? '#64748B' : '#334155'));
          ctx.font = (ci === 0 || isRed) ? 'bold 12px -apple-system, Segoe UI, sans-serif' : '12px -apple-system, Segoe UI, sans-serif';
          ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
          var tx = col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10);
          ctx.fillText(v, tx, ry + 21);
        }
        cx += col.w;
      });
      ry += rowH;
    });

    ctx.fillStyle = '#EBF3FA'; ctx.fillRect(28, ry, W - 56, rowH);
    ctx.strokeStyle = '#061A33'; ctx.strokeRect(28, ry, W - 56, rowH);
    var tvals = ['TOTAL', catName + ' (' + list.length + ' Petugas)', String(totPk), String(totHr), String(totOk), String(totSisa), formatPct(totOk, totPk), maxU > 0 ? (maxU + ' hr') : '-'];
    cx = 28;
    ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif';
    tvals.forEach(function (v, ci) {
      var col = cols[ci];
      ctx.fillStyle = ((ci === 5 || ci === 7) && totSisa > 0) ? '#B91C1C' : '#061A33';
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      var tx = col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10);
      ctx.fillText(v, tx, ry + 21);
      cx += col.w;
    });

    ctx.textAlign = 'left'; ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Siap kirim ke grup WhatsApp pagi · Mode Kode/Nama mengikuti pilihan di dashboard.', 28, ry + rowH + 24);
    ctx.textAlign = 'right';
    ctx.fillText('Monitoring Ganti Meter Standalone · ULP ' + CFG.UNIT_CODE, W - 28, ry + rowH + 24);

    var safeCat = catName.replace(/\s+/g, '_');
    var a = document.createElement('a');
    a.download = 'Detail_Petugas_' + safeCat + '_' + CFG.UNIT_CODE + '_' + todayIso() + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('PNG Detail Kategori ' + catName + ' berhasil diunduh.');
  }

  function exportCsv() {
    var rows = getFilteredRows();
    var headers = ['NO_AGENDA', 'ID_PELANGGAN', 'NAMA', 'GARDU', 'TIANG', 'ALAMAT', 'TARIF', 'DAYA', 'TGL_CETAK', 'KODE_PETUGAS', 'PETUGAS', 'TEAM', 'KATEGORI', 'TGL_PASANG', 'STATUS', 'UMUR_HARI', 'KENDALA'];
    var csv = [headers.join(',')];
    rows.forEach(function (r) {
      var vals = [
        '="' + r.noAgenda + '"', '="' + r.idpel + '"', r.nama, r.gardu, r.tiang, r.alamat,
        r.tarif, r.daya, r.tglCetak, r.kode, r.namaPetugas, r.team,
        normalizeCategory(r.kategori), r.tglPasang, r.status, r.umurHari, r.kendala
      ].map(function (v) { return '"' + String(v || '').replace(/"/g, '""') + '"'; });
      csv.push(vals.join(','));
    });
    var blob = new Blob([csv.join('\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Export_Ganmet_' + CFG.UNIT_CODE + '_' + todayIso() + '.csv';
    a.click();
    showToast('File CSV siap dibuka di Excel.');
  }

  // ---- MODE BRIEFING & AUTO-REFRESH ----
  function toggleBriefingMode() {
    state.briefingMode = !state.briefingMode;
    document.body.classList.toggle('briefing-mode', state.briefingMode);
    var btn = $('btnBriefingMode');
    btn.classList.toggle('active', state.briefingMode);
    btn.textContent = state.briefingMode ? 'Keluar Briefing' : 'Mode Briefing';

    if (state.briefingMode && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(function () {});
    } else if (!state.briefingMode && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
  }

  function toggleAutoRefresh() {
    state.autoRefreshOn = !state.autoRefreshOn;
    var btn = $('btnAutoRefresh');
    btn.classList.toggle('active', state.autoRefreshOn);
    btn.textContent = state.autoRefreshOn ? 'Auto 5m: On' : 'Auto 5m: Off';

    if (state.autoRefreshTimer) {
      clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
    }
    if (state.autoRefreshOn) {
      state.autoRefreshTimer = setInterval(function () {
        if (state.user) loadDataAndEnter(true);
      }, 300000);
      showToast('Auto-refresh aktif tiap 5 menit.');
    } else {
      showToast('Auto-refresh dimatikan.');
    }
  }

  // ---- EVENTS ----
  function initAppEvents() {
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeTab = btn.getAttribute('data-tab');
        renderAll();
      });
    });

    $('filterBulan').addEventListener('change', function () { state.filterBulan = this.value; renderAll(); });
    $('filterTeam').addEventListener('change', function () { state.filterTeam = this.value; renderAll(); });

    $('btnResetCatFilter').addEventListener('click', function () {
      state.filterKategori = 'ALL';
      renderAll();
    });

    function toggleSlaFilter() {
      state.onlySla = !state.onlySla;
      if (state.onlySla && state.activeTab !== 'ringkasan') state.activeTab = 'ringkasan';
      renderAll();
    }
    $('btnToggleSla').addEventListener('click', toggleSlaFilter);
    $('btnHeroFilterSla').addEventListener('click', toggleSlaFilter);

    $('btnToggleCode').addEventListener('click', function () {
      state.showCodeOnly = !state.showCodeOnly;
      this.classList.toggle('btn-active', state.showCodeOnly);
      this.textContent = state.showCodeOnly ? 'Mode: Kode' : 'Mode: Nama';
      populateFilters();
      renderAll();
    });

    $('btnBriefingMode').addEventListener('click', toggleBriefingMode);
    $('btnAutoRefresh').addEventListener('click', toggleAutoRefresh);

    $('btnRefresh').addEventListener('click', function () { loadDataAndEnter(false); });
    $('btnLogout').addEventListener('click', logout);
    $('btnOpenSheet').addEventListener('click', function () {
      if (state.data && state.data.meta && state.data.meta.sheetUrl) window.open(state.data.meta.sheetUrl, '_blank');
      else showToast('URL Google Sheet belum tersedia (masih mode offline).');
    });

    $('btnViewUnassigned').addEventListener('click', function () {
      var list = getFilteredRows().filter(function (r) { return r.team === 'UNASSIGNED'; });
      openDrawer('Perlu Pemetaan Petugas', 'PK Belum Di-Assign (' + list.length + ')', list, null);
    });

    // Quick search IDPEL
    $('quickSearchInput').addEventListener('input', function () { renderQuickSearch(this.value); });
    $('quickSearchClear').addEventListener('click', function () {
      $('quickSearchInput').value = '';
      renderQuickSearch('');
    });

    // Exports
    $('btnCopyWa').addEventListener('click', exportWhatsAppText);
    $('btnPngMenu').addEventListener('click', function (e) {
      e.stopPropagation();
      $('pngMenu').classList.toggle('hidden');
    });
    document.addEventListener('click', function (e) {
      var m = $('pngMenu');
      if (m && !m.classList.contains('hidden')) m.classList.add('hidden');
      var qs = $('quickSearchPanel');
      if (qs && !qs.classList.contains('hidden') && !e.target.closest('.quick-search-wrap')) {
        qs.classList.add('hidden');
      }
    });
    document.querySelectorAll('[data-png]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $('pngMenu').classList.add('hidden');
        var target = btn.getAttribute('data-png');
        if (target === 'ALL') exportPngAllCategories();
        else exportPngByCategory(target);
      });
    });
    $('btnExportCsv').addEventListener('click', exportCsv);

    // Drawer
    $('drawerCloseBtn').addEventListener('click', closeDrawer);
    $('detailDrawer').addEventListener('click', function (e) { if (e.target === this) closeDrawer(); });
    $('drawerSearch').addEventListener('input', function () { renderDrawerRows(this.value); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeDrawer();
    });

    // Aging threshold buttons
    document.querySelectorAll('[data-aging]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('[data-aging]').forEach(function (b) { b.classList.remove('btn-active'); });
        btn.classList.add('btn-active');
        state.agingThreshold = parseInt(btn.getAttribute('data-aging'), 10);
        renderAll();
      });
    });
  }

  // ---- BOOTSTRAP ----
  initLoginUI();
  initAppEvents();

  var saved = sessionStorage.getItem(SESSION_KEY);
  if (saved) {
    try {
      state.user = JSON.parse(saved);
      if (state.user && state.user.username) loadDataAndEnter(false);
    } catch (e) {
      sessionStorage.removeItem(SESSION_KEY);
    }
  }
})();
