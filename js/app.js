(function () {
  'use strict';

  var CFG = window.GANMET_CONFIG;
  var SESSION_KEY = 'ganmet_ulp_session_v5';
  var DATA_CACHE_KEY = 'ganmet_ulp_cache_v5';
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
    drawerTitle: '',
    drawerEyebrow: '',
    drawerRows: [],
    drawerKpi: null,
    assignSelected: {},
    claimSelected: {},
    petugasSubTab: 'MY',
    myPkFilter: 'OPEN',
    kendalaTargetRow: null,
    kendalaOnDone: null,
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
    el._t = setTimeout(function () { el.classList.add('hidden'); }, 3200);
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

  function pctValue(num, den) { return den ? (num / den) * 100 : 0; }
  function pctClass(p) { return p >= 95 ? 'ok' : (p >= 65 ? 'warn' : 'err'); }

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

  function rowKey(r) { return (r.noAgenda || '') + '||' + (r.idpel || ''); }

  function displayPetugasLabel(kode, nama) {
    if (state.showCodeOnly && kode) return kode;
    if (kode && nama) return kode + ' | ' + nama;
    return nama || kode || 'BELUM DI-ASSIGN';
  }

  function formatTeamMembers(teamName) {
    if (!state.data || !state.data.petugas) return '';
    var list = state.data.petugas.filter(function (p) { return p.team === teamName; });
    if (!list.length) return '';
    return list.map(function (p) { return state.showCodeOnly ? p.kode : p.nama; }).join(', ');
  }

  function isDemoSession() {
    return !CFG.GAS_API_URL || (state.user && state.user.token === 'DEMO_TOKEN');
  }

  function canEditRow(r) {
    if (!state.user) return false;
    if (state.user.role === 'ADMIN') return true;
    if (state.user.role === 'PETUGAS') {
      var myKode = String(state.user.kodePetugas || '').toUpperCase();
      return myKode && String(r.kode || '').toUpperCase() === myKode;
    }
    return false;
  }

  // ---- AUTH & LOGIN SEDERHANA (AUTO-DETEKSI ROLE DARI AKUN_LOGIN) ----
  function initLoginUI() {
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
      $('btnDemoPetugas').addEventListener('click', function () { enterDemoMode('PETUGAS'); });
    }

    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      handleLogin();
    });
  }

  function showLoginError(msg) {
    var el = $('loginError');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function enterDemoMode(role) {
    if (role === 'PETUGAS') {
      state.user = {
        username: 't3-01',
        nama: 'GETEK (TEAM 3)',
        role: 'PETUGAS',
        kodePetugas: 'T3-01',
        petugasLabel: 'T3-01 | GETEK',
        team: 'TEAM 3',
        token: 'DEMO_TOKEN'
      };
    } else {
      state.user = {
        username: role === 'ADMIN' ? 'admin' : 'viewer',
        nama: role === 'ADMIN' ? 'Admin Yanbung' : 'Supervisor ULP',
        role: role,
        kodePetugas: '',
        petugasLabel: '',
        team: '',
        token: 'DEMO_TOKEN'
      };
    }
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
    loadDataAndEnter(false);
  }

  function handleLogin() {
    var username = $('loginUser').value.trim();
    var pin = $('loginPin').value.trim();
    $('loginError').classList.add('hidden');

    if (!username || !pin) {
      showLoginError('Username / Kode Petugas dan PIN wajib diisi.');
      return;
    }

    if (!CFG.GAS_API_URL) {
      var uLow = username.toLowerCase();
      if (pin !== '123456') {
        showLoginError('Mode offline: PIN default adalah 123456.');
        return;
      }
      if (uLow === 'admin') enterDemoMode('ADMIN');
      else if (uLow === 'viewer') enterDemoMode('VIEWER');
      else enterDemoMode('PETUGAS');
      return;
    }

    var btn = $('btnLoginSubmit');
    btn.disabled = true;
    btn.textContent = 'Memverifikasi...';

    fetch(CFG.GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'login', username: username, pin: pin })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        btn.disabled = false;
        btn.textContent = 'Masuk';
        if (!res.ok) { showLoginError(res.error || 'Login gagal.'); return; }
        state.user = res.user;
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(state.user));
        loadDataAndEnter(false);
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = 'Masuk';
        showLoginError('Gagal terhubung ke Apps Script: ' + err.message);
      });
  }

  function saveLocalCache() {
    if (!state.data || isDemoSession()) return;
    try { localStorage.setItem(DATA_CACHE_KEY, JSON.stringify(state.data)); } catch (e) {}
  }

  function loadDataAndEnter(silent) {
    if (isDemoSession()) {
      if (!state.data) {
        state.data = JSON.parse(JSON.stringify(window.GANMET_DEMO_DATA));
      }
      enterDashboardUI();
      if (silent) showToast('Data pratinjau disegarkan.');
      return;
    }

    // Stale-While-Revalidate: tampilkan cache lokal instan (<30ms) sambil sinkron di latar belakang
    if (!state.data) {
      try {
        var cached = localStorage.getItem(DATA_CACHE_KEY);
        if (cached) {
          state.data = JSON.parse(cached);
          enterDashboardUI();
        }
      } catch (e) {}
    }

    if (!silent && !state.data) showToast('Menarik data dari Google Sheets...');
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
        saveLocalCache();
        enterDashboardUI();
        if (silent) showToast('Data disinkronkan (' + (res.meta.updatedAt || 'baru saja') + ').');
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
    var isPetugas = state.user.role === 'PETUGAS';

    document.body.classList.toggle('role-petugas', isPetugas);
    if ($('mobilePetNav')) $('mobilePetNav').classList.toggle('hidden', !isPetugas);

    $('tabBtnAdmin').classList.toggle('hidden', !isAdmin);
    $('tabBtnAssign').classList.toggle('hidden', !isAdmin);
    $('btnGoAssign').classList.toggle('hidden', !isAdmin);
    $('tabBtnPetugas').classList.toggle('hidden', !isPetugas);

    if (isPetugas && state.activeTab === 'ringkasan' && !state._petInit) {
      state.activeTab = 'petugas';
      state._petInit = true;
    }
    if (!isAdmin && (state.activeTab === 'admin' || state.activeTab === 'assign')) {
      state.activeTab = isPetugas ? 'petugas' : 'ringkasan';
    }
    if (!isPetugas && state.activeTab === 'petugas') {
      state.activeTab = 'ringkasan';
    }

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
    document.body.classList.remove('role-petugas');
    state.user = null;
    state._petInit = false;
    $('appView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    $('loginPin').value = '';
  }

  // ---- WRITE BACK TO GOOGLE SHEETS (OPTIMISTIC UI — INSTAN TANPA TUNGGU 2X ROUND-TRIP) ----
  function apiAssignPk(items, petugasLabel, onDone) {
    if (!items.length) { showToast('Pilih minimal 1 PK terlebih dahulu.'); return; }

    var petObj = (state.data.petugas || []).find(function (p) {
      return (p.kode + ' | ' + p.nama) === petugasLabel || p.kode === petugasLabel;
    });
    var keySet = {};
    items.forEach(function (it) { keySet[rowKey(it)] = true; });

    // Simpan snapshot untuk rollback jika server menolak / rebutan
    var snapshots = [];
    var changed = 0;
    (state.data.rows || []).forEach(function (r) {
      if (!keySet[rowKey(r)]) return;
      if (state.user.role === 'PETUGAS' && r.team !== 'UNASSIGNED') return;
      snapshots.push({
        row: r,
        petugasRaw: r.petugasRaw,
        kode: r.kode,
        namaPetugas: r.namaPetugas,
        team: r.team
      });
      r.petugasRaw = petugasLabel;
      r.kode = petObj ? petObj.kode : '';
      r.namaPetugas = petObj ? petObj.nama : petugasLabel;
      r.team = petObj ? petObj.team : 'UNASSIGNED';
      changed++;
    });

    if (onDone) onDone();
    saveLocalCache();
    renderAll();

    if (isDemoSession()) {
      showToast('Mode Demo: ' + changed + ' PK ditetapkan ke ' + petugasLabel + '.');
      return;
    }

    showToast(changed + ' PK diproses ke ' + petugasLabel + '...');
    fetch(CFG.GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'assignPk',
        username: state.user.username,
        token: state.user.token,
        items: items.map(function (it) { return { noAgenda: it.noAgenda, idpel: it.idpel }; }),
        petugasLabel: petugasLabel
      })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res.ok) {
          snapshots.forEach(function (s) {
            s.row.petugasRaw = s.petugasRaw;
            s.row.kode = s.kode;
            s.row.namaPetugas = s.namaPetugas;
            s.row.team = s.team;
          });
          saveLocalCache();
          renderAll();
          showToast(res.error || 'Gagal menyimpan pembagian PK.');
          return;
        }
        if (res.skipped && res.skipped.length) {
          showToast(res.updated + ' tersimpan, ' + res.skipped.length + ' sudah diambil petugas lain. Menyinkronkan...');
          loadDataAndEnter(true);
        } else {
          showToast('Tersimpan di Google Sheets (' + res.updated + ' PK).');
        }
      })
      .catch(function (err) {
        snapshots.forEach(function (s) {
          s.row.petugasRaw = s.petugasRaw;
          s.row.kode = s.kode;
          s.row.namaPetugas = s.namaPetugas;
          s.row.team = s.team;
        });
        saveLocalCache();
        renderAll();
        showToast('Koneksi gagal (dibatalkan): ' + err.message);
      });
  }

  function apiUpdateStatus(row, tglPasang, kendala, onDone) {
    // Snapshot sebelum update optimistik
    var prev = {
      tglPasang: row.tglPasang,
      kendala: row.kendala,
      status: row.status
    };

    if (tglPasang !== undefined) row.tglPasang = tglPasang;
    if (kendala !== undefined) row.kendala = kendala;
    row.status = row.tglPasang ? 'SELESAI' : (row.kendala ? 'KENDALA' : 'SISA');

    saveLocalCache();
    renderAll();
    if (onDone) onDone();

    if (isDemoSession()) {
      showToast('Mode Demo: Status IDPEL ' + row.idpel + ' diperbarui.');
      return;
    }

    showToast('Menyimpan IDPEL ' + row.idpel + '...');
    fetch(CFG.GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'updateStatus',
        username: state.user.username,
        token: state.user.token,
        noAgenda: row.noAgenda,
        idpel: row.idpel,
        tglPasang: tglPasang,
        kendala: kendala
      })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res.ok) {
          row.tglPasang = prev.tglPasang;
          row.kendala = prev.kendala;
          row.status = prev.status;
          saveLocalCache();
          renderAll();
          showToast(res.error || 'Gagal menyimpan status.');
          return;
        }
        showToast('IDPEL ' + row.idpel + ' tersimpan di Google Sheets.');
      })
      .catch(function (err) {
        row.tglPasang = prev.tglPasang;
        row.kendala = prev.kendala;
        row.status = prev.status;
        saveLocalCache();
        renderAll();
        showToast('Koneksi gagal (dibatalkan): ' + err.message);
      });
  }

  function apiUnassignPk(row) {
    var prev = {
      petugasRaw: row.petugasRaw,
      kode: row.kode,
      namaPetugas: row.namaPetugas,
      team: row.team
    };

    // Optimistic UI: langsung kembalikan ke daftar PK kosong (<50ms)
    row.petugasRaw = '';
    row.kode = '';
    row.namaPetugas = 'BELUM DI-ASSIGN';
    row.team = 'UNASSIGNED';
    saveLocalCache();
    renderAll();

    if (isDemoSession()) {
      showToast('Mode Demo: PK ' + row.idpel + ' dikembalikan ke daftar kosong.');
      return;
    }

    showToast('Membatalkan pengambilan PK ' + row.idpel + '...');
    fetch(CFG.GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'unassignPk',
        username: state.user.username,
        token: state.user.token,
        noAgenda: row.noAgenda,
        idpel: row.idpel
      })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res.ok) {
          row.petugasRaw = prev.petugasRaw;
          row.kode = prev.kode;
          row.namaPetugas = prev.namaPetugas;
          row.team = prev.team;
          saveLocalCache();
          renderAll();
          showToast(res.error || 'Gagal membatalkan PK.');
          return;
        }
        showToast('PK ' + row.idpel + ' dilepas kembali ke daftar kosong.');
      })
      .catch(function (err) {
        row.petugasRaw = prev.petugasRaw;
        row.kode = prev.kode;
        row.namaPetugas = prev.namaPetugas;
        row.team = prev.team;
        saveLocalCache();
        renderAll();
        showToast('Koneksi gagal (dibatalkan): ' + err.message);
      });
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

    // Populate Assign Petugas Target Dropdown
    var pSel = $('assignTargetPetugas');
    if (pSel) {
      var prevP = pSel.value;
      pSel.innerHTML = '<option value="">-- Pilih Petugas Tujuan --</option>';
      ((state.data && state.data.petugas) || []).forEach(function (p) {
        var opt = document.createElement('option');
        opt.value = p.kode + ' | ' + p.nama;
        opt.textContent = p.team + ' — ' + p.kode + ' | ' + p.nama;
        pSel.appendChild(opt);
      });
      if (prevP) pSel.value = prevP;
    }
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
    return getPeriodTeamRows().filter(function (r) {
      if (state.filterKategori !== 'ALL' && normalizeCategory(r.kategori) !== state.filterKategori) return false;
      return true;
    });
  }

  // ---- RENDER MASTER ----
  function renderAll() {
    if (!state.data) return;
    var baseRows = getPeriodTeamRows();
    var filteredRows = getFilteredRows();

    var tsEl = $('printTimestamp');
    if (tsEl) tsEl.textContent = 'Dicetak: ' + new Date().toLocaleString('id-ID') + ' WIB';

    renderHeroBento(baseRows, filteredRows);
    renderCategoryTabs();
    renderSyncExportBadge();
    renderTabVisibility();
    renderTeamTable(filteredRows);
    renderMatrixTable(baseRows);
    renderTrends(filteredRows);

    if (state.user && state.user.role === 'ADMIN') {
      renderAssignTab();
      renderAdminPanel(filteredRows);
    }
    if (state.user && state.user.role === 'PETUGAS') {
      renderPetugasPortal();
    }
  }

  function renderSyncExportBadge() {
    var tag = $('pngActiveTag');
    var activeBtn = $('btnPngActiveNow');
    var matBtn = $('btnMatExportActive');

    if (state.filterKategori !== 'ALL') {
      tag.textContent = state.filterKategori;
      tag.classList.remove('hidden');
      if (activeBtn) activeBtn.textContent = 'Export Aktif: Kategori ' + state.filterKategori;
      if (matBtn) matBtn.textContent = 'Export PNG: ' + state.filterKategori;
    } else {
      tag.classList.add('hidden');
      if (activeBtn) activeBtn.textContent = 'Export Aktif: Semua Kategori (Matriks)';
      if (matBtn) matBtn.textContent = 'Export PNG: Semua Kategori';
    }

    document.querySelectorAll('[data-png]').forEach(function (btn) {
      var target = btn.getAttribute('data-png');
      if (target === 'ACTIVE' || target === 'COPY_ACTIVE' || target === 'SLA_LIST') return;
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

    // 7-day run rate
    var d7 = new Date();
    d7.setDate(d7.getDate() - 6);
    var iso7 = d7.toISOString().slice(0, 10);
    var doneLast7 = 0;

    activeRows.forEach(function (r) {
      if (r.status === 'SELESAI') {
        selesai++;
        if (r.tglPasang === today) harian++;
        if (r.tglPasang && r.tglPasang >= iso7) doneLast7++;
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

    // Run-rate estimation
    var rate7 = doneLast7 / 7;
    var rrEl = $('heroRunRate');
    if (sisa === 0 && total > 0) {
      rrEl.innerHTML = 'Status: <strong style="color:#34D399">100% Tuntas</strong>';
    } else if (rate7 > 0) {
      var estDays = Math.ceil(sisa / rate7);
      rrEl.innerHTML = 'Kecepatan 7 hr: <strong>' + rate7.toFixed(1).replace('.', ',') + ' PK/hr</strong> · Est. tuntas: <strong>&plusmn;' + estDays + ' hari</strong>';
    } else {
      rrEl.innerHTML = 'Kecepatan 7 hr: <strong>0 PK/hr</strong> · Perlu dorongan realisasi';
    }

    // Month-over-Month (MoM) comparison if >= 2 months exist
    var momEl = $('heroMomBadge');
    var allRows = (state.data && state.data.rows) ? state.data.rows : [];
    var monthStats = {};
    allRows.forEach(function (r) {
      if (!r.tglCetak || r.tglCetak.length < 7) return;
      var m = r.tglCetak.slice(0, 7);
      if (!monthStats[m]) monthStats[m] = { tot: 0, ok: 0 };
      monthStats[m].tot++;
      if (r.status === 'SELESAI') monthStats[m].ok++;
    });
    var mKeys = Object.keys(monthStats).sort();
    if (mKeys.length >= 2) {
      var curM = mKeys[mKeys.length - 1];
      var prevM = mKeys[mKeys.length - 2];
      var diff = pctValue(monthStats[curM].ok, monthStats[curM].tot) - pctValue(monthStats[prevM].ok, monthStats[prevM].tot);
      momEl.textContent = 'MoM ' + (diff >= 0 ? '+' : '') + diff.toFixed(1).replace('.', ',') + '%';
      momEl.classList.toggle('mom-down', diff < 0);
      momEl.classList.remove('hidden');
    } else {
      momEl.classList.add('hidden');
    }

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

    // Unassigned alert & badge count
    var totalUnassignedAll = allRows.filter(function (r) { return r.team === 'UNASSIGNED' && r.status !== 'SELESAI'; }).length;
    var badge = $('assignBadgeCount');
    if (badge) {
      badge.textContent = totalUnassignedAll;
      badge.classList.toggle('hidden', totalUnassignedAll === 0);
    }

    var alertBox = $('unassignedAlert');
    if (unassigned > 0) {
      $('unassignedText').textContent = unassigned + ' PK belum terpetakan ke Petugas/Team. Gunakan tab Pembagian PK untuk mengisi kolom PETUGAS.';
      alertBox.classList.remove('hidden');
    } else {
      alertBox.classList.add('hidden');
    }

    // 5-Category Cross-Filter Bars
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
    ['ringkasan', 'matriks', 'tren', 'assign', 'admin', 'petugas'].forEach(function (t) {
      var pane = $('pane-' + t);
      if (pane) pane.classList.toggle('hidden', state.activeTab !== t);
    });

    // Di tab Portal Petugas, sembunyikan Hero ULP & Control Bar berat agar tampilan HP bersih & fokus
    var onPetugasTab = state.activeTab === 'petugas';
    if ($('heroBand')) $('heroBand').classList.toggle('hidden', onPetugasTab);
    if ($('controlBar')) $('controlBar').classList.toggle('hidden', onPetugasTab);

    // Sinkronkan highlight Bottom Navigation HP
    document.querySelectorAll('[data-mnav]').forEach(function (btn) {
      var k = btn.getAttribute('data-mnav');
      var active = (k === 'MY' && onPetugasTab && state.petugasSubTab === 'MY') ||
                   (k === 'CLAIM' && onPetugasTab && state.petugasSubTab === 'CLAIM') ||
                   (k === 'ULP' && !onPetugasTab);
      btn.classList.toggle('active', active);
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
        if (isRowOverSla(r)) { tm.hasSla = true; mem.hasSla = true; }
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
        }).sort(function (a, b) { return String(a.kode).localeCompare(String(b.kode)); });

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

    tfoot.innerHTML =
      '<tr class="total-row">' +
      '<td>TOTAL ULP</td>' +
      '<td>' + teamList.length + ' Regu Ditampilkan' + (state.onlySla ? ' (Filter Lewat SLA)' : '') + '</td>' +
      '<td class="num">' + totPk + '</td>' +
      '<td class="num">' + totHr + '</td>' +
      '<td class="num">' + totOk + '</td>' +
      '<td class="num">' + totSisa + '</td>' +
      '<td><span class="pill pill-ok" style="background:rgba(34,211,238,0.2);color:#67E8F9">' + formatPct(totOk, totPk) + ' Tuntas</span></td>' +
      '<td class="num">' + (maxU > 0 ? maxU + ' hr' : '-') + '</td>' +
      '</tr>';
  }

  // ---- TAB 2: MATRIKS 5 KATEGORI (CLICKABLE) ----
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
      var isSel = state.filterKategori === cat;
      tr.className = (maxU > lim ? 'row-sla ' : '') + (isSel ? 'expanded' : '');
      tr.style.cursor = 'pointer';
      tr.title = 'Klik untuk memilih kategori ' + cat;
      tr.addEventListener('click', function () {
        state.filterKategori = (state.filterKategori === cat) ? 'ALL' : cat;
        renderAll();
      });
      tr.innerHTML =
        '<td><strong>' + esc(cat) + '</strong>' + (isSel ? ' <span class="pill pill-ok" style="margin-left:6px">Aktif</span>' : '') + '</td>' +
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

  // ---- TAB 4: PEMBAGIAN PK (OPSI A — BATCH ASSIGN ADMIN) ----
  function getAssignCandidateRows() {
    var mode = $('assignFilterMode') ? $('assignFilterMode').value : 'EMPTY';
    var gardu = $('assignFilterGardu') ? $('assignFilterGardu').value : 'ALL';
    var q = $('assignSearchInput') ? $('assignSearchInput').value.trim().toLowerCase() : '';

    return ((state.data && state.data.rows) || []).filter(function (r) {
      if (r.status === 'SELESAI') return false;
      if (mode === 'EMPTY' && r.team !== 'UNASSIGNED') return false;
      if (gardu !== 'ALL' && (r.gardu || '-') !== gardu) return false;
      if (q) {
        var hay = [r.idpel, r.noAgenda, r.nama, r.gardu, r.alamat, r.kategori].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderAssignTab() {
    var allOpen = ((state.data && state.data.rows) || []).filter(function (r) { return r.status !== 'SELESAI'; });
    var gSel = $('assignFilterGardu');
    if (gSel) {
      var prevG = gSel.value || 'ALL';
      var gardus = {};
      allOpen.forEach(function (r) { gardus[r.gardu || '-'] = true; });
      gSel.innerHTML = '<option value="ALL">Semua Gardu</option>';
      Object.keys(gardus).sort().forEach(function (g) {
        var opt = document.createElement('option');
        opt.value = g;
        opt.textContent = g;
        gSel.appendChild(opt);
      });
      gSel.value = gardus[prevG] ? prevG : 'ALL';
    }

    var list = getAssignCandidateRows();
    var tbody = $('assignTableBody');
    tbody.innerHTML = '';

    var selCount = 0;
    list.forEach(function (r) { if (state.assignSelected[rowKey(r)]) selCount++; });
    $('assignSelectedCount').textContent = selCount;
    $('assignCheckAll').checked = list.length > 0 && selCount === list.length;

    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:24px;color:#166534">Semua PK sudah terbagi ke petugas.</td></tr>';
      return;
    }

    list.forEach(function (r) {
      var rk = rowKey(r);
      var checked = !!state.assignSelected[rk];
      var tr = document.createElement('tr');
      if (checked) tr.className = 'expanded';
      tr.innerHTML =
        '<td><input type="checkbox" class="assign-chk" ' + (checked ? 'checked' : '') + ' /></td>' +
        '<td><div class="mono" style="font-weight:700">' + esc(r.idpel) + '</div><div class="mono" style="font-size:10.5px;color:#64748B">' + esc(r.noAgenda) + '</div></td>' +
        '<td><strong>' + esc(r.nama) + '</strong><div style="font-size:11px;color:#64748B">' + esc(r.alamat || '-') + '</div></td>' +
        '<td><strong>' + esc(r.gardu || '-') + '</strong><div style="font-size:11px;color:#64748B">' + esc(r.tiang || '') + '</div></td>' +
        '<td><span class="pill pill-neutral">' + esc(normalizeCategory(r.kategori)) + '</span></td>' +
        '<td class="mono">' + esc(r.tglCetak || '-') + '</td>' +
        '<td>' + (r.team === 'UNASSIGNED' ? '<span class="pill pill-warn">Kosong</span>' : esc(displayPetugasLabel(r.kode, r.namaPetugas))) + '</td>';

      tr.querySelector('.assign-chk').addEventListener('change', function () {
        if (this.checked) state.assignSelected[rk] = true;
        else delete state.assignSelected[rk];
        renderAssignTab();
      });
      tbody.appendChild(tr);
    });
  }

  // ---- TAB 5: PANEL ADMIN (DUPLIKAT, WORKLOAD, TOP GARDU, AGING, PERF) ----
  function renderAdminPanel(rows) {
    // Deteksi Duplikat IDPEL / No Agenda
    var seenIdpel = {};
    var dupRows = [];
    rows.forEach(function (r) {
      var key = r.idpel || r.noAgenda;
      if (!key) return;
      if (seenIdpel[key]) {
        if (seenIdpel[key].length === 1) dupRows.push(seenIdpel[key][0]);
        seenIdpel[key].push(r);
        dupRows.push(r);
      } else {
        seenIdpel[key] = [r];
      }
    });
    var dupBox = $('dupAlertBox');
    if (dupRows.length > 0) {
      $('dupAlertText').textContent = 'Terdeteksi ' + dupRows.length + ' baris dengan IDPEL/No. Agenda ganda di DB_GANMET. Periksa agar hitungan 100% PK akurat.';
      dupBox.classList.remove('hidden');
      $('btnViewDuplicates').onclick = function () {
        openDrawer('Validasi Data DB_GANMET', 'Baris IDPEL Duplikat (' + dupRows.length + ')', dupRows, null);
      };
    } else {
      dupBox.classList.add('hidden');
    }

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

    // 1. Pemerataan Beban Regu
    renderTeamWorkloadBalance(rows);

    // 2. Top Gardu dengan Sisa PK Terbanyak
    var garduMap = {};
    sisaRows.forEach(function (r) {
      var g = r.gardu ? r.gardu.toUpperCase() : 'TANPA GARDU';
      if (!garduMap[g]) garduMap[g] = [];
      garduMap[g].push(r);
    });
    var garduEntries = Object.entries(garduMap).sort(function (a, b) { return b[1].length - a[1].length; }).slice(0, 8);
    var gWrap = $('garduBars');
    gWrap.innerHTML = '';
    var maxG = garduEntries.length ? garduEntries[0][1].length : 1;
    if (!garduEntries.length) {
      gWrap.innerHTML = '<div style="color:#64748B;font-size:12px">Tidak ada sisa PK aktif.</div>';
    } else {
      garduEntries.forEach(function (pair) {
        var gName = pair[0];
        var gList = pair[1];
        var item = document.createElement('div');
        item.className = 'hbar-item clickable';
        item.title = 'Klik untuk melihat daftar pelanggan di ' + gName;
        item.innerHTML =
          '<div class="hbar-top"><span><strong>' + esc(gName) + '</strong></span><strong>' + gList.length + ' PK sisa</strong></div>' +
          '<div class="hbar-track"><div class="hbar-fill" style="width:' + Math.round((gList.length / maxG) * 100) + '%;background:#00A8E8"></div></div>';
        item.addEventListener('click', function () {
          openDrawer('Fokus Jalur Gardu', 'Gardu ' + gName + ' (' + gList.length + ' Sisa PK)', gList, null);
        });
        gWrap.appendChild(item);
      });
    }

    // 3. Aging Table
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

    // 4. Evaluasi Kemampuan & Beban Petugas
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
      var bestCat = '-', bestN = 0;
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

    // 5. Kendala Breakdown
    var kenMap = {};
    sisaRows.forEach(function (r) {
      var k = r.kendala ? r.kendala.toUpperCase() : 'BELUM ADA KETERANGAN';
      kenMap[k] = (kenMap[k] || 0) + 1;
    });
    var kenEntries = Object.entries(kenMap).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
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

    // 6. Briefing Pagi
    var top3 = perfList.filter(function (m) { return m.pk >= 3; }).slice(0, 3);
    $('topPerformerList').innerHTML = top3.length ? top3.map(function (m, i) {
      return '<div class="brief-row"><span><strong>#' + (i + 1) + '</strong> ' + esc(displayPetugasLabel(m.kode, m.nama)) + ' (' + esc(m.team) + ')</span><span class="pill pill-ok">' + m.selesai + '/' + m.pk + ' (' + formatPct(m.selesai, m.pk) + ')</span></div>';
    }).join('') : '<div style="color:#64748B;font-size:12px">Belum cukup data.</div>';

    var today = todayIso();
    var stagnan = perfList.filter(function (m) {
      if (m.sisa === 0) return false;
      if (!m.lastDone) return true;
      var diff = Math.round((new Date(today + 'T00:00:00') - new Date(m.lastDone + 'T00:00:00')) / 86400000);
      return diff >= 2;
    }).slice(0, 5);
    $('stagnanList').innerHTML = stagnan.length ? stagnan.map(function (m) {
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
      var statusCls = 'wl-bal', pill = '<span class="pill pill-neutral">Seimbang</span>', fillCol = '#0072CE';
      if (t.sisa >= avg * 1.3 && t.sisa >= 5) {
        statusCls = 'wl-over'; pill = '<span class="pill pill-err">Overload</span>'; fillCol = '#EF4444';
      } else if (t.sisa <= avg * 0.65) {
        statusCls = 'wl-light'; pill = '<span class="pill pill-ok">Longgar</span>'; fillCol = '#10B981';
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

  // ---- TAB 6: PORTAL PETUGAS LAPANGAN MOBILE-FIRST (OPSI B — CARD UI) ----
  function renderPetugasPortal() {
    var all = (state.data && state.data.rows) ? state.data.rows : [];
    var today = todayIso();
    var myKode = String(state.user.kodePetugas || '').toUpperCase();
    var myLabel = state.user.petugasLabel || state.user.nama || myKode;
    var myTeam = state.user.team || 'PETUGAS LAPANGAN';

    $('petHeroTeam').textContent = myTeam + (myKode ? (' · ' + myKode) : '');
    $('petugasPortalTitle').textContent = state.user.nama || myLabel;

    var myRows = all.filter(function (r) { return String(r.kode || '').toUpperCase() === myKode; })
      .sort(function (a, b) {
        if (a.status === 'SELESAI' && b.status !== 'SELESAI') return 1;
        if (a.status !== 'SELESAI' && b.status === 'SELESAI') return -1;
        return (b.umurHari || 0) - (a.umurHari || 0);
      });
    var emptyRows = all.filter(function (r) { return r.team === 'UNASSIGNED' && r.status !== 'SELESAI'; });

    var myTotal = myRows.length;
    var myDone = myRows.filter(function (r) { return r.status === 'SELESAI'; }).length;
    var mySisa = myTotal - myDone;
    var mySla = myRows.filter(isRowOverSla).length;
    var myToday = myRows.filter(function (r) { return r.status === 'SELESAI' && r.tglPasang === today; }).length;
    var myPct = pctValue(myDone, myTotal);

    $('petProgLabel').textContent = 'Capaian PK Saya (' + myDone + ' dari ' + myTotal + ' PK)';
    $('petProgPct').textContent = formatPct(myDone, myTotal);
    $('petProgFill').style.width = Math.min(100, myPct).toFixed(1) + '%';
    $('petStatSisa').textContent = mySisa;
    $('petStatSla').textContent = mySla;
    $('petStatToday').textContent = myToday;
    $('petStatDone').textContent = myDone;

    $('myPkCount').textContent = mySisa;
    $('claimPkCount').textContent = emptyRows.length;

    $('btnSubMyPk').classList.toggle('active', state.petugasSubTab === 'MY');
    $('btnSubClaimPk').classList.toggle('active', state.petugasSubTab === 'CLAIM');
    $('subPaneMyPk').classList.toggle('hidden', state.petugasSubTab !== 'MY');
    $('subPaneClaimPk').classList.toggle('hidden', state.petugasSubTab !== 'CLAIM');

    document.querySelectorAll('[data-myfilter]').forEach(function (c) {
      c.classList.toggle('active', c.getAttribute('data-myfilter') === state.myPkFilter);
    });

    // Filter My PK Cards
    var mq = $('myPkSearchInput') ? $('myPkSearchInput').value.trim().toLowerCase() : '';
    var filteredMy = myRows.filter(function (r) {
      if (state.myPkFilter === 'OPEN' && r.status === 'SELESAI') return false;
      if (state.myPkFilter === 'SLA' && !isRowOverSla(r)) return false;
      if (state.myPkFilter === 'DONE' && r.status !== 'SELESAI') return false;
      if (mq) {
        var hay = [r.idpel, r.noAgenda, r.nama, r.gardu, r.alamat, r.kategori, r.kendala].join(' ').toLowerCase();
        if (hay.indexOf(mq) === -1) return false;
      }
      return true;
    });

    var myList = $('myPkCardList');
    myList.innerHTML = '';
    if (!filteredMy.length) {
      myList.innerHTML = '<div class="pk-empty-state">Tidak ada PK pada filter ini. Cek tab <strong>Ambil PK Kosong</strong> bila ingin mengambil tugas baru.</div>';
    } else {
      filteredMy.forEach(function (r) {
        var over = isRowOverSla(r);
        var isDone = r.status === 'SELESAI';
        var card = document.createElement('article');
        card.className = 'pk-card ' + (isDone ? 'pk-done' : (over ? 'pk-sla' : ''));
        card.innerHTML =
          '<div class="pkc-top">' +
            '<span class="pkc-idpel">' + esc(r.idpel) + '</span>' +
            '<div class="pkc-badges">' +
              '<span class="pill pill-neutral">' + esc(normalizeCategory(r.kategori)) + '</span>' +
              '<span class="pill ' + (isDone ? 'pill-ok' : (over ? 'pill-err' : 'pill-warn')) + '">' +
                (isDone ? 'Selesai' : ((r.umurHari || 0) + ' hr' + (over ? ' · SLA' : ''))) +
              '</span>' +
            '</div>' +
          '</div>' +
          '<div class="pkc-name">' + esc(r.nama) + '</div>' +
          '<div class="pkc-loc">' +
            (r.gardu ? '<span class="pkc-gardu">' + esc(r.gardu) + (r.tiang ? (' / ' + esc(r.tiang)) : '') + '</span>' : '') +
            esc(r.alamat || '-') +
          '</div>' +
          (isDone
            ? '<div class="pkc-done-note">Terpasang pada ' + esc(r.tglPasang || '-') + '</div>' +
              (r.tglPasang === today ? '<button type="button" class="btn-touch-undo btn-undo-pasang">Batalkan Status Pasang (Undo)</button>' : '')
            : (r.kendala ? '<div class="pkc-kendala"><strong>Kendala:</strong> ' + esc(r.kendala) + '</div>' : '') +
              '<div class="pkc-actions">' +
                '<button type="button" class="btn-touch btn-touch-done btn-mark-done">&#10003; Pasang Hari Ini</button>' +
                '<button type="button" class="btn-touch btn-touch-ken btn-mark-ken">&#9888; Kendala</button>' +
              '</div>' +
              '<button type="button" class="btn-touch-cancel btn-unclaim-pk">Batal Ambil PK</button>');

        var bDone = card.querySelector('.btn-mark-done');
        if (bDone) {
          bDone.addEventListener('click', function () {
            apiUpdateStatus(r, todayIso(), r.kendala);
          });
        }
        var bKen = card.querySelector('.btn-mark-ken');
        if (bKen) {
          bKen.addEventListener('click', function () {
            openKendalaModal(r, null);
          });
        }
        var bUnclaim = card.querySelector('.btn-unclaim-pk');
        if (bUnclaim) {
          bUnclaim.addEventListener('click', function () {
            if (window.confirm('Lepas PK IDPEL ' + r.idpel + ' (' + r.nama + ') kembali ke daftar kosong?')) {
              apiUnassignPk(r);
            }
          });
        }
        var bUndo = card.querySelector('.btn-undo-pasang');
        if (bUndo) {
          bUndo.addEventListener('click', function () {
            if (window.confirm('Batalkan status pasang hari ini untuk IDPEL ' + r.idpel + ' (' + r.nama + ')?')) {
              apiUpdateStatus(r, '', r.kendala);
            }
          });
        }
        myList.appendChild(card);
      });
    }

    // Filter Claim Empty PK Cards
    var gSel = $('claimFilterGardu');
    if (gSel) {
      var prevG = gSel.value || 'ALL';
      var gs = {};
      emptyRows.forEach(function (r) { gs[r.gardu || '-'] = true; });
      gSel.innerHTML = '<option value="ALL">Semua Gardu (' + emptyRows.length + ')</option>';
      Object.keys(gs).sort().forEach(function (g) {
        var opt = document.createElement('option');
        opt.value = g;
        opt.textContent = g;
        gSel.appendChild(opt);
      });
      gSel.value = gs[prevG] ? prevG : 'ALL';
    }

    var cg = gSel ? gSel.value : 'ALL';
    var cq = $('claimSearchInput') ? $('claimSearchInput').value.trim().toLowerCase() : '';
    var filteredClaim = emptyRows.filter(function (r) {
      if (cg !== 'ALL' && (r.gardu || '-') !== cg) return false;
      if (cq) {
        var hay = [r.idpel, r.noAgenda, r.nama, r.gardu, r.alamat, r.kategori].join(' ').toLowerCase();
        if (hay.indexOf(cq) === -1) return false;
      }
      return true;
    });

    // Bersihkan pilihan yang sudah tidak ada di filteredClaim
    var validKeys = {};
    filteredClaim.forEach(function (r) { validKeys[rowKey(r)] = true; });
    Object.keys(state.claimSelected).forEach(function (k) { if (!validKeys[k]) delete state.claimSelected[k]; });
    var selKeys = Object.keys(state.claimSelected);
    var selCount = selKeys.length;

    if ($('claimSelCount')) $('claimSelCount').textContent = selCount;
    if ($('claimCheckAll')) $('claimCheckAll').checked = filteredClaim.length > 0 && selCount === filteredClaim.length;
    if ($('btnClaimBatchTop')) {
      $('btnClaimBatchTop').classList.toggle('hidden', selCount === 0);
      $('btnClaimBatchTop').textContent = 'Ambil ' + selCount + ' PK Terpilih';
    }
    if ($('claimFloatingBar')) {
      $('claimFloatingBar').classList.toggle('hidden', selCount === 0 || state.petugasSubTab !== 'CLAIM' || state.activeTab !== 'petugas');
      $('claimFloatText').textContent = selCount + ' PK dipilih';
      $('btnClaimBatchFloat').textContent = 'Ambil ' + selCount + ' PK';
    }

    var claimList = $('claimPkCardList');
    claimList.innerHTML = '';
    if (!filteredClaim.length) {
      claimList.innerHTML = '<div class="pk-empty-state">Tidak ada PK kosong yang tersedia saat ini.</div>';
    } else {
      filteredClaim.forEach(function (r) {
        var rk = rowKey(r);
        var isChk = !!state.claimSelected[rk];
        var card = document.createElement('article');
        card.className = 'pk-card pk-empty' + (isChk ? ' pk-selected' : '');
        card.innerHTML =
          '<div class="pkc-top">' +
            '<label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer">' +
              '<input type="checkbox" class="pkc-chk" ' + (isChk ? 'checked' : '') + ' />' +
              '<span class="pkc-idpel">' + esc(r.idpel) + '</span>' +
            '</label>' +
            '<div class="pkc-badges">' +
              '<span class="pill pill-neutral">' + esc(normalizeCategory(r.kategori)) + '</span>' +
              '<span class="pill pill-warn">Cetak ' + esc(r.tglCetak || '-') + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="pkc-name">' + esc(r.nama) + '</div>' +
          '<div class="pkc-loc">' +
            (r.gardu ? '<span class="pkc-gardu">' + esc(r.gardu) + (r.tiang ? (' / ' + esc(r.tiang)) : '') + '</span>' : '') +
            esc(r.alamat || '-') +
          '</div>' +
          '<div class="pkc-actions single">' +
            '<button type="button" class="btn-touch btn-touch-claim btn-claim-one">+ Ambil PK Ini</button>' +
          '</div>';

        card.querySelector('.pkc-chk').addEventListener('change', function () {
          if (this.checked) state.claimSelected[rk] = true;
          else delete state.claimSelected[rk];
          renderPetugasPortal();
        });
        card.querySelector('.btn-claim-one').addEventListener('click', function () {
          delete state.claimSelected[rk];
          apiAssignPk([r], myLabel);
        });
        claimList.appendChild(card);
      });
    }
  }

  // ---- BOTTOM-SHEET MODAL CATAT KENDALA ----
  function openKendalaModal(row, onDone) {
    state.kendalaTargetRow = row;
    state.kendalaOnDone = onDone || null;
    $('kendalaModalTitle').textContent = (row.idpel || '') + ' — ' + (row.nama || '');
    $('kendalaInputText').value = row.kendala || '';
    document.querySelectorAll('.preset-chip').forEach(function (c) {
      c.classList.toggle('active', c.getAttribute('data-preset') === String(row.kendala || '').toUpperCase());
    });
    $('kendalaModal').classList.remove('hidden');
  }

  function closeKendalaModal() {
    $('kendalaModal').classList.add('hidden');
    state.kendalaTargetRow = null;
    state.kendalaOnDone = null;
  }

  // ---- SLIDE-OVER DRAWER (+ SALIN TAGIHAN WA + UPDATE PASANG/KENDALA) ----
  function openDrawer(eyebrow, title, rows, kpi) {
    state.drawerEyebrow = eyebrow || 'Detail Sisa PK';
    state.drawerTitle = title || 'Daftar PK';
    state.drawerRows = rows || [];
    state.drawerKpi = kpi || null;

    $('drawerEyebrow').textContent = state.drawerEyebrow;
    $('drawerTitle').textContent = state.drawerTitle;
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

  function closeDrawer() { $('detailDrawer').classList.add('hidden'); }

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
      var editable = canEditRow(r) && r.status !== 'SELESAI';
      var tr = document.createElement('tr');
      if (over) tr.className = 'row-sla';
      tr.innerHTML =
        '<td><div class="mono" style="font-weight:700;color:#0F172A">' + esc(r.idpel) + '</div>' +
        '<div style="font-weight:600">' + esc(r.nama) + '</div>' +
        '<div style="font-size:11px;color:#64748B">' + esc(r.gardu ? ('Gardu ' + r.gardu + ' · ') : '') + esc(r.alamat || '-') + '</div></td>' +
        '<td><span class="pill pill-neutral">' + esc(normalizeCategory(r.kategori)) + '</span><div style="font-size:11px;color:#64748B;margin-top:2px">' + esc(r.tglCetak || '-') + '</div></td>' +
        '<td class="num"><span class="pill ' + (r.status === 'SELESAI' ? 'pill-ok' : (over ? 'pill-err' : 'pill-warn')) + '">' + (r.umurHari || 0) + ' hr</span></td>' +
        '<td><div>' + esc(r.kendala || (r.status === 'SELESAI' ? 'Selesai ' + r.tglPasang : '-')) + '</div>' +
        (editable ? '<div class="action-inline"><button type="button" class="btn-xs btn-xs-ok drw-done">Pasang Hari Ini</button><button type="button" class="btn-xs btn-xs-warn drw-ken">Kendala</button></div>' : '') +
        '</td>';

      var bDone = tr.querySelector('.drw-done');
      if (bDone) {
        bDone.addEventListener('click', function () {
          apiUpdateStatus(r, todayIso(), r.kendala, function () {
            state.drawerRows = state.drawerRows.filter(function (x) { return rowKey(x) !== rowKey(r); });
            renderDrawerRows($('drawerSearch').value);
          });
        });
      }
      var bKen = tr.querySelector('.drw-ken');
      if (bKen) {
        bKen.addEventListener('click', function () {
          openKendalaModal(r, function (savedText) {
            r.kendala = savedText;
            renderDrawerRows($('drawerSearch').value);
          });
        });
      }
      tbody.appendChild(tr);
    });
  }

  function copyDrawerWhatsAppTagihan() {
    var list = state.drawerRows.filter(function (r) { return r.status !== 'SELESAI'; })
      .sort(function (a, b) { return (b.umurHari || 0) - (a.umurHari || 0); });
    if (!list.length) { showToast('Tidak ada sisa PK untuk disalin.'); return; }

    var lines = [
      '*TAGIHAN SISA PK GANTI METER — ' + CFG.ULP_NAME.toUpperCase() + '*',
      'Target: *' + state.drawerTitle + '* (' + list.length + ' PK Sisa)',
      'Update: ' + new Date().toLocaleDateString('id-ID'),
      ''
    ];
    list.slice(0, 40).forEach(function (r, idx) {
      var slaMark = isRowOverSla(r) ? ' [LEWAT SLA]' : '';
      lines.push((idx + 1) + '. `' + r.idpel + '` — ' + r.nama + ' (' + normalizeCategory(r.kategori) + ', ' + (r.umurHari || 0) + ' hr' + slaMark + ')' + (r.gardu ? (' | ' + r.gardu) : '') + (r.kendala ? (' | Kendala: ' + r.kendala) : ''));
    });
    if (list.length > 40) lines.push('...dan ' + (list.length - 40) + ' PK lainnya.');
    copyTextSafe(lines.join('\n'), 'Daftar tagihan WA untuk ' + state.drawerTitle + ' disalin.');
  }

  // ---- QUICK SEARCH IDPEL / PELANGGAN ----
  function renderQuickSearch(rawQ) {
    var q = String(rawQ || '').trim().toLowerCase();
    var panel = $('quickSearchPanel');
    $('quickSearchClear').classList.toggle('hidden', !q);

    if (q.length < 2) { panel.classList.add('hidden'); return; }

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

  // ---- EXPORTS (WA, PNG 2X HIGH-DPI + CLIPBOARD + SLA TAGIHAN, CSV) ----
  function copyTextSafe(text, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { showToast(msg || 'Disalin.'); })
        .catch(function () { fallbackCopy(text, msg); });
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

  function outputCanvasPng(canvas, filename, toastMsg, copyToClipboard) {
    if (!canvas) return;
    if (copyToClipboard && navigator.clipboard && window.ClipboardItem && canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (!blob) { showToast('Gagal membuat gambar.'); return; }
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
          .then(function () { showToast('Gambar PNG disalin! Langsung tekan Ctrl+V di WhatsApp Web.'); })
          .catch(function () {
            downloadBlobPng(blob, filename, 'Browser menolak clipboard gambar — file PNG diunduh otomatis.');
          });
      }, 'image/png');
      return;
    }

    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (!blob) { showToast('Gagal membuat gambar PNG.'); return; }
        downloadBlobPng(blob, filename, toastMsg);
      }, 'image/png');
    } else {
      var a = document.createElement('a');
      a.download = filename;
      a.href = canvas.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast(toastMsg);
    }
  }

  function downloadBlobPng(blob, filename, toastMsg) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
    showToast(toastMsg);
  }

  function buildCanvasAllCategories() {
    var rows = getPeriodTeamRows();
    if (state.onlySla) rows = rows.filter(isRowOverSla);
    var list = buildPetugasRowsForExport(rows);
    if (!list.length) { showToast('Tidak ada data untuk diexport.'); return null; }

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
    var ky = headerH + 18, ty = ky + kpiH + 18;
    var H = ty + thH + (list.length + 1) * rowH + footH + 20;

    var canvas = document.createElement('canvas');
    canvas.width = W * 2; canvas.height = H * 2;
    var ctx = canvas.getContext('2d');
    ctx.scale(2, 2);

    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#061A33'; ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = '#00A8E8'; ctx.fillRect(0, headerH - 4, W, 4);

    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 21px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('REKAP REALISASI GANTI METER — SEMUA KATEGORI', 28, 36);
    ctx.fillStyle = '#CBD5E1'; ctx.font = '13px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('PLN ' + CFG.ULP_NAME + ' (Unit ' + CFG.UNIT_CODE + ')  ·  Update: ' + new Date().toLocaleDateString('id-ID') + '  ·  Target 100% PK Turun' + (state.onlySla ? '  ·  FILTER LEWAT SLA' : ''), 28, 60);

    var totPk = 0, totOk = 0, totHr = 0;
    var catTots = { 'EX DG': [0, 0], 'LBKB': [0, 0], 'PASKA 1PH': [0, 0], 'LPB 1PH': [0, 0], '3PHASA': [0, 0] };
    list.forEach(function (m) {
      totPk += m.pk; totOk += m.selesai; totHr += m.harian;
      CFG.CATEGORIES.forEach(function (c) { catTots[c][0] += m.cats[c][0]; catTots[c][1] += m.cats[c][1]; });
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
      if (i > 0) { ctx.strokeStyle = '#E2E8F0'; ctx.beginPath(); ctx.moveTo(x0, ky + 10); ctx.lineTo(x0, ky + kpiH - 10); ctx.stroke(); }
      ctx.fillStyle = '#64748B'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif'; ctx.fillText(k.l, x0 + 16, ky + 22);
      ctx.fillStyle = k.c; ctx.font = 'bold 24px -apple-system, Segoe UI, sans-serif'; ctx.fillText(k.v, x0 + 16, ky + 48);
      ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif'; ctx.fillText(k.s, x0 + 16, ky + 65);
    });

    ctx.fillStyle = '#F1F5F9'; ctx.fillRect(28, ty, W - 56, thH);
    ctx.strokeStyle = '#CBD5E1'; ctx.strokeRect(28, ty, W - 56, thH);
    var cx = 28;
    ctx.fillStyle = '#0F172A'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
    cols.forEach(function (col) {
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      ctx.fillText(col.t, col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10), ty + 23);
      cx += col.w;
    });

    var ry = ty + thH;
    list.forEach(function (m, idx) {
      ctx.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      ctx.fillRect(28, ry, W - 56, rowH);
      ctx.strokeStyle = '#E2E8F0'; ctx.beginPath(); ctx.moveTo(28, ry + rowH); ctx.lineTo(W - 28, ry + rowH); ctx.stroke();

      var ps = pngPctStyle(pctValue(m.selesai, m.pk));
      var vals = [
        m.team, displayPetugasLabel(m.kode, m.nama),
        m.cats['EX DG'][0] ? m.cats['EX DG'][1] + '/' + m.cats['EX DG'][0] : '-',
        m.cats['LBKB'][0] ? m.cats['LBKB'][1] + '/' + m.cats['LBKB'][0] : '-',
        m.cats['PASKA 1PH'][0] ? m.cats['PASKA 1PH'][1] + '/' + m.cats['PASKA 1PH'][0] : '-',
        m.cats['LPB 1PH'][0] ? m.cats['LPB 1PH'][1] + '/' + m.cats['LPB 1PH'][0] : '-',
        m.cats['3PHASA'][0] ? m.cats['3PHASA'][1] + '/' + m.cats['3PHASA'][0] : '-',
        m.selesai + '/' + m.pk, String(m.sisa), formatPct(m.selesai, m.pk)
      ];
      cx = 28;
      vals.forEach(function (v, ci) {
        var col = cols[ci];
        if (ci === 9) {
          ctx.fillStyle = ps.bg; ctx.fillRect(cx + 16, ry + 5, col.w - 32, rowH - 10);
          ctx.fillStyle = ps.tx; ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(v, cx + col.w / 2, ry + 21);
        } else {
          ctx.fillStyle = ci === 8 ? (m.sisa > 0 ? '#B91C1C' : '#64748B') : (ci === 0 || ci === 7 ? '#0F172A' : '#334155');
          ctx.font = (ci === 0 || ci === 7 || (ci === 8 && m.sisa > 0)) ? 'bold 12px -apple-system, Segoe UI, sans-serif' : '12px -apple-system, Segoe UI, sans-serif';
          ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
          ctx.fillText(v, col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10), ry + 21);
        }
        cx += col.w;
      });
      ry += rowH;
    });

    ctx.fillStyle = '#EBF3FA'; ctx.fillRect(28, ry, W - 56, rowH);
    ctx.strokeStyle = '#061A33'; ctx.strokeRect(28, ry, W - 56, rowH);
    var tvals = [
      'TOTAL', list.length + ' Petugas Aktif',
      catTots['EX DG'][1] + '/' + catTots['EX DG'][0], catTots['LBKB'][1] + '/' + catTots['LBKB'][0],
      catTots['PASKA 1PH'][1] + '/' + catTots['PASKA 1PH'][0], catTots['LPB 1PH'][1] + '/' + catTots['LPB 1PH'][0],
      catTots['3PHASA'][1] + '/' + catTots['3PHASA'][0], totOk + '/' + totPk, String(totSisa), formatPct(totOk, totPk)
    ];
    cx = 28; ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif';
    tvals.forEach(function (v, ci) {
      var col = cols[ci];
      ctx.fillStyle = (ci === 8 && totSisa > 0) ? '#B91C1C' : '#061A33';
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      ctx.fillText(v, col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10), ry + 21);
      cx += col.w;
    });

    ctx.textAlign = 'left'; ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Format Selesai / PK Turun · 3PHASA mencakup AMR 3PH, 3PH STL, dan 3PH SL.', 28, ry + rowH + 24);
    ctx.textAlign = 'right';
    ctx.fillText('Monitoring Ganti Meter Standalone · ULP ' + CFG.UNIT_CODE, W - 28, ry + rowH + 24);
    return canvas;
  }

  function buildCanvasByCategory(catName) {
    var rows = getPeriodTeamRows().filter(function (r) { return normalizeCategory(r.kategori) === catName; });
    if (state.onlySla) rows = rows.filter(isRowOverSla);
    var list = buildPetugasRowsForExport(rows);
    if (!list.length) { showToast('Belum ada data PK untuk kategori ' + catName + '.'); return null; }

    var slaLimit = catName === 'EX DG' ? CFG.SLA_DAYS.EX_DG : CFG.SLA_DAYS.DEFAULT;
    var cols = [
      { t: 'TEAM', w: 96, a: 'L' }, { t: 'KODE & PETUGAS', w: 204, a: 'L' },
      { t: 'PK TURUN', w: 96, a: 'R' }, { t: 'HARIAN', w: 86, a: 'R' },
      { t: 'SELESAI', w: 96, a: 'R' }, { t: 'SISA', w: 82, a: 'R' },
      { t: '% TUNTAS', w: 118, a: 'C' }, { t: 'TERLAMA', w: 82, a: 'R' }
    ];
    var W = cols.reduce(function (s, c) { return s + c.w; }, 0) + 56;
    var headerH = 84, kpiH = 74, thH = 38, rowH = 34, footH = 44;
    var ky = headerH + 18, ty = ky + kpiH + 18;
    var H = ty + thH + (list.length + 1) * rowH + footH + 20;

    var canvas = document.createElement('canvas');
    canvas.width = W * 2; canvas.height = H * 2;
    var ctx = canvas.getContext('2d');
    ctx.scale(2, 2);

    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#061A33'; ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = '#00A8E8'; ctx.fillRect(0, headerH - 4, W, 4);

    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 21px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('DETAIL REALISASI PETUGAS — KATEGORI: ' + catName, 28, 36);
    ctx.fillStyle = '#CBD5E1'; ctx.font = '13px -apple-system, Segoe UI, sans-serif';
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
      if (i > 0) { ctx.strokeStyle = '#E2E8F0'; ctx.beginPath(); ctx.moveTo(x0, ky + 10); ctx.lineTo(x0, ky + kpiH - 10); ctx.stroke(); }
      ctx.fillStyle = '#64748B'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif'; ctx.fillText(k.l, x0 + 16, ky + 22);
      ctx.fillStyle = k.c; ctx.font = 'bold 24px -apple-system, Segoe UI, sans-serif'; ctx.fillText(k.v, x0 + 16, ky + 48);
      ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif'; ctx.fillText(k.s, x0 + 16, ky + 65);
    });

    ctx.fillStyle = '#F1F5F9'; ctx.fillRect(28, ty, W - 56, thH);
    ctx.strokeStyle = '#CBD5E1'; ctx.strokeRect(28, ty, W - 56, thH);
    var cx = 28; ctx.fillStyle = '#0F172A'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
    cols.forEach(function (col) {
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      ctx.fillText(col.t, col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10), ty + 23);
      cx += col.w;
    });

    var ry = ty + thH;
    list.forEach(function (m, idx) {
      ctx.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'; ctx.fillRect(28, ry, W - 56, rowH);
      ctx.strokeStyle = '#E2E8F0'; ctx.beginPath(); ctx.moveTo(28, ry + rowH); ctx.lineTo(W - 28, ry + rowH); ctx.stroke();

      var ps = pngPctStyle(pctValue(m.selesai, m.pk));
      var vals = [m.team, displayPetugasLabel(m.kode, m.nama), String(m.pk), String(m.harian), String(m.selesai), String(m.sisa), formatPct(m.selesai, m.pk), m.maxUmur > 0 ? (m.maxUmur + ' hr') : '-'];
      cx = 28;
      vals.forEach(function (v, ci) {
        var col = cols[ci];
        if (ci === 6) {
          ctx.fillStyle = ps.bg; ctx.fillRect(cx + 14, ry + 5, col.w - 28, rowH - 10);
          ctx.fillStyle = ps.tx; ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(v, cx + col.w / 2, ry + 21);
        } else {
          var isRed = (ci === 5 && m.sisa > 0) || (ci === 7 && m.maxUmur > slaLimit);
          ctx.fillStyle = isRed ? '#B91C1C' : (ci === 0 ? '#0F172A' : (ci === 5 || ci === 7 ? '#64748B' : '#334155'));
          ctx.font = (ci === 0 || isRed) ? 'bold 12px -apple-system, Segoe UI, sans-serif' : '12px -apple-system, Segoe UI, sans-serif';
          ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
          ctx.fillText(v, col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10), ry + 21);
        }
        cx += col.w;
      });
      ry += rowH;
    });

    ctx.fillStyle = '#EBF3FA'; ctx.fillRect(28, ry, W - 56, rowH);
    ctx.strokeStyle = '#061A33'; ctx.strokeRect(28, ry, W - 56, rowH);
    var tvals = ['TOTAL', catName + ' (' + list.length + ' Petugas)', String(totPk), String(totHr), String(totOk), String(totSisa), formatPct(totOk, totPk), maxU > 0 ? (maxU + ' hr') : '-'];
    cx = 28; ctx.font = 'bold 12px -apple-system, Segoe UI, sans-serif';
    tvals.forEach(function (v, ci) {
      var col = cols[ci];
      ctx.fillStyle = ((ci === 5 || ci === 7) && totSisa > 0) ? '#B91C1C' : '#061A33';
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      ctx.fillText(v, col.a === 'R' ? cx + col.w - 10 : (col.a === 'C' ? cx + col.w / 2 : cx + 10), ry + 21);
      cx += col.w;
    });

    ctx.textAlign = 'left'; ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Siap kirim ke grup WhatsApp pagi · Mode Kode/Nama mengikuti pilihan di dashboard.', 28, ry + rowH + 24);
    ctx.textAlign = 'right';
    ctx.fillText('Monitoring Ganti Meter Standalone · ULP ' + CFG.UNIT_CODE, W - 28, ry + rowH + 24);
    return canvas;
  }

  function exportPngSlaList() {
    var list = getFilteredRows().filter(isRowOverSla).sort(function (a, b) {
      var ta = parseInt(String(a.team).replace(/\D/g, ''), 10) || 99;
      var tb = parseInt(String(b.team).replace(/\D/g, ''), 10) || 99;
      if (ta !== tb) return ta - tb;
      return (b.umurHari || 0) - (a.umurHari || 0);
    }).slice(0, 45);

    if (!list.length) { showToast('Tidak ada PK lewat SLA pada filter aktif.'); return; }

    var cols = [
      { t: 'TEAM', w: 80, a: 'L' }, { t: 'PETUGAS', w: 165, a: 'L' },
      { t: 'IDPEL', w: 120, a: 'L' }, { t: 'NAMA PELANGGAN', w: 190, a: 'L' },
      { t: 'GARDU', w: 92, a: 'L' }, { t: 'KATEGORI', w: 94, a: 'C' },
      { t: 'UMUR', w: 72, a: 'R' }, { t: 'KENDALA', w: 170, a: 'L' }
    ];
    var W = cols.reduce(function (s, c) { return s + c.w; }, 0) + 56;
    var headerH = 82, thH = 36, rowH = 32, footH = 40;
    var ty = headerH + 16;
    var H = ty + thH + list.length * rowH + footH + 16;

    var canvas = document.createElement('canvas');
    canvas.width = W * 2; canvas.height = H * 2;
    var ctx = canvas.getContext('2d');
    ctx.scale(2, 2);

    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#7F1D1D'; ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = '#F59E0B'; ctx.fillRect(0, headerH - 4, W, 4);

    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 20px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('DAFTAR TAGIHAN PK LEWAT SLA (' + list.length + ' PELANGGAN)', 28, 35);
    ctx.fillStyle = '#FECACA'; ctx.font = '12.5px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('PLN ' + CFG.ULP_NAME + ' (Unit ' + CFG.UNIT_CODE + ')  ·  Update: ' + new Date().toLocaleDateString('id-ID') + '  ·  Batas SLA: EX DG >1 hr, Lainnya >3 hr', 28, 58);

    ctx.fillStyle = '#FEF2F2'; ctx.fillRect(28, ty, W - 56, thH);
    ctx.strokeStyle = '#FCA5A5'; ctx.strokeRect(28, ty, W - 56, thH);
    var cx = 28; ctx.fillStyle = '#7F1D1D'; ctx.font = 'bold 11px -apple-system, Segoe UI, sans-serif';
    cols.forEach(function (col) {
      ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
      ctx.fillText(col.t, col.a === 'R' ? cx + col.w - 8 : (col.a === 'C' ? cx + col.w / 2 : cx + 8), ty + 22);
      cx += col.w;
    });

    var ry = ty + thH;
    list.forEach(function (r, idx) {
      ctx.fillStyle = idx % 2 === 1 ? '#FFFBFB' : '#FFFFFF'; ctx.fillRect(28, ry, W - 56, rowH);
      ctx.strokeStyle = '#E2E8F0'; ctx.beginPath(); ctx.moveTo(28, ry + rowH); ctx.lineTo(W - 28, ry + rowH); ctx.stroke();

      var vals = [
        r.team, displayPetugasLabel(r.kode, r.namaPetugas).slice(0, 22),
        r.idpel, (r.nama || '').slice(0, 24), (r.gardu || '-').slice(0, 12),
        normalizeCategory(r.kategori), (r.umurHari || 0) + ' hr', (r.kendala || '-').slice(0, 22)
      ];
      cx = 28;
      vals.forEach(function (v, ci) {
        var col = cols[ci];
        ctx.fillStyle = ci === 6 ? '#B91C1C' : '#0F172A';
        ctx.font = (ci === 0 || ci === 6) ? 'bold 11.5px -apple-system, Segoe UI, sans-serif' : '11.5px -apple-system, Segoe UI, sans-serif';
        ctx.textAlign = col.a === 'R' ? 'right' : (col.a === 'C' ? 'center' : 'left');
        ctx.fillText(v, col.a === 'R' ? cx + col.w - 8 : (col.a === 'C' ? cx + col.w / 2 : cx + 8), ry + 20);
        cx += col.w;
      });
      ry += rowH;
    });

    ctx.textAlign = 'left'; ctx.fillStyle = '#64748B'; ctx.font = '11px -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Maksimal 45 PK prioritas terlama · Siap kirim ke koordinator regu.', 28, ry + 24);
    ctx.textAlign = 'right';
    ctx.fillText('Monitoring Ganti Meter Standalone · ULP ' + CFG.UNIT_CODE, W - 28, ry + 24);

    var fname = 'Tagihan_Lewat_SLA_' + CFG.UNIT_CODE + '_' + todayIso() + '.png';
    outputCanvasPng(canvas, fname, 'PNG Daftar Tagihan Lewat SLA diunduh.', false);
  }

  function exportPngAllCategories(copyMode) {
    var canvas = buildCanvasAllCategories();
    if (!canvas) return;
    var fname = 'Rekap_Semua_Kategori_' + CFG.UNIT_CODE + '_' + todayIso() + (state.onlySla ? '_SLA' : '') + '.png';
    outputCanvasPng(canvas, fname, 'PNG Matriks Semua Kategori diunduh.', !!copyMode);
  }

  function exportPngByCategory(catName, copyMode) {
    var canvas = buildCanvasByCategory(catName);
    if (!canvas) return;
    var safeCat = catName.replace(/\s+/g, '_');
    var fname = 'Detail_Petugas_' + safeCat + '_' + CFG.UNIT_CODE + '_' + todayIso() + (state.onlySla ? '_SLA' : '') + '.png';
    outputCanvasPng(canvas, fname, 'PNG Detail Kategori ' + catName + ' diunduh.', !!copyMode);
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
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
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
    if (state.autoRefreshTimer) { clearInterval(state.autoRefreshTimer); state.autoRefreshTimer = null; }
    if (state.autoRefreshOn) {
      state.autoRefreshTimer = setInterval(function () { if (state.user) loadDataAndEnter(true); }, 300000);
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
    $('btnResetCatFilter').addEventListener('click', function () { state.filterKategori = 'ALL'; renderAll(); });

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
    $('btnPrintPdf').addEventListener('click', function () { window.print(); });

    $('btnRefresh').addEventListener('click', function () { loadDataAndEnter(false); });
    $('btnLogout').addEventListener('click', logout);
    $('btnOpenSheet').addEventListener('click', function () {
      if (state.data && state.data.meta && state.data.meta.sheetUrl) window.open(state.data.meta.sheetUrl, '_blank');
      else showToast('URL Google Sheet belum tersedia (masih mode offline).');
    });

    $('btnGoAssign').addEventListener('click', function () {
      state.activeTab = 'assign';
      renderAll();
    });
    $('btnViewUnassigned').addEventListener('click', function () {
      var list = getFilteredRows().filter(function (r) { return r.team === 'UNASSIGNED'; });
      openDrawer('Perlu Pemetaan Petugas', 'PK Belum Di-Assign (' + list.length + ')', list, null);
    });

    // Assign tab events (Opsi A)
    $('assignFilterMode').addEventListener('change', function () { state.assignSelected = {}; renderAssignTab(); });
    $('assignFilterGardu').addEventListener('change', function () { state.assignSelected = {}; renderAssignTab(); });
    $('assignSearchInput').addEventListener('input', function () { renderAssignTab(); });
    $('assignCheckAll').addEventListener('change', function () {
      var list = getAssignCandidateRows();
      if (this.checked) {
        list.forEach(function (r) { state.assignSelected[rowKey(r)] = true; });
      } else {
        state.assignSelected = {};
      }
      renderAssignTab();
    });
    $('btnAssignSubmit').addEventListener('click', function () {
      var target = $('assignTargetPetugas').value;
      if (!target) { showToast('Pilih petugas tujuan terlebih dahulu.'); return; }
      var chosen = getAssignCandidateRows().filter(function (r) { return !!state.assignSelected[rowKey(r)]; });
      if (!chosen.length) { showToast('Centang minimal 1 PK yang akan dibagikan.'); return; }
      apiAssignPk(chosen, target, function () { state.assignSelected = {}; });
    });

    // Petugas portal events (Opsi B — Mobile-First)
    $('btnSubMyPk').addEventListener('click', function () { state.petugasSubTab = 'MY'; renderTabVisibility(); renderPetugasPortal(); });
    $('btnSubClaimPk').addEventListener('click', function () { state.petugasSubTab = 'CLAIM'; renderTabVisibility(); renderPetugasPortal(); });
    if ($('btnPetRefresh')) $('btnPetRefresh').addEventListener('click', function () { loadDataAndEnter(false); });
    if ($('myPkSearchInput')) $('myPkSearchInput').addEventListener('input', renderPetugasPortal);
    document.querySelectorAll('[data-myfilter]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.myPkFilter = chip.getAttribute('data-myfilter');
        renderPetugasPortal();
      });
    });
    $('claimFilterGardu').addEventListener('change', function () { state.claimSelected = {}; renderPetugasPortal(); });
    $('claimSearchInput').addEventListener('input', renderPetugasPortal);

    function getVisibleClaimRows() {
      var all = (state.data && state.data.rows) ? state.data.rows : [];
      var cg = $('claimFilterGardu') ? $('claimFilterGardu').value : 'ALL';
      var cq = $('claimSearchInput') ? $('claimSearchInput').value.trim().toLowerCase() : '';
      return all.filter(function (r) {
        if (r.team !== 'UNASSIGNED' || r.status === 'SELESAI') return false;
        if (cg !== 'ALL' && (r.gardu || '-') !== cg) return false;
        if (cq) {
          var hay = [r.idpel, r.noAgenda, r.nama, r.gardu, r.alamat, r.kategori].join(' ').toLowerCase();
          if (hay.indexOf(cq) === -1) return false;
        }
        return true;
      });
    }
    if ($('claimCheckAll')) {
      $('claimCheckAll').addEventListener('change', function () {
        var list = getVisibleClaimRows();
        if (this.checked) { list.forEach(function (r) { state.claimSelected[rowKey(r)] = true; }); }
        else { state.claimSelected = {}; }
        renderPetugasPortal();
      });
    }
    function submitBatchClaim() {
      var chosen = getVisibleClaimRows().filter(function (r) { return !!state.claimSelected[rowKey(r)]; });
      if (!chosen.length) { showToast('Centang minimal 1 PK.'); return; }
      var myLabel = state.user.petugasLabel || state.user.nama || state.user.kodePetugas;
      apiAssignPk(chosen, myLabel, function () { state.claimSelected = {}; });
    }
    if ($('btnClaimBatchTop')) $('btnClaimBatchTop').addEventListener('click', submitBatchClaim);
    if ($('btnClaimBatchFloat')) $('btnClaimBatchFloat').addEventListener('click', submitBatchClaim);
    if ($('btnClaimClearSel')) $('btnClaimClearSel').addEventListener('click', function () { state.claimSelected = {}; renderPetugasPortal(); });

    // Mobile Bottom Nav (HP Petugas)
    document.querySelectorAll('[data-mnav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-mnav');
        if (target === 'MY') { state.activeTab = 'petugas'; state.petugasSubTab = 'MY'; renderAll(); window.scrollTo(0, 0); }
        else if (target === 'CLAIM') { state.activeTab = 'petugas'; state.petugasSubTab = 'CLAIM'; renderAll(); window.scrollTo(0, 0); }
        else if (target === 'ULP') { state.activeTab = 'ringkasan'; renderAll(); window.scrollTo(0, 0); }
        else if (target === 'LOGOUT') { logout(); }
      });
    });

    // Bottom-Sheet Modal Catat Kendala
    $('kendalaCloseBtn').addEventListener('click', closeKendalaModal);
    $('kendalaModal').addEventListener('click', function (e) { if (e.target === this) closeKendalaModal(); });
    document.querySelectorAll('.preset-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var val = chip.getAttribute('data-preset');
        $('kendalaInputText').value = val;
        document.querySelectorAll('.preset-chip').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
      });
    });
    $('btnKendalaSave').addEventListener('click', function () {
      if (!state.kendalaTargetRow) return;
      var txt = $('kendalaInputText').value.trim();
      var row = state.kendalaTargetRow;
      var cb = state.kendalaOnDone;
      closeKendalaModal();
      apiUpdateStatus(row, '', txt, function () { if (cb) cb(txt); });
    });
    $('btnKendalaClear').addEventListener('click', function () {
      if (!state.kendalaTargetRow) return;
      var row = state.kendalaTargetRow;
      var cb = state.kendalaOnDone;
      closeKendalaModal();
      apiUpdateStatus(row, '', '', function () { if (cb) cb(''); });
    });

    // Quick search IDPEL
    $('quickSearchInput').addEventListener('input', function () { renderQuickSearch(this.value); });
    $('quickSearchClear').addEventListener('click', function () { $('quickSearchInput').value = ''; renderQuickSearch(''); });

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
      if (qs && !qs.classList.contains('hidden') && !e.target.closest('.quick-search-wrap')) qs.classList.add('hidden');
    });
    document.querySelectorAll('[data-png]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        $('pngMenu').classList.add('hidden');
        var target = btn.getAttribute('data-png');
        if (target === 'ACTIVE') {
          if (state.filterKategori === 'ALL') exportPngAllCategories(false);
          else exportPngByCategory(state.filterKategori, false);
        } else if (target === 'COPY_ACTIVE') {
          if (state.filterKategori === 'ALL') exportPngAllCategories(true);
          else exportPngByCategory(state.filterKategori, true);
        } else if (target === 'SLA_LIST') {
          exportPngSlaList();
        } else if (target === 'ALL') {
          exportPngAllCategories(false);
        } else {
          exportPngByCategory(target, false);
        }
      });
    });
    if ($('btnMatExportActive')) {
      $('btnMatExportActive').addEventListener('click', function () {
        if (state.filterKategori === 'ALL') exportPngAllCategories(false);
        else exportPngByCategory(state.filterKategori, false);
      });
    }
    $('btnExportCsv').addEventListener('click', exportCsv);

    // Drawer
    $('btnDrawerCopyWa').addEventListener('click', copyDrawerWhatsAppTagihan);
    $('drawerCloseBtn').addEventListener('click', closeDrawer);
    $('detailDrawer').addEventListener('click', function (e) { if (e.target === this) closeDrawer(); });
    $('drawerSearch').addEventListener('input', function () { renderDrawerRows(this.value); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeDrawer(); closeKendalaModal(); } });

    // Aging buttons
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
