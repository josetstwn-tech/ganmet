/**
 * Data Demo Realistis — ULP Pelabuhan Ratu (Unit 53631)
 * 29 Petugas, 10 Team, 5 Kategori (EX DG, LBKB, PASKA 1PH, LPB 1PH, 3PHASA).
 */
window.GANMET_DEMO = (function () {
  var PETUGAS = [
    { kode: 'T1-01', team: 'TEAM 1', nama: 'TOPIK' },
    { kode: 'T1-02', team: 'TEAM 1', nama: 'YANTO' },
    { kode: 'T1-03', team: 'TEAM 1', nama: 'UBAD' },
    { kode: 'T2-01', team: 'TEAM 2', nama: 'RENO' },
    { kode: 'T2-02', team: 'TEAM 2', nama: 'BLEK' },
    { kode: 'T2-03', team: 'TEAM 2', nama: 'ALUNG' },
    { kode: 'T3-01', team: 'TEAM 3', nama: 'GETEK' },
    { kode: 'T3-02', team: 'TEAM 3', nama: 'YUDI' },
    { kode: 'T3-03', team: 'TEAM 3', nama: 'HENDRA' },
    { kode: 'T4-01', team: 'TEAM 4', nama: 'ABET' },
    { kode: 'T4-02', team: 'TEAM 4', nama: 'IHIN' },
    { kode: 'T5-01', team: 'TEAM 5', nama: 'DEPI' },
    { kode: 'T5-02', team: 'TEAM 5', nama: 'OJAK' },
    { kode: 'T5-03', team: 'TEAM 5', nama: 'INDRA' },
    { kode: 'T6-01', team: 'TEAM 6', nama: 'SODIN' },
    { kode: 'T6-02', team: 'TEAM 6', nama: 'NANANG' },
    { kode: 'T6-03', team: 'TEAM 6', nama: 'APUNG' },
    { kode: 'T7-01', team: 'TEAM 7', nama: 'BADRU' },
    { kode: 'T7-02', team: 'TEAM 7', nama: 'RIJAL' },
    { kode: 'T7-03', team: 'TEAM 7', nama: 'AJIS' },
    { kode: 'T8-01', team: 'TEAM 8', nama: 'AJUK' },
    { kode: 'T8-02', team: 'TEAM 8', nama: 'BURHAN' },
    { kode: 'T8-03', team: 'TEAM 8', nama: 'DASEP' },
    { kode: 'T9-01', team: 'TEAM 9', nama: 'MUSLIH' },
    { kode: 'T9-02', team: 'TEAM 9', nama: 'ACANG' },
    { kode: 'T9-03', team: 'TEAM 9', nama: 'AKEW' },
    { kode: 'T10-01', team: 'TEAM 10', nama: 'ERWIN' },
    { kode: 'T10-02', team: 'TEAM 10', nama: 'BEJOD' },
    { kode: 'T10-03', team: 'TEAM 10', nama: 'OKOT' }
  ];

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateOffset(daysAgo) {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function buildDemoPayload() {
    var categories = [
      'EX DG', 'EX DG', 'EX DG', 'EX DG',
      'LBKB', 'LBKB', 'LBKB',
      'PASKA 1PH', 'PASKA 1PH', 'PASKA 1PH',
      'LPB 1PH', 'LPB 1PH',
      '3PHASA', '3PH SL', '3PH STL', 'AMR 3PH'
    ];
    var gardus = ['LNCC', 'MJML', 'PBS', 'CMB', 'JRBS', 'CMSR', 'KTPPR', 'NPL', 'CRGN', 'LWCG', 'BDNC', 'PDT'];
    var kendalas = ['RUMAH KOSONG', 'METER DALAM BANGUNAN', 'TUNGGU MATERIAL', 'PELANGGAN MENOLAK', 'AKSES TERKUNCI'];
    var rows = [];

    for (var i = 0; i < 160; i++) {
      var isUnassigned = (i >= 154);
      var p = isUnassigned ? null : PETUGAS[i % PETUGAS.length];
      var cat = categories[i % categories.length];
      var cetakAgo = (i % 13) + 1;
      var tglCetak = dateOffset(cetakAgo);
      var tglPasang = '';
      var kendala = '';

      if (!isUnassigned) {
        if (i % 5 !== 0 && i % 7 !== 0) {
          var lead = (i % 3 === 0) ? 0 : Math.min(cetakAgo, (i % 4));
          var pasangAgo = Math.max(0, cetakAgo - lead);
          if (i % 11 === 0) pasangAgo = 0;
          tglPasang = dateOffset(pasangAgo);
        } else if (i % 7 === 0) {
          kendala = kendalas[i % kendalas.length];
        }
      }

      var status = tglPasang ? 'SELESAI' : (kendala ? 'KENDALA' : 'SISA');
      var umurHari = tglPasang
        ? Math.max(0, Math.round((new Date(tglPasang) - new Date(tglCetak)) / 86400000))
        : cetakAgo;

      rows.push({
        no: i + 1,
        noAgenda: '536310562612' + String(100001 + i),
        idpel: '536311' + String(342900 + i * 17),
        nama: 'PELANGGAN CONTOH ' + (i + 1),
        gardu: gardus[i % gardus.length],
        tiang: String(101 + (i % 320)),
        alamat: 'KEC. PALABUHANRATU RT.0' + ((i % 5) + 1) + ' RW.0' + ((i % 4) + 1),
        tarif: (cat.indexOf('3PH') >= 0 || cat.indexOf('AMR') >= 0) ? 'B2' : 'R1T',
        daya: (cat.indexOf('3PH') >= 0 || cat.indexOf('AMR') >= 0) ? 10600 : (i % 2 === 0 ? 900 : 450),
        merek: i % 2 === 0 ? 'SANXING' : 'WASION',
        type: i % 2 === 0 ? 'CSI-11V' : 'DDSD 101-J6',
        noMeter: '451687' + String(40100 + i * 23),
        tglCetak: tglCetak,
        petugasRaw: p ? (p.kode + ' | ' + p.nama) : '',
        kode: p ? p.kode : '',
        namaPetugas: p ? p.nama : 'BELUM DI-ASSIGN',
        team: p ? p.team : 'UNASSIGNED',
        kategori: cat,
        tglPasang: tglPasang,
        kendala: kendala,
        status: status,
        umurHari: umurHari
      });
    }

    return {
      ok: true,
      demo: true,
      meta: {
        updatedAt: new Date().toLocaleString('id-ID'),
        sheetUrl: 'https://docs.google.com/spreadsheets/',
        ulpName: window.GANMET_CONFIG.ULP_NAME,
        unitCode: window.GANMET_CONFIG.UNIT_CODE,
        totalRows: rows.length
      },
      petugas: PETUGAS,
      rows: rows
    };
  }

  return { buildDemoPayload: buildDemoPayload, PETUGAS: PETUGAS };
})();
